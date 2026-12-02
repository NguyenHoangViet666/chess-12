import {
  ClockPingSchema,
  DrawClaimSchema,
  ErrorCode,
  MatchChatSchema,
  MatchIdOnlySchema,
  MatchJoinSchema,
  OfferResponseSchema,
  PROTOCOL_VERSION,
  QueueJoinSchema,
  RULESET_VERSION,
  SubmitActionSchema,
  SyncRequestSchema,
  WsHandshakeAuthSchema,
  type PlatformKind,
} from '@chess12/protocol'
import type { Namespace, Server, Socket } from 'socket.io'
import type { Coordinator } from '../coord/coordinator.js'
import type { Repository } from '../db/repository.js'
import type { MatchManager } from '../match/MatchManager.js'

interface SocketSessionData {
  userId: number
  publicId: string
  username: string
  displayName: string
  accountType: 'guest' | 'registered'
  platform: PlatformKind
  clientVersion: string
  rttMs: number
  joinedMatches: Set<string>
}

export function attachGameGateway(opts: {
  io: Server
  repo: Repository
  coord: Coordinator
  matchManager: MatchManager
}): Namespace {
  const nsp = opts.io.of('/v1/game')

  nsp.use(async (socket, next) => {
    const parsed = WsHandshakeAuthSchema.safeParse(socket.handshake.auth)
    if (!parsed.success) {
      return next(new Error(ErrorCode.UNAUTHORIZED))
    }
    const { ticket, protocolVersion, rulesetVersion, platform, clientVersion } = parsed.data
    if (protocolVersion !== PROTOCOL_VERSION || rulesetVersion !== RULESET_VERSION) {
      return next(new Error(ErrorCode.UPGRADE_REQUIRED))
    }
    const record = await opts.coord.consumeWsTicket(ticket)
    if (!record) {
      return next(new Error(ErrorCode.UNAUTHORIZED))
    }
    const data: SocketSessionData = {
      userId: record.userId,
      publicId: record.publicId,
      username: record.username,
      displayName: record.displayName,
      accountType: record.accountType,
      platform,
      clientVersion,
      rttMs: 0,
      joinedMatches: new Set<string>(),
    }
    socket.data = data
    next()
  })

  opts.matchManager.setCallbacks({
    onDelta: (matchId, delta) => {
      nsp.to(`match:${matchId}`).emit('match.delta', delta)
    },
    onEnded: (matchId, termination, clocks, ratingDeltas) => {
      nsp.to(`match:${matchId}`).emit('match.ended', {
        termination,
        clocks,
        ...(ratingDeltas ? { ratingDeltas } : {}),
      })
    },
    onPresence: (matchId, color, connected, graceExpiresAtEpochMs) => {
      nsp.to(`match:${matchId}`).emit('presence.status', { color, connected, graceExpiresAtEpochMs })
    },
    onDrawOffer: (matchId, by) => {
      if (by) nsp.to(`match:${matchId}`).emit('offer.draw_received', { by })
      else nsp.to(`match:${matchId}`).emit('offer.draw_declined', {})
    },
    onRematchOffer: (matchId, by) => {
      nsp.to(`match:${matchId}`).emit('match.rematch_offered', { by })
    },
    onRematchDeclined: matchId => {
      nsp.to(`match:${matchId}`).emit('match.rematch_declined', {})
    },
    onSettled: () => {
      // Persistence & ratings already settled atomically inside MatchActor
    },
  })

  async function broadcastSpectatorCount(matchId: string) {
    const actor = opts.matchManager.getActor(matchId)
    if (!actor) return
    const sockets = await nsp.in(`match:${matchId}`).fetchSockets()
    let specCount = 0
    for (const s of sockets) {
      const sd = s.data as SocketSessionData
      if (!actor.colorForUserPublicId(sd.publicId)) specCount++
    }
    actor.setSpectatorCount(specCount)
    nsp.to(`match:${matchId}`).emit('spectator.count', { count: specCount })
  }

  nsp.on('connection', (socket: Socket) => {
    const session = socket.data as SocketSessionData
    void socket.join(`user:${session.publicId}`)

    const probeRtt = () => {
      if (!socket.connected) return
      const sentAt = Date.now()
      socket.timeout(4000).emit('clock.probe', (err: unknown) => {
        if (!err) {
          session.rttMs = Math.max(0, Math.min(2000, Date.now() - sentAt))
        }
      })
    }
    probeRtt()
    const probeTimer = setInterval(probeRtt, 15_000)
    probeTimer.unref()

    socket.on('clock.ping', (raw: unknown) => {
      const parsed = ClockPingSchema.safeParse(raw)
      if (!parsed.success) return
      socket.emit('clock.pong', {
        clientTimeMs: parsed.data.clientTimeMs,
        serverEpochMs: Date.now(),
      })
    })

    socket.on('queue.join', async (raw: unknown) => {
      const parsed = QueueJoinSchema.safeParse(raw)
      if (!parsed.success) return

      const freshUser = await opts.repo.getUserById(session.userId)
      const acctType = freshUser?.accountType ?? session.accountType
      if (parsed.data.rated && acctType === 'guest') {
        socket.emit('queue.error', {
          code: ErrorCode.FORBIDDEN,
          message: 'Registered account required for rated matchmaking.',
        })
        return
      }

      const pool = parsed.data.preset.startsWith('bullet')
        ? 'bullet'
        : parsed.data.preset.startsWith('blitz')
          ? 'blitz'
          : parsed.data.preset.startsWith('rapid')
            ? 'rapid'
            : 'classical'
      const rating = await opts.repo.getOrCreateRating(session.userId, pool)
      await opts.coord.enqueue({
        userId: session.userId,
        publicId: session.publicId,
        username: freshUser?.username ?? session.username,
        displayName: freshUser?.displayName ?? session.displayName,
        accountType: acctType,
        platform: session.platform,
        clientVersion: session.clientVersion,
        elo: rating.elo,
        provisional: rating.provisional,
        colorBalance: freshUser?.colorBalance ?? 0,
        preset: parsed.data.preset,
        rated: parsed.data.rated,
        enqueuedAtMs: Date.now(),
        socketId: socket.id,
      })
    })

    socket.on('queue.leave', async () => {
      await opts.coord.removeFromQueue(session.userId)
    })

    socket.on('match.join', async (raw: unknown) => {
      const parsed = MatchJoinSchema.safeParse(raw)
      if (!parsed.success) return
      const actor = opts.matchManager.getActor(parsed.data.matchId)
      if (!actor) return

      const seatColor = actor.colorForUserPublicId(session.publicId)
      if (!seatColor && !actor.allowSpectators) return

      await socket.join(`match:${actor.matchId}`)
      session.joinedMatches.add(actor.matchId)

      if (seatColor) {
        await actor.setPlayerConnected(session.publicId, true)
      } else {
        await broadcastSpectatorCount(actor.matchId)
      }

      if (parsed.data.lastKnownSeq !== undefined) {
        const { deltas, resetRequired } = actor.getDeltasSince(parsed.data.lastKnownSeq)
        if (!resetRequired && deltas.length > 0) {
          for (const d of deltas) socket.emit('match.delta', d)
          socket.emit('clock.sync', { matchId: actor.matchId, clocks: actor.snapshot().clocks })
          return
        }
        if (!resetRequired && deltas.length === 0) {
          socket.emit('clock.sync', { matchId: actor.matchId, clocks: actor.snapshot().clocks })
          return
        }
      }
      socket.emit('match.snapshot', actor.snapshot())
    })

    socket.on('spectate.join', async (raw: unknown) => {
      const parsed = MatchIdOnlySchema.safeParse(raw)
      if (!parsed.success) return
      const actor = opts.matchManager.getActor(parsed.data.matchId)
      if (!actor || !actor.allowSpectators) return
      await socket.join(`match:${actor.matchId}`)
      session.joinedMatches.add(actor.matchId)
      await broadcastSpectatorCount(actor.matchId)
      socket.emit('match.snapshot', actor.snapshot())
    })

    socket.on('spectate.leave', async (raw: unknown) => {
      const parsed = MatchIdOnlySchema.safeParse(raw)
      if (!parsed.success) return
      await socket.leave(`match:${parsed.data.matchId}`)
      session.joinedMatches.delete(parsed.data.matchId)
      await broadcastSpectatorCount(parsed.data.matchId)
    })

    socket.on('match.sync_request', (raw: unknown) => {
      const parsed = SyncRequestSchema.safeParse(raw)
      if (!parsed.success) return
      const actor = opts.matchManager.getActor(parsed.data.matchId)
      if (!actor) return
      const { deltas, resetRequired } = actor.getDeltasSince(parsed.data.lastKnownSeq)
      if (!resetRequired) {
        for (const d of deltas) socket.emit('match.delta', d)
        socket.emit('clock.sync', { matchId: actor.matchId, clocks: actor.snapshot().clocks })
      } else {
        socket.emit('match.snapshot', actor.snapshot())
      }
    })

    socket.on('match.submit_action', async (raw: unknown) => {
      const parsed = SubmitActionSchema.safeParse(raw)
      if (!parsed.success) return
      const { matchId, expectedPly, idempotencyKey, action } = parsed.data
      const actor = opts.matchManager.getActor(matchId)
      if (!actor) {
        socket.emit('match.action_ack', {
          matchId,
          idempotencyKey,
          accepted: false,
          error: ErrorCode.MATCH_ENDED,
        })
        return
      }
      const outcome = await actor.submitAction({
        userPublicId: session.publicId,
        expectedPly,
        idempotencyKey,
        rawAction: action,
        rttMs: session.rttMs,
      })
      socket.emit('match.action_ack', {
        matchId,
        idempotencyKey,
        accepted: outcome.accepted,
        ...(outcome.error ? { error: outcome.error } : {}),
      })
      if (!outcome.accepted && (outcome.error === ErrorCode.STALE_PLY || outcome.error === ErrorCode.OUT_OF_ORDER_PLY)) {
        socket.emit('match.snapshot', actor.snapshot())
      }
    })

    socket.on('offer.draw', async (raw: unknown) => {
      const parsed = MatchIdOnlySchema.safeParse(raw)
      if (!parsed.success) return
      await opts.matchManager.getActor(parsed.data.matchId)?.offerDraw(session.publicId)
    })

    socket.on('offer.draw_response', async (raw: unknown) => {
      const parsed = OfferResponseSchema.safeParse(raw)
      if (!parsed.success) return
      await opts.matchManager.getActor(parsed.data.matchId)?.respondDraw(session.publicId, parsed.data.accept)
    })

    socket.on('draw.claim', async (raw: unknown) => {
      const parsed = DrawClaimSchema.safeParse(raw)
      if (!parsed.success) return
      await opts.matchManager.getActor(parsed.data.matchId)?.claimDrawReason(session.publicId, parsed.data.reason)
    })

    socket.on('match.resign', async (raw: unknown) => {
      const parsed = MatchIdOnlySchema.safeParse(raw)
      if (!parsed.success) return
      await opts.matchManager.getActor(parsed.data.matchId)?.resign(session.publicId)
    })

    socket.on('match.abort', async (raw: unknown) => {
      const parsed = MatchIdOnlySchema.safeParse(raw)
      if (!parsed.success) return
      await opts.matchManager.getActor(parsed.data.matchId)?.abortMatch(session.publicId)
    })

    socket.on('match.chat', async (raw: unknown) => {
      const parsed = MatchChatSchema.safeParse(raw)
      if (!parsed.success) return
      const actor = opts.matchManager.getActor(parsed.data.matchId)
      if (!actor) return
      const color = actor.colorForUserPublicId(session.publicId)
      if (!color && !actor.allowSpectators) return
      const user = await opts.repo.getUserById(session.userId)
      nsp.to(`match:${actor.matchId}`).emit('match.chat', {
        matchId: actor.matchId,
        userId: session.publicId,
        displayName: user?.displayName ?? session.displayName,
        color: color ?? 'spectator',
        text: parsed.data.text,
        sentAtEpochMs: Date.now(),
      })
    })

    socket.on('offer.rematch', async (raw: unknown) => {
      const parsed = MatchIdOnlySchema.safeParse(raw)
      if (!parsed.success) return
      await opts.matchManager.getActor(parsed.data.matchId)?.offerRematch(session.publicId)
    })

    socket.on('offer.rematch_response', async (raw: unknown) => {
      const parsed = OfferResponseSchema.safeParse(raw)
      if (!parsed.success) return
      const actor = opts.matchManager.getActor(parsed.data.matchId)
      if (!actor) return
      const res = await actor.respondRematch(session.publicId, parsed.data.accept)
      if (!res.ok || !res.shouldCreate) return

      const newActor = await opts.matchManager.createMatch({
        sourceKind: 'rematch',
        customRoomId: null,
        roomCode: null,
        whiteUserId: actor.blackDbUserId,
        blackUserId: actor.whiteDbUserId,
        whitePlatform: actor.players.black.platform,
        blackPlatform: actor.players.white.platform,
        rated: actor.rated,
        allowSpectators: actor.allowSpectators,
        timeControl: actor.timeControl,
      })
      nsp.to(`match:${actor.matchId}`).emit('match.rematch_created', { matchId: newActor.matchId })
    })

    socket.on('disconnect', async () => {
      clearInterval(probeTimer)
      await opts.coord.removeFromQueue(session.userId)
      for (const matchId of session.joinedMatches) {
        const actor = opts.matchManager.getActor(matchId)
        if (!actor) continue
        if (actor.colorForUserPublicId(session.publicId)) {
          const sockets = await nsp.in(`match:${matchId}`).fetchSockets()
          const stillHere = sockets.some(s => (s.data as SocketSessionData).publicId === session.publicId && s.id !== socket.id)
          if (!stillHere) {
            await actor.setPlayerConnected(session.publicId, false)
          }
        } else {
          await broadcastSpectatorCount(matchId)
        }
      }
    })
  })

  return nsp
}
