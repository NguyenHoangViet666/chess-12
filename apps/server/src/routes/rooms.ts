import {
  CreateRoomRequestSchema,
  ErrorCode,
  JoinRoomRequestSchema,
  TIME_CONTROL_PRESETS,
  classifyRatingPool,
  type TimeControl,
} from '@chess12/protocol'
import type { FastifyInstance } from 'fastify'
import { hashPassword, verifyPassword } from '../auth/password.js'
import { normalizeRoomCode } from '../auth/roomCode.js'
import type { Repository } from '../db/repository.js'
import type { MatchManager } from '../match/MatchManager.js'
import { createAuthGuard } from '../middleware/authGuard.js'

export function registerRoomRoutes(
  app: FastifyInstance,
  opts: {
    repo: Repository
    matchManager: MatchManager
    notifyHostMatched?: (hostPublicId: string, roomCode: string, matchId: string) => void
  },
) {
  const requireAuth = createAuthGuard(opts.repo)

  async function serializeRoom(roomCode: string) {
    const room = await opts.repo.getRoomByCode(roomCode)
    if (!room) return null
    const host = await opts.repo.getUserById(room.hostUserId)
    return {
      roomCode: room.roomCode,
      publicId: room.publicId,
      status: room.status,
      visibility: room.visibility,
      preset: room.timeControlBaseMs === 600_000 && room.timeControlIncMs === 5_000
        ? 'rapid_10_5'
        : `${Math.round(room.timeControlBaseMs / 60_000)}+${Math.round(room.timeControlIncMs / 1000)}`,
      rated: room.isRated,
      allowSpectators: room.allowSpectators,
      hostColorPref: room.hostColorPref,
      hostDisplayName: host?.displayName ?? 'Player',
      hostPlatform: room.hostPlatform,
      matchId: room.matchPublicId,
      joinUrl: `/join/${room.roomCode}`,
    }
  }

  app.get('/api/v1/rooms', async () => {
    const publicRooms = await opts.repo.listPublicRooms()
    return {
      rooms: publicRooms.map(r => ({
        roomCode: r.roomCode,
        publicId: r.publicId,
        status: r.status,
        visibility: r.visibility,
        preset: `${Math.round(r.timeControlBaseMs / 60_000)}+${Math.round(r.timeControlIncMs / 1000)}`,
        rated: r.isRated,
        allowSpectators: r.allowSpectators,
        hostColorPref: r.hostColorPref,
        hostDisplayName: r.hostDisplayName,
        hostPlatform: r.hostPlatform,
        matchId: r.matchPublicId,
        joinUrl: `/join/${r.roomCode}`,
      })),
    }
  })

  app.post('/api/v1/rooms', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = CreateRoomRequestSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: parsed.error.message })
    }
    const body = parsed.data
    const dbUser = await opts.repo.getUserById(request.authDbUserId!)
    if (body.rated && dbUser?.accountType === 'guest') {
      return reply.status(403).send({ code: ErrorCode.FORBIDDEN, message: 'Upgrade your guest account to host rated rooms.' })
    }
    if (body.visibility === 'password' && (!body.password || body.password.trim().length < 3)) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: 'Password (min 3 characters) required for password rooms.' })
    }

    let initialMs: number
    let incrementMs: number
    if (body.preset === 'custom') {
      initialMs = body.customInitialMs ?? 600_000
      incrementMs = body.customIncrementMs ?? 5_000
    } else {
      const spec = TIME_CONTROL_PRESETS[body.preset]
      initialMs = spec.initialMs
      incrementMs = spec.incrementMs
    }
    const pool = classifyRatingPool(initialMs, incrementMs)
    const passwordHash = body.visibility === 'password' && body.password ? hashPassword(body.password) : null

    const room = await opts.repo.createRoom({
      hostUserId: request.authDbUserId!,
      hostPlatform: body.platform ?? 'web',
      visibility: body.visibility,
      passwordHash,
      hostColorPref: body.hostColorPref,
      ratingPool: pool,
      isRated: body.rated,
      allowSpectators: body.allowSpectators,
      timeControlBaseMs: initialMs,
      timeControlIncMs: incrementMs,
    })

    return reply.status(201).send(await serializeRoom(room.roomCode))
  })

  app.get<{ Params: { code: string } }>('/api/v1/rooms/:code', async (request, reply) => {
    const normalized = normalizeRoomCode(request.params.code)
    if (!normalized) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'Invalid room code format' })
    }
    const summary = await serializeRoom(normalized)
    if (!summary) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'Room not found' })
    }
    return summary
  })

  app.delete<{ Params: { code: string } }>('/api/v1/rooms/:code', { preHandler: requireAuth }, async (request, reply) => {
    const normalized = normalizeRoomCode(request.params.code)
    if (!normalized) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'Invalid room code' })
    }
    const cancelled = await opts.repo.cancelRoom(normalized, request.authDbUserId!)
    if (!cancelled) {
      return reply.status(409).send({ code: ErrorCode.ROOM_UNAVAILABLE, message: 'Room cannot be cancelled' })
    }
    return { ok: true }
  })

  app.post<{ Params: { code: string } }>('/api/v1/rooms/:code/join', { preHandler: requireAuth }, async (request, reply) => {
    const normalized = normalizeRoomCode(request.params.code)
    if (!normalized) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'Invalid room code' })
    }
    const parsed = JoinRoomRequestSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: parsed.error.message })
    }
    const room = await opts.repo.getRoomByCode(normalized)
    if (!room) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'Room not found' })
    }
    const userId = request.authDbUserId!

    if (room.status === 'matched' && room.matchPublicId) {
      const actor = opts.matchManager.getActor(room.matchPublicId)
      if (!actor) {
        return reply.status(410).send({ code: ErrorCode.ROOM_UNAVAILABLE, message: 'Match already concluded' })
      }
      const seat = actor.colorForUserPublicId(request.authClaims!.publicId)
      if (seat) {
        return { matchId: room.matchPublicId, role: seat }
      }
      if (!parsed.data.asSpectator || !room.allowSpectators) {
        return reply.status(409).send({ code: ErrorCode.ROOM_UNAVAILABLE, message: 'Room is already full' })
      }
      return { matchId: room.matchPublicId, role: 'spectator' as const }
    }

    if (room.status !== 'waiting' || room.expiresAt.getTime() < Date.now()) {
      return reply.status(410).send({ code: ErrorCode.ROOM_UNAVAILABLE, message: 'Room is no longer available' })
    }
    if (room.hostUserId === userId) {
      return reply.status(409).send({ code: ErrorCode.ROOM_UNAVAILABLE, message: 'Host cannot join their own room as opponent' })
    }
    const joiner = await opts.repo.getUserById(userId)
    if (room.isRated && joiner?.accountType === 'guest') {
      return reply.status(403).send({ code: ErrorCode.FORBIDDEN, message: 'Upgrade your guest account to play rated matches.' })
    }
    if (await opts.repo.isBlockedEitherWay(room.hostUserId, userId)) {
      return reply.status(403).send({ code: ErrorCode.BLOCKED, message: 'Cannot join due to user block settings' })
    }
    if (room.visibility === 'friends_only' && !(await opts.repo.areFriends(room.hostUserId, userId))) {
      return reply.status(403).send({ code: ErrorCode.FORBIDDEN, message: 'This room is restricted to friends of the host' })
    }
    if (room.visibility === 'password' && room.passwordHash) {
      if (!parsed.data.password || !verifyPassword(parsed.data.password, room.passwordHash)) {
        return reply.status(403).send({ code: ErrorCode.FORBIDDEN, message: 'Incorrect room password' })
      }
    }

    const hostWhite =
      room.hostColorPref === 'white'
        ? true
        : room.hostColorPref === 'black'
          ? false
          : Math.random() < 0.5

    const guestPlatform = parsed.data.platform ?? 'web'
    const tc: TimeControl = {
      preset: 'custom',
      initialMs: room.timeControlBaseMs,
      incrementMs: room.timeControlIncMs,
      firstMoveAbortMs: 30_000,
      disconnectGraceMs: 45_000,
    }

    const actor = await opts.matchManager.createMatch({
      sourceKind: 'custom_room',
      customRoomId: room.id,
      roomCode: room.roomCode,
      whiteUserId: hostWhite ? room.hostUserId : userId,
      blackUserId: hostWhite ? userId : room.hostUserId,
      whitePlatform: hostWhite ? room.hostPlatform : guestPlatform,
      blackPlatform: hostWhite ? guestPlatform : room.hostPlatform,
      rated: room.isRated,
      allowSpectators: room.allowSpectators,
      timeControl: tc,
    })

    const claimed = await opts.repo.markRoomMatched(room.id, userId, actor.dbMatchId, actor.matchId)
    if (!claimed) {
      return reply.status(409).send({ code: ErrorCode.ROOM_UNAVAILABLE, message: 'Room was already claimed' })
    }

    const hostUser = await opts.repo.getUserById(room.hostUserId)
    if (hostUser) {
      opts.notifyHostMatched?.(hostUser.publicId, room.roomCode, actor.matchId)
    }

    return {
      matchId: actor.matchId,
      role: hostWhite ? ('black' as const) : ('white' as const),
    }
  })
}
