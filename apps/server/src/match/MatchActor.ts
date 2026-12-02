import { applyAction, claimDraw, createGame, legalActions } from '@chess12/engine/game'
import type { Action, ClaimableDrawReason, Color, GameState } from '@chess12/engine/model'
import { sameAction } from '@chess12/engine/rules'
import { parseAction, repetitionCountsMap, stateHash } from '@chess12/engine/verify'
import {
  DELTA_RING_SIZE,
  ErrorCode,
  MAX_LAG_GRACE_MS,
  PROTOCOL_VERSION,
  RULESET_VERSION,
  type ClockSnapshot,
  type MatchDelta,
  type MatchEndedRatingDeltas,
  type MatchSnapshot,
  type MatchTermination,
  type PlayerSummary,
  type RatingPool,
  type TimeControl,
} from '@chess12/protocol'
import type { Repository } from '../db/repository.js'
import type { FairPlayTelemetryTracker } from '../fairplay/telemetry.js'

export interface MatchActorCallbacks {
  onDelta: (matchId: string, delta: MatchDelta) => void
  onEnded: (matchId: string, termination: MatchTermination, clocks: ClockSnapshot, ratingDeltas: MatchEndedRatingDeltas | null) => void
  onPresence: (matchId: string, color: Color, connected: boolean, graceExpiresAtEpochMs: number | null) => void
  onDrawOffer: (matchId: string, by: Color | null) => void
  onRematchOffer: (matchId: string, by: Color) => void
  onRematchDeclined: (matchId: string) => void
  onSettled: (matchId: string, whiteUserId: number, blackUserId: number, termination: MatchTermination) => void
}

export interface SubmitActionOutcome {
  accepted: boolean
  error?: string
}

function nowMonoMs(): number {
  return Number(process.hrtime.bigint() / 1_000_000n)
}

export function coreStateOf(state: GameState): Omit<GameState, 'moveHistory' | 'repetitionHistory'> {
  return {
    board: state.board,
    pieces: state.pieces,
    graveyard: state.graveyard,
    currentPlayer: state.currentPlayer,
    resurrectionState: state.resurrectionState,
    fireState: state.fireState,
    castlingRights: state.castlingRights,
    enPassant: state.enPassant,
    halfMoveClock: state.halfMoveClock,
    fullMoveNumber: state.fullMoveNumber,
    status: state.status,
  }
}

export class MatchActor {
  readonly dbMatchId: number
  readonly matchId: string
  readonly roomCode: string | null
  readonly ratingPool: RatingPool
  readonly rated: boolean
  readonly allowSpectators: boolean
  readonly whiteDbUserId: number
  readonly blackDbUserId: number
  readonly timeControl: TimeControl
  readonly players: { white: PlayerSummary; black: PlayerSummary }

  private gameState: GameState
  private currentHash: string
  private seq = 0
  private whiteMs: number
  private blackMs: number
  private turnStartedMonoMs: number
  private firstMoveDeadlineEpochMs: number | null
  private termination: MatchTermination | null = null
  private pendingDrawOfferBy: Color | null = null
  private pendingRematchBy: Color | null = null
  private spectatorCount = 0

  private readonly presence: Record<Color, { connected: boolean; graceExpiresAtEpochMs: number | null }> = {
    white: { connected: false, graceExpiresAtEpochMs: null },
    black: { connected: false, graceExpiresAtEpochMs: null },
  }

  private readonly deltaRing: MatchDelta[] = []
  private readonly idempotencyCache = new Map<string, SubmitActionOutcome>()
  private readonly idempotencyOrder: string[] = []
  private chain: Promise<void> = Promise.resolve()

  private clockTimeoutTimer: NodeJS.Timeout | null = null
  private rematchTimer: NodeJS.Timeout | null = null
  private disconnectTimers: Record<Color, NodeJS.Timeout | null> = { white: null, black: null }

  private readonly repo: Repository
  private readonly telemetry: FairPlayTelemetryTracker
  private readonly cb: MatchActorCallbacks

