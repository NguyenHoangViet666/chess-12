import { createGame } from '@chess12/engine/game'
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
      callbacks: {
        onDelta: (id, delta) => this.callbacks.onDelta(id, delta),
        onEnded: (id, termination, clocks) => {
          void this.coord.clearActiveMatch(whiteSummary.userId, id)
          void this.coord.clearActiveMatch(blackSummary.userId, id)
          this.callbacks.onEnded(id, termination, clocks)
        },
        onPresence: (id, color, connected, grace) => this.callbacks.onPresence(id, color, connected, grace),
        onDrawOffer: (id, by) => this.callbacks.onDrawOffer(id, by),
        onRematchOffer: (id, by) => this.callbacks.onRematchOffer(id, by),
        onSettled: (id, wId, bId, term) => this.callbacks.onSettled(id, wId, bId, term),
      },
    })

    this.actors.set(publicId, actor)
    await this.coord.setActiveMatch(whiteSummary.userId, publicId, 'white')
    await this.coord.setActiveMatch(blackSummary.userId, publicId, 'black')
    return actor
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
    for (const actor of this.actors.values()) {
      actor.dispose()
    }
    this.actors.clear()
  }
}
