import { applyAction } from '@chess12/engine/game'
import type { Action, ClaimableDrawReason, Color } from '@chess12/engine/model'
import {
  PROTOCOL_VERSION, RULESET_VERSION, type ClockSnapshot,
  type MatchChatPayload, type MatchDelta, type MatchEndedRatingDeltas,
  type MatchSnapshot, type MatchTermination, type QueueStatusPayload, type TimeControlPreset,
} from '@chess12/protocol'
import { io, type Socket } from 'socket.io-client'
import type { ChessApiClient } from './apiClient.js'
import type { PlatformAdapter } from './platformAdapter.js'
import { useAuthStore, useLiveMatchStore, useSocketStore } from './stores.js'

type TimerHandle = ReturnType<typeof setIntervalLegacy>
function setIntervalLegacy(fn: () => void, ms: number): unknown {
  return (globalThis as unknown as { setInterval: (cb: () => void, delay: number) => unknown }).setInterval(fn, ms)
}
function clearIntervalLegacy(handle: unknown): void {
  ;(globalThis as unknown as { clearInterval: (id: unknown) => void }).clearInterval(handle)
}

function createIdempotencyKey(): string {
  const c = (globalThis as unknown as { crypto?: { randomUUID?: () => string } }).crypto
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID()
  }
  return `act-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
}

export class MatchSocketClient {
  private readonly adapter: PlatformAdapter
  private readonly api: ChessApiClient
  private socket: Socket | null = null
  private pingTimer: TimerHandle | null = null
  private activeMatchId: string | null = null
  private spectatingMatchId: string | null = null
  private onMatchFoundCb: ((matchId: string) => void) | null = null
  private onRematchCreatedCb: ((matchId: string) => void) | null = null
  private onQueueStatusCb: ((status: QueueStatusPayload) => void) | null = null
  private onRoomMatchedCb: ((payload: { roomCode: string; matchId: string }) => void) | null = null
  private onSocialEventCb: ((payload: { kind: string; data: unknown }) => void) | null = null

  constructor(adapter: PlatformAdapter, api: ChessApiClient) {
    this.adapter = adapter
    this.api = api
  }

  onMatchFound(cb: (matchId: string) => void): () => void {
    this.onMatchFoundCb = cb
    return () => {
      if (this.onMatchFoundCb === cb) this.onMatchFoundCb = null
    }
  }

  onRematchCreated(cb: (matchId: string) => void): () => void {
    this.onRematchCreatedCb = cb
    return () => {
      if (this.onRematchCreatedCb === cb) this.onRematchCreatedCb = null
    }
  }

  onQueueStatus(cb: (status: QueueStatusPayload) => void): () => void {
    this.onQueueStatusCb = cb
    return () => {
      if (this.onQueueStatusCb === cb) this.onQueueStatusCb = null
    }
  }

  onRoomMatched(cb: (payload: { roomCode: string; matchId: string }) => void): () => void {
    this.onRoomMatchedCb = cb
    return () => {
      if (this.onRoomMatchedCb === cb) this.onRoomMatchedCb = null
    }
  }

  onSocialEvent(cb: (payload: { kind: string; data: unknown }) => void): () => void {
    this.onSocialEventCb = cb
    return () => {
      if (this.onSocialEventCb === cb) this.onSocialEventCb = null
    }
  }

  private async mintFreshHandshakeAuth(): Promise<Record<string, unknown>> {
    try {
      await this.api.ensureGuestSession()
      const { ticket } = await this.api.getWsTicket()
      return {
        ticket,
        protocolVersion: PROTOCOL_VERSION,
        rulesetVersion: RULESET_VERSION,
        platform: this.adapter.platform,
        clientVersion: this.adapter.clientVersion,
      }
    } catch {
      return {
        ticket: 'invalid-refresh-failed',
        protocolVersion: PROTOCOL_VERSION,
        rulesetVersion: RULESET_VERSION,
        platform: this.adapter.platform,
        clientVersion: this.adapter.clientVersion,
      }
    }
  }

  async connect(): Promise<void> {
    if (this.socket?.connected) return
    if (this.socket) {
      this.socket.connect()
      return
    }
    useSocketStore.getState().setConnecting()
    await this.api.ensureGuestSession()

    const socket = io(`${this.adapter.wsBaseUrl}/v1/game`, {
      transports: ['websocket', 'polling'],
      auth: cb => {
        void this.mintFreshHandshakeAuth().then(payload => cb(payload))
      },
      reconnection: true,
      reconnectionDelay: 350,
      reconnectionDelayMax: 10_000,
    })

    this.socket = socket
    this.bindListeners(socket)
  }

  disconnect(): void {
    if (this.pingTimer) {
      clearIntervalLegacy(this.pingTimer)
      this.pingTimer = null
    }
    this.socket?.disconnect()
    this.socket = null
    useSocketStore.getState().setDisconnected()
  }

  private bindListeners(socket: Socket): void {
    socket.on('connect', () => {
      useSocketStore.getState().setConnected()
      this.startPingLoop()
      if (this.activeMatchId) {
        const seq = useLiveMatchStore.getState().snapshot?.seq
        socket.emit('match.join', { matchId: this.activeMatchId, ...(seq !== undefined ? { lastKnownSeq: seq } : {}) })
      } else if (this.spectatingMatchId) {
        socket.emit('spectate.join', { matchId: this.spectatingMatchId })
      }
    })

    socket.on('disconnect', () => {
      if (this.pingTimer) {
        clearIntervalLegacy(this.pingTimer)
        this.pingTimer = null
      }
      useSocketStore.getState().setDisconnected()
    })

    socket.on('connect_error', err => {
      useSocketStore.getState().setDisconnected(err.message)
    })

    socket.on('clock.pong', (payload: { clientTimeMs: number; serverEpochMs: number }) => {
      const rtt = Math.max(0, Date.now() - payload.clientTimeMs)
      const offset = payload.serverEpochMs - (payload.clientTimeMs + rtt / 2)
      useSocketStore.getState().setClockMetrics(Math.round(rtt), Math.round(offset))
    })

    socket.on('clock.probe', (ack?: unknown) => {
      if (typeof ack === 'function') (ack as () => void)()
    })

    socket.on('clock.sync', (payload: { matchId: string; clocks: ClockSnapshot }) => {
      if (useLiveMatchStore.getState().matchId === payload.matchId) {
        useLiveMatchStore.getState().syncClocks(payload.clocks)
      }
    })

    socket.on('queue.status', (payload: QueueStatusPayload) => {
      this.onQueueStatusCb?.(payload)
    })

    socket.on('match.found', (payload: { matchId: string }) => {
      this.onMatchFoundCb?.(payload.matchId)
    })

    socket.on('room.matched', (payload: { roomCode: string; matchId: string }) => {
      this.onRoomMatchedCb?.(payload)
    })

    socket.on('social.event', (payload: { kind: string; data: unknown }) => {
      this.onSocialEventCb?.(payload)
    })

    socket.on('match.snapshot', (snapshot: MatchSnapshot) => {
      useLiveMatchStore.getState().hydrateSnapshot(snapshot)
    })

    socket.on('match.delta', (delta: MatchDelta) => {
      const store = useLiveMatchStore.getState()
      const userId = useAuthStore.getState().user?.userId
      const myColor = store.snapshot
        ? store.snapshot.players.white.userId === userId
          ? 'white'
          : store.snapshot.players.black.userId === userId
            ? 'black'
            : null
        : null
      const { hashMismatch } = store.applyServerDelta(delta, myColor)
      if (hashMismatch) {
        socket.emit('match.sync_request', {
          matchId: delta.matchId,
          lastKnownSeq: store.snapshot?.seq ?? 0,
        })
        return
      }
      this.tryFlushPremove()
    })

    socket.on('match.action_ack', (ack: { matchId: string; idempotencyKey: string; accepted: boolean; error?: string }) => {
      useLiveMatchStore.getState().ackAction(ack.idempotencyKey, ack.accepted, ack.error)
    })

    socket.on('presence.status', (payload: { color: Color; connected: boolean; graceExpiresAtEpochMs: number | null }) => {
      useLiveMatchStore.getState().setPresence(payload.color, payload.connected, payload.graceExpiresAtEpochMs)
    })

    socket.on('spectator.count', (payload: { count: number }) => {
      useLiveMatchStore.getState().setSpectatorCount(payload.count)
    })

    socket.on('offer.draw_received', (payload: { by: Color }) => {
      useLiveMatchStore.getState().setDrawOffer(payload.by)
    })

    socket.on('offer.draw_declined', () => {
      useLiveMatchStore.getState().setDrawOffer(null)
    })

    socket.on('match.rematch_offered', (payload: { by: Color }) => {
      useLiveMatchStore.getState().setRematchOffer(payload.by)
    })

    socket.on('match.rematch_declined', () => {
      useLiveMatchStore.getState().setRematchDeclined(true)
    })

    socket.on('match.rematch_created', (payload: { matchId: string }) => {
      this.onRematchCreatedCb?.(payload.matchId)
    })

    socket.on('match.chat', (payload: MatchChatPayload) => {
      if (useLiveMatchStore.getState().matchId === payload.matchId) {
        useLiveMatchStore.getState().addChatMessage(payload)
      }
    })

    socket.on('match.ended', (payload: { termination: MatchTermination; clocks?: ClockSnapshot; ratingDeltas?: MatchEndedRatingDeltas | null }) => {
      useLiveMatchStore.getState().setTermination(payload.termination, payload.clocks, payload.ratingDeltas ?? null)
    })
  }

  private startPingLoop(): void {
    if (this.pingTimer) clearIntervalLegacy(this.pingTimer)
    this.socket?.emit('clock.ping', { clientTimeMs: Date.now() })
    this.pingTimer = setIntervalLegacy(() => {
      if (this.socket?.connected) {
        this.socket.emit('clock.ping', { clientTimeMs: Date.now() })
      }
    }, 5_000)
  }

  joinQueue(preset: Exclude<TimeControlPreset, 'custom'>, rated: boolean): void {
    this.socket?.emit('queue.join', { preset, rated })
  }

  leaveQueue(): void {
    this.socket?.emit('queue.leave')
  }

  joinMatch(matchId: string, lastKnownSeq?: number): void {
    this.spectatingMatchId = null
    this.activeMatchId = matchId
    this.socket?.emit('match.join', { matchId, ...(lastKnownSeq !== undefined ? { lastKnownSeq } : {}) })
  }

  spectateMatch(matchId: string): void {
    this.activeMatchId = null
    this.spectatingMatchId = matchId
    this.socket?.emit('spectate.join', { matchId })
  }

  leaveSpectate(matchId: string): void {
    if (this.spectatingMatchId === matchId) this.spectatingMatchId = null
    this.socket?.emit('spectate.leave', { matchId })
  }

  clearActiveMatch(): void {
    this.activeMatchId = null
    this.spectatingMatchId = null
  }

  requestSync(): void {
    const id = this.activeMatchId ?? this.spectatingMatchId
    if (!id) return
    const seq = useLiveMatchStore.getState().snapshot?.seq ?? 0
    this.socket?.emit('match.sync_request', { matchId: id, lastKnownSeq: seq })
  }

  submitAction(action: Action): boolean {
    const store = useLiveMatchStore.getState()
    const snapshot = store.snapshot
    if (!snapshot || snapshot.termination) return false
    const nextGame = applyAction(store.serverGame, action)
    if (!nextGame) return false

    const pending = {
      idempotencyKey: createIdempotencyKey(),
      expectedPly: store.serverGame.moveHistory.length,
      action,
    }
    store.beginOptimistic(pending, nextGame)
    this.socket?.emit('match.submit_action', {
      matchId: snapshot.matchId,
      expectedPly: pending.expectedPly,
      idempotencyKey: pending.idempotencyKey,
      action,
    })
    return true
  }

  private tryFlushPremove(): void {
    const store = useLiveMatchStore.getState()
    if (!store.premove || !store.snapshot || store.snapshot.termination) return
    const userId = useAuthStore.getState().user?.userId
    const myColor =
      store.snapshot.players.white.userId === userId
        ? 'white'
        : store.snapshot.players.black.userId === userId
          ? 'black'
          : null
    if (!myColor || store.serverGame.currentPlayer !== myColor) return

    const premove = store.premove
    store.setPremove(null)
    this.submitAction(premove)
  }

  claimDraw(matchId: string, reason: ClaimableDrawReason): void {
    this.socket?.emit('draw.claim', { matchId, reason })
  }

  offerDraw(matchId: string): void {
    this.socket?.emit('offer.draw', { matchId })
  }

  respondDraw(matchId: string, accept: boolean): void {
    this.socket?.emit('offer.draw_response', { matchId, accept })
  }

  resign(matchId: string): void {
    this.socket?.emit('match.resign', { matchId })
  }

  abortMatch(matchId: string): void {
    this.socket?.emit('match.abort', { matchId })
  }

  offerRematch(matchId: string): void {
    this.socket?.emit('offer.rematch', { matchId })
  }

  respondRematch(matchId: string, accept: boolean): void {
    this.socket?.emit('offer.rematch_response', { matchId, accept })
  }

  sendChat(matchId: string, text: string): void {
    const trimmed = text.trim()
    if (!trimmed) return
    this.socket?.emit('match.chat', { matchId, text: trimmed })
  }
}
