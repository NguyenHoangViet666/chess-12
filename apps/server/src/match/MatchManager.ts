import { applyAction, createGame } from '@chess12/engine/game'
import { stateHash } from '@chess12/engine/verify'
import {
  classifyRatingPool,
  type MatchSnapshot,
  type PlatformKind,
  type RatingPool,
  type TimeControl,
} from '@chess12/protocol'
import { generateUuid } from '../auth/tokens.js'
import type { Coordinator } from '../coord/coordinator.js'
import { toSessionPlatform, type Repository } from '../db/repository.js'
import type { FairPlayTelemetryTracker } from '../fairplay/telemetry.js'
import { MatchActor, coreStateOf, type MatchActorCallbacks } from './MatchActor.js'

export interface CreateLiveMatchParams {
  sourceKind: 'matchmaking' | 'custom_room' | 'friend_challenge' | 'rematch'
  customRoomId: number | null
  roomCode: string | null
  whiteUserId: number
  blackUserId: number
  whitePlatform: PlatformKind
  blackPlatform: PlatformKind
  rated: boolean
  allowSpectators: boolean
  timeControl: TimeControl
}

export class MatchManager {
  private readonly actors = new Map<string, MatchActor>()
  private readonly cleanupTimers = new Map<string, NodeJS.Timeout>()
  private readonly repo: Repository
  private readonly coord: Coordinator
  private readonly telemetry: FairPlayTelemetryTracker
  private callbacks: MatchActorCallbacks

  constructor(opts: {
    repo: Repository
    coord: Coordinator
    telemetry: FairPlayTelemetryTracker
    callbacks: MatchActorCallbacks
  }) {
    this.repo = opts.repo
    this.coord = opts.coord
    this.telemetry = opts.telemetry
    this.callbacks = opts.callbacks
  }

  setCallbacks(callbacks: MatchActorCallbacks): void {
    this.callbacks = callbacks
  }

  private scheduleEviction(matchId: string): void {
    if (this.cleanupTimers.has(matchId)) return
    const timer = setTimeout(() => {
      const actor = this.actors.get(matchId)
      if (actor) {
        actor.dispose()
        this.actors.delete(matchId)
      }
      this.cleanupTimers.delete(matchId)
    }, 120_000)
    timer.unref()
    this.cleanupTimers.set(matchId, timer)
  }

  private wireActorCallbacks(whitePublicId: string, blackPublicId: string): MatchActorCallbacks {
    return {
      onDelta: (id, delta) => this.callbacks.onDelta(id, delta),
      onEnded: (id, termination, clocks, ratingDeltas) => {
        void this.coord.clearActiveMatch(whitePublicId, id)
        void this.coord.clearActiveMatch(blackPublicId, id)
        this.callbacks.onEnded(id, termination, clocks, ratingDeltas)
        this.scheduleEviction(id)
      },
      onPresence: (id, color, connected, grace) => this.callbacks.onPresence(id, color, connected, grace),
      onDrawOffer: (id, by) => this.callbacks.onDrawOffer(id, by),
      onRematchOffer: (id, by) => this.callbacks.onRematchOffer(id, by),
      onRematchDeclined: id => this.callbacks.onRematchDeclined(id),
      onSettled: (id, wId, bId, term) => this.callbacks.onSettled(id, wId, bId, term),
    }
  }

  async createMatch(params: CreateLiveMatchParams): Promise<MatchActor> {
    const publicId = generateUuid()
    const initialState = createGame()
    const initHash = stateHash(initialState)
    const pool: RatingPool = classifyRatingPool(params.timeControl.initialMs, params.timeControl.incrementMs)

    const whiteSummary = await this.repo.getPlayerSummary(params.whiteUserId, pool, params.whitePlatform)
    const blackSummary = await this.repo.getPlayerSummary(params.blackUserId, pool, params.blackPlatform)

    const matchRow = await this.repo.createMatch({
      publicId,
      sourceKind: params.sourceKind,
      customRoomId: params.customRoomId,
      whiteUserId: params.whiteUserId,
      blackUserId: params.blackUserId,
      whitePlatform: toSessionPlatform(params.whitePlatform),
      blackPlatform: toSessionPlatform(params.blackPlatform),
      ratingPool: pool,
      isRated: params.rated,
      allowSpectators: params.allowSpectators,
      timeControl: params.timeControl,
      initialStateHashHex: initHash,
      initialCoreState: coreStateOf(initialState),
    })

    const actor = new MatchActor({
      dbMatchId: matchRow.id,
      matchId: publicId,
      roomCode: params.roomCode,
      ratingPool: pool,
      rated: params.rated,
      allowSpectators: params.allowSpectators,
      whiteDbUserId: params.whiteUserId,
      blackDbUserId: params.blackUserId,
      players: { white: whiteSummary, black: blackSummary },
      timeControl: params.timeControl,
      initialState,
      repo: this.repo,
      telemetry: this.telemetry,
      callbacks: this.wireActorCallbacks(whiteSummary.userId, blackSummary.userId),
    })

    this.actors.set(publicId, actor)
    await this.coord.setActiveMatch(whiteSummary.userId, publicId, 'white')
    await this.coord.setActiveMatch(blackSummary.userId, publicId, 'black')
    return actor
  }

  async recoverActiveMatches(): Promise<number> {
    const list = await this.repo.listRecoverableMatches()
    let restored = 0
    for (const item of list) {
      if (this.actors.has(item.match.publicId)) continue
      let state = createGame()
      let ok = true
      for (const mv of item.moves) {
        const next = applyAction(state, mv.action)
        if (!next) {
          ok = false
          break
        }
        state = next
      }
      if (!ok || state.status.kind !== 'active') continue

      const actor = new MatchActor({
        dbMatchId: item.match.id,
        matchId: item.match.publicId,
        roomCode: item.roomCode,
        ratingPool: item.match.ratingPool,
        rated: item.match.isRated,
        allowSpectators: item.match.allowSpectators,
        whiteDbUserId: item.match.whiteUserId,
        blackDbUserId: item.match.blackUserId,
        players: { white: item.whitePlayer, black: item.blackPlayer },
        timeControl: item.match.timeControl,
        initialState: state,
        initialWhiteMs: item.whiteClockMs,
        initialBlackMs: item.blackClockMs,
        initialSeq: item.moves.length,
        repo: this.repo,
        telemetry: this.telemetry,
        callbacks: this.wireActorCallbacks(item.whitePlayer.userId, item.blackPlayer.userId),
      })
      this.actors.set(item.match.publicId, actor)
      await this.coord.setActiveMatch(item.whitePlayer.userId, item.match.publicId, 'white')
      await this.coord.setActiveMatch(item.blackPlayer.userId, item.match.publicId, 'black')
      restored++
    }
    return restored
  }

  getActor(matchId: string): MatchActor | null {
    return this.actors.get(matchId) ?? null
  }

  listLiveSnapshots(): MatchSnapshot[] {
    const out: MatchSnapshot[] = []
    for (const actor of this.actors.values()) {
      if (!actor.isEnded && actor.allowSpectators) {
        out.push(actor.snapshot())
      }
    }
    return out
  }

  closeAll(): void {
    for (const timer of this.cleanupTimers.values()) clearTimeout(timer)
    this.cleanupTimers.clear()
    for (const actor of this.actors.values()) {
      actor.dispose()
    }
    this.actors.clear()
  }
}