  constructor(opts: {
    dbMatchId: number
    matchId: string
    roomCode: string | null
    ratingPool: RatingPool
    rated: boolean
    allowSpectators: boolean
    whiteDbUserId: number
    blackDbUserId: number
    players: { white: PlayerSummary; black: PlayerSummary }
    timeControl: TimeControl
    initialState?: GameState
    initialWhiteMs?: number
    initialBlackMs?: number
    initialSeq?: number
    repo: Repository
    telemetry: FairPlayTelemetryTracker
    callbacks: MatchActorCallbacks
  }) {
    this.dbMatchId = opts.dbMatchId
    this.matchId = opts.matchId
    this.roomCode = opts.roomCode
    this.ratingPool = opts.ratingPool
    this.rated = opts.rated
    this.allowSpectators = opts.allowSpectators
    this.whiteDbUserId = opts.whiteDbUserId
    this.blackDbUserId = opts.blackDbUserId
    this.players = opts.players
    this.timeControl = opts.timeControl
    this.repo = opts.repo
    this.telemetry = opts.telemetry
    this.cb = opts.callbacks

    this.gameState = opts.initialState ?? createGame()
    this.currentHash = stateHash(this.gameState)
    this.seq = opts.initialSeq ?? this.gameState.moveHistory.length
    this.whiteMs = opts.initialWhiteMs ?? opts.timeControl.initialMs
    this.blackMs = opts.initialBlackMs ?? opts.timeControl.initialMs
    this.turnStartedMonoMs = nowMonoMs()
    this.firstMoveDeadlineEpochMs =
      this.gameState.moveHistory.length < 2 ? Date.now() + opts.timeControl.firstMoveAbortMs : null

    this.armTurnTimer()
  }

  get colorForUserPublicId(): (publicId: string) => Color | null {
    return (publicId: string) => {
      if (this.players.white.userId === publicId) return 'white'
      if (this.players.black.userId === publicId) return 'black'
      return null
    }
  }

  get dbUserIdForColor(): (color: Color) => number {
    return (color: Color) => (color === 'white' ? this.whiteDbUserId : this.blackDbUserId)
  }

  get isEnded(): boolean {
    return this.termination !== null
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn)
    this.chain = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private liveClockSnapshot(): ClockSnapshot {
    const serverEpochMs = Date.now()
    if (this.termination || this.gameState.status.kind !== 'active') {
      return {
        whiteMs: this.whiteMs,
        blackMs: this.blackMs,
        activeColor: null,
        firstMoveDeadlineEpochMs: null,
        serverEpochMs,
      }
    }
    const ply = this.gameState.moveHistory.length
    const active = this.gameState.currentPlayer
    if (ply < 2) {
      return {
        whiteMs: this.whiteMs,
        blackMs: this.blackMs,
        activeColor: active,
        firstMoveDeadlineEpochMs: this.firstMoveDeadlineEpochMs,
        serverEpochMs,
      }
    }
    const elapsed = Math.max(0, nowMonoMs() - this.turnStartedMonoMs)
    return {
      whiteMs: active === 'white' ? Math.max(0, this.whiteMs - elapsed) : this.whiteMs,
      blackMs: active === 'black' ? Math.max(0, this.blackMs - elapsed) : this.blackMs,
      activeColor: active,
      firstMoveDeadlineEpochMs: null,
      serverEpochMs,
    }
  }

  snapshot(): MatchSnapshot {
    return {
      protocolVersion: PROTOCOL_VERSION,
      rulesetVersion: RULESET_VERSION,
      matchId: this.matchId,
      roomCode: this.roomCode,
      rated: this.rated,
      seq: this.seq,
      ply: this.gameState.moveHistory.length,
      timeControl: this.timeControl,
      players: this.players,
      spectatorCount: this.spectatorCount,
      pendingDrawOfferBy: this.pendingDrawOfferBy,
      pendingRematchBy: this.pendingRematchBy,
      presence: {
        white: { ...this.presence.white },
        black: { ...this.presence.black },
      },
      clocks: this.liveClockSnapshot(),
      gameState: this.gameState,
      termination: this.termination,
      stateHash: this.currentHash,
    }
  }

  setSpectatorCount(count: number): void {
    this.spectatorCount = count
  }

  getDeltasSince(lastKnownSeq: number): { deltas: MatchDelta[]; resetRequired: boolean } {
    if (lastKnownSeq >= this.seq) return { deltas: [], resetRequired: false }
    if (this.deltaRing.length === 0) return { deltas: [], resetRequired: true }
    const earliestSeq = this.deltaRing[0].seq
    if (lastKnownSeq < earliestSeq - 1) return { deltas: [], resetRequired: true }
    return {
      deltas: this.deltaRing.filter(d => d.seq > lastKnownSeq),
      resetRequired: false,
    }
  }

  private armTurnTimer(): void {
    if (this.clockTimeoutTimer) {
      clearTimeout(this.clockTimeoutTimer)
      this.clockTimeoutTimer = null
    }
    if (this.termination || this.gameState.status.kind !== 'active') return

    const ply = this.gameState.moveHistory.length
    if (ply < 2) {
      const remainingAbortMs = Math.max(50, (this.firstMoveDeadlineEpochMs ?? Date.now()) - Date.now())
      this.clockTimeoutTimer = setTimeout(() => {
        void this.enqueue(async () => {
          if (this.termination || this.gameState.moveHistory.length >= 2) return
          await this.finishWith({ kind: 'aborted', reason: 'first_move_timeout' })
        })
      }, remainingAbortMs)
      this.clockTimeoutTimer.unref()
      return
    }

    const active = this.gameState.currentPlayer
    const activeMs = active === 'white' ? this.whiteMs : this.blackMs
    this.clockTimeoutTimer = setTimeout(() => {
      void this.enqueue(async () => {
        if (this.termination || this.gameState.currentPlayer !== active) return
        if (active === 'white') this.whiteMs = 0
        else this.blackMs = 0
        await this.finishWith({
          kind: 'timeout',
          winner: active === 'white' ? 'black' : 'white',
          timedOutColor: active,
        })
      })
    }, Math.max(50, activeMs + MAX_LAG_GRACE_MS))
    this.clockTimeoutTimer.unref()
  }

  async setPlayerConnected(userPublicId: string, connected: boolean): Promise<void> {
    await this.enqueue(async () => {
      const color = this.colorForUserPublicId(userPublicId)
      if (!color) return

      if (this.disconnectTimers[color]) {
        clearTimeout(this.disconnectTimers[color]!)
        this.disconnectTimers[color] = null
      }

      if (connected) {
        this.presence[color] = { connected: true, graceExpiresAtEpochMs: null }
        this.cb.onPresence(this.matchId, color, true, null)
        return
      }

      const graceMs = this.timeControl.disconnectGraceMs
      const expiresAt = this.termination ? null : Date.now() + graceMs
      this.presence[color] = { connected: false, graceExpiresAtEpochMs: expiresAt }
      this.cb.onPresence(this.matchId, color, false, expiresAt)

      if (!this.termination) {
        this.disconnectTimers[color] = setTimeout(() => {
          void this.enqueue(async () => {
            if (this.termination || this.presence[color].connected) return
            await this.finishWith({
              kind: 'abandoned',
              winner: color === 'white' ? 'black' : 'white',
              abandonedColor: color,
            })
          })
        }, graceMs)
        this.disconnectTimers[color]!.unref()
      }
    })
  }

  async submitAction(opts: {
    userPublicId: string
    expectedPly: number
    idempotencyKey: string
    rawAction: unknown
    rttMs?: number
  }): Promise<SubmitActionOutcome> {
    return this.enqueue(async () => {
      // Step 1: Seat authorization
      const seatColor = this.colorForUserPublicId(opts.userPublicId)
      if (!seatColor) {
        return { accepted: false, error: ErrorCode.FORBIDDEN }
      }

      // Step 2: Match active check
      if (this.termination || this.gameState.status.kind !== 'active') {
        return { accepted: false, error: ErrorCode.MATCH_ENDED }
      }

      // Step 3: Idempotency deduplication
      const cached = this.idempotencyCache.get(opts.idempotencyKey)
      if (cached) return cached

      const cacheResult = (res: SubmitActionOutcome): SubmitActionOutcome => {
        this.idempotencyCache.set(opts.idempotencyKey, res)
        this.idempotencyOrder.push(opts.idempotencyKey)
        if (this.idempotencyOrder.length > 200) {
          const oldest = this.idempotencyOrder.shift()
          if (oldest) this.idempotencyCache.delete(oldest)
        }
        return res
      }

      // Step 4: Turn ownership
      if (this.gameState.currentPlayer !== seatColor) {
        return cacheResult({ accepted: false, error: ErrorCode.NOT_YOUR_TURN })
      }

      // Step 5: Expected ply monotonicity
      const currentPly = this.gameState.moveHistory.length
      if (opts.expectedPly < currentPly) {
        return cacheResult({ accepted: false, error: ErrorCode.STALE_PLY })
      }
      if (opts.expectedPly > currentPly) {
        return cacheResult({ accepted: false, error: ErrorCode.OUT_OF_ORDER_PLY })
      }

      // Step 6: Strict shape & engine legality check
      const parsedAction: Action | null = parseAction(opts.rawAction)
      if (!parsedAction) {
        return cacheResult({ accepted: false, error: ErrorCode.INVALID_ACTION })
      }
      const legal = legalActions(this.gameState)
      if (!legal.some(candidate => sameAction(candidate, parsedAction))) {
        return cacheResult({ accepted: false, error: ErrorCode.ILLEGAL_ACTION })
      }

      // Step 7: Monotonic clock accounting + bounded lag compensation
      const nowMono = nowMonoMs()
      const rawElapsedMs = Math.max(0, nowMono - this.turnStartedMonoMs)
      const lagCreditMs = Math.min(MAX_LAG_GRACE_MS, Math.max(0, Math.round((opts.rttMs ?? 0) / 2)))
      const effectiveElapsedMs = Math.max(0, rawElapsedMs - lagCreditMs)

      let thinkTimeMs = 0
      if (currentPly >= 2) {
        thinkTimeMs = effectiveElapsedMs
        if (seatColor === 'white') {
          this.whiteMs = Math.max(0, this.whiteMs - effectiveElapsedMs)
          if (this.whiteMs <= 0) {
            await this.finishWith({ kind: 'timeout', winner: 'black', timedOutColor: 'white' })
            return cacheResult({ accepted: false, error: ErrorCode.MATCH_ENDED })
          }
          this.whiteMs += this.timeControl.incrementMs
        } else {
          this.blackMs = Math.max(0, this.blackMs - effectiveElapsedMs)
          if (this.blackMs <= 0) {
            await this.finishWith({ kind: 'timeout', winner: 'white', timedOutColor: 'black' })
            return cacheResult({ accepted: false, error: ErrorCode.MATCH_ENDED })
          }
          this.blackMs += this.timeControl.incrementMs
        }
      }

      // Step 8: Deterministic engine transition + delta + MySQL persistence
      const nextState = applyAction(this.gameState, parsedAction)
      if (!nextState) {
        return cacheResult({ accepted: false, error: ErrorCode.ILLEGAL_ACTION })
      }

      this.gameState = nextState
      this.currentHash = stateHash(nextState)
      this.seq += 1
      this.turnStartedMonoMs = nowMono
      if (this.pendingDrawOfferBy && this.pendingDrawOfferBy !== seatColor) {
        this.pendingDrawOfferBy = null
        this.cb.onDrawOffer(this.matchId, null)
      }

      const plyIndex = nextState.moveHistory.length
      if (plyIndex < 2) {
        this.firstMoveDeadlineEpochMs = Date.now() + this.timeControl.firstMoveAbortMs
      } else {
        this.firstMoveDeadlineEpochMs = null
      }

      const turn = nextState.moveHistory[plyIndex - 1]
      const clocks: ClockSnapshot = {
        whiteMs: this.whiteMs,
        blackMs: this.blackMs,
        activeColor: nextState.status.kind === 'active' ? nextState.currentPlayer : null,
        firstMoveDeadlineEpochMs: this.firstMoveDeadlineEpochMs,
        serverEpochMs: Date.now(),
      }

      const delta: MatchDelta = {
        matchId: this.matchId,
        seq: this.seq,
        ply: plyIndex,
        action: parsedAction,
        turn,
        status: nextState.status,
        clocks,
        stateHash: this.currentHash,
      }
      this.deltaRing.push(delta)
      if (this.deltaRing.length > DELTA_RING_SIZE) {
        this.deltaRing.shift()
      }

      const notation = turn.description
      await this.repo.recordMove({
        matchId: this.dbMatchId,
        plyIndex,
        turn,
        action: parsedAction,
        notation,
        positionHashHex: this.currentHash,
        whiteClockMs: this.whiteMs,
        blackClockMs: this.blackMs,
        thinkTimeMs,
        playedAt: new Date(),
      })

      if (plyIndex % 20 === 0 || nextState.status.kind !== 'active') {
        await this.repo.recordSnapshot({
          matchId: this.dbMatchId,
          plyIndex,
          positionHashHex: this.currentHash,
          coreState: coreStateOf(nextState),
          repetitionCounts: repetitionCountsMap(nextState.repetitionHistory),
          whiteClockMs: this.whiteMs,
          blackClockMs: this.blackMs,
          isFinal: nextState.status.kind !== 'active',
        })
      }

      const userId = this.dbUserIdForColor(seatColor)
      this.telemetry.record(this.matchId, {
        userId,
        ply: plyIndex,
        thinkTimeMs,
        clockRemainingMs: seatColor === 'white' ? this.whiteMs : this.blackMs,
      })

      this.cb.onDelta(this.matchId, delta)

      if (nextState.status.kind === 'checkmate') {
        await this.finishWith({ kind: 'checkmate', winner: nextState.status.winner })
      } else if (nextState.status.kind === 'draw') {
        await this.finishWith({ kind: 'draw', reason: nextState.status.reason })
      } else {
        this.armTurnTimer()
      }

      return cacheResult({ accepted: true })
    })
  }

  async offerDraw(userPublicId: string): Promise<{ ok: boolean; error?: string }> {
    return this.enqueue(async () => {
      const color = this.colorForUserPublicId(userPublicId)
      if (!color) return { ok: false, error: ErrorCode.FORBIDDEN }
      if (this.termination) return { ok: false, error: ErrorCode.MATCH_ENDED }
      this.pendingDrawOfferBy = color
      this.cb.onDrawOffer(this.matchId, color)
      return { ok: true }
    })
  }

  async respondDraw(userPublicId: string, accept: boolean): Promise<{ ok: boolean; error?: string }> {
    return this.enqueue(async () => {
      const color = this.colorForUserPublicId(userPublicId)
      if (!color) return { ok: false, error: ErrorCode.FORBIDDEN }
      if (this.termination) return { ok: false, error: ErrorCode.MATCH_ENDED }
      if (!this.pendingDrawOfferBy || this.pendingDrawOfferBy === color) {
        return { ok: false, error: ErrorCode.INVALID_ACTION }
      }
      this.pendingDrawOfferBy = null
      if (!accept) {
        this.cb.onDrawOffer(this.matchId, null)
        return { ok: true }
      }
      await this.finishWith({ kind: 'draw', reason: 'agreement' })
      return { ok: true }
    })
  }

  async claimDrawReason(userPublicId: string, reason: ClaimableDrawReason): Promise<{ ok: boolean; error?: string }> {
    return this.enqueue(async () => {
      const color = this.colorForUserPublicId(userPublicId)
      if (!color) return { ok: false, error: ErrorCode.FORBIDDEN }
      if (this.termination || this.gameState.status.kind !== 'active') {
        return { ok: false, error: ErrorCode.MATCH_ENDED }
      }
      if (!this.gameState.status.claimable.includes(reason)) {
        return { ok: false, error: ErrorCode.ILLEGAL_ACTION }
      }
      const nextState = claimDraw(this.gameState, reason)
      if (!nextState) return { ok: false, error: ErrorCode.ILLEGAL_ACTION }
      this.gameState = nextState
      this.currentHash = stateHash(nextState)
      await this.finishWith({ kind: 'draw', reason })
      return { ok: true }
    })
  }

  async resign(userPublicId: string): Promise<{ ok: boolean; error?: string }> {
    return this.enqueue(async () => {
      const color = this.colorForUserPublicId(userPublicId)
      if (!color) return { ok: false, error: ErrorCode.FORBIDDEN }
      if (this.termination) return { ok: false, error: ErrorCode.MATCH_ENDED }
      await this.finishWith({
        kind: 'resignation',
        winner: color === 'white' ? 'black' : 'white',
        resignedColor: color,
      })
      return { ok: true }
    })
  }

  async abortMatch(userPublicId: string): Promise<{ ok: boolean; error?: string }> {
    return this.enqueue(async () => {
      const color = this.colorForUserPublicId(userPublicId)
      if (!color) return { ok: false, error: ErrorCode.FORBIDDEN }
      if (this.termination) return { ok: false, error: ErrorCode.MATCH_ENDED }
      if (this.gameState.moveHistory.length >= 2) {
        return { ok: false, error: ErrorCode.ILLEGAL_ACTION }
      }
      await this.finishWith({ kind: 'aborted', reason: 'host_cancelled' })
      return { ok: true }
    })
  }

  async offerRematch(userPublicId: string): Promise<{ ok: boolean; error?: string }> {
    return this.enqueue(async () => {
      const color = this.colorForUserPublicId(userPublicId)
      if (!color) return { ok: false, error: ErrorCode.FORBIDDEN }
      if (!this.termination) return { ok: false, error: ErrorCode.INVALID_ACTION }
      if (this.rematchTimer) clearTimeout(this.rematchTimer)
      this.pendingRematchBy = color
      this.cb.onRematchOffer(this.matchId, color)
      this.rematchTimer = setTimeout(() => {
        if (this.pendingRematchBy === color) {
          this.pendingRematchBy = null
          this.cb.onRematchDeclined(this.matchId)
        }
      }, 30_000)
      this.rematchTimer.unref()
      return { ok: true }
    })
  }

  async respondRematch(
    userPublicId: string,
    accept: boolean,
  ): Promise<{ ok: boolean; shouldCreate?: boolean; error?: string }> {
    return this.enqueue(async () => {
      const color = this.colorForUserPublicId(userPublicId)
      if (!color) return { ok: false, error: ErrorCode.FORBIDDEN }
      if (!this.termination || !this.pendingRematchBy || this.pendingRematchBy === color) {
        return { ok: false, error: ErrorCode.INVALID_ACTION }
      }
      if (this.rematchTimer) {
        clearTimeout(this.rematchTimer)
        this.rematchTimer = null
      }
      this.pendingRematchBy = null
      if (!accept) {
        this.cb.onRematchDeclined(this.matchId)
      }
      return { ok: true, shouldCreate: accept }
    })
  }

  private async finishWith(termination: MatchTermination): Promise<void> {
    if (this.termination) return
    this.termination = termination
    this.firstMoveDeadlineEpochMs = null
    if (this.clockTimeoutTimer) {
      clearTimeout(this.clockTimeoutTimer)
      this.clockTimeoutTimer = null
    }
    for (const c of ['white', 'black'] as const) {
      if (this.disconnectTimers[c]) {
        clearTimeout(this.disconnectTimers[c]!)
        this.disconnectTimers[c] = null
      }
    }

    const clocks = this.liveClockSnapshot()
    const settled = await this.repo.settleMatch({
      matchId: this.dbMatchId,
      whiteUserId: this.whiteDbUserId,
      blackUserId: this.blackDbUserId,
      ratingPool: this.ratingPool,
      isRated: this.rated,
      termination,
      totalPlies: this.gameState.moveHistory.length,
      whiteClockMs: this.whiteMs,
      blackClockMs: this.blackMs,
      finalStateHashHex: this.currentHash,
    })

    const ratingDeltas: MatchEndedRatingDeltas | null =
      settled &&
      settled.isRated &&
      settled.whiteEloBefore != null &&
      settled.whiteEloAfter != null &&
      settled.blackEloBefore != null &&
      settled.blackEloAfter != null
        ? {
            white: {
              before: settled.whiteEloBefore,
              after: settled.whiteEloAfter,
              delta: settled.whiteEloAfter - settled.whiteEloBefore,
            },
            black: {
              before: settled.blackEloBefore,
              after: settled.blackEloAfter,
              delta: settled.blackEloAfter - settled.blackEloBefore,
            },
          }
        : null

    for (const color of ['white', 'black'] as const) {
      const uid = this.dbUserIdForColor(color)
      const evalRes = this.telemetry.evaluate(this.matchId, uid)
      if (evalRes.suspicious) {
        await this.repo.recordFairPlayCase({
          userId: uid,
          triggerSource: 'timing_anomaly',
          suspicionScore: evalRes.suspicionScore,
          evidence: {
            matchPublicId: this.matchId,
            meanMs: evalRes.meanMs,
            stdDevMs: evalRes.stdDevMs,
            sampleCount: evalRes.sampleCount,
          },
        })
        await this.repo.logAuditEvent({
          targetUserId: uid,
          matchId: this.dbMatchId,
          eventCategory: 'moderation',
          eventAction: 'fair_play_timing_flagged',
          payload: {
            suspicionScore: evalRes.suspicionScore,
            meanMs: evalRes.meanMs,
            stdDevMs: evalRes.stdDevMs,
          },
        })
      }
    }
    this.telemetry.clearMatch(this.matchId)

    this.cb.onEnded(this.matchId, termination, clocks, ratingDeltas)
    this.cb.onSettled(this.matchId, this.whiteDbUserId, this.blackDbUserId, termination)
  }

  dispose(): void {
    if (this.clockTimeoutTimer) {
      clearTimeout(this.clockTimeoutTimer)
      this.clockTimeoutTimer = null
    }
    if (this.rematchTimer) {
      clearTimeout(this.rematchTimer)
      this.rematchTimer = null
    }
    for (const c of ['white', 'black'] as const) {
      if (this.disconnectTimers[c]) {
        clearTimeout(this.disconnectTimers[c]!)
        this.disconnectTimers[c] = null
      }
    }
  }
}
