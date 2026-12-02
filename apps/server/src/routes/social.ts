import {
  BlockUserSchema,
  ErrorCode,
  FriendRequestSchema,
  RespondFriendSchema,
  SendRoomInviteSchema,
} from '@chess12/protocol'
import type { FastifyInstance } from 'fastify'
import { normalizeRoomCode } from '../auth/roomCode.js'
import type { Repository } from '../db/repository.js'
import { createAuthGuard } from '../middleware/authGuard.js'

export function registerSocialRoutes(
  app: FastifyInstance,
  opts: {
    repo: Repository
    emitSocialEvent?: (userPublicId: string, kind: string, data: unknown) => void
  },
) {
  const requireAuth = createAuthGuard(opts.repo)

  app.get('/api/v1/friends', { preHandler: requireAuth }, async request => {
    return opts.repo.listFriendsOverview(request.authDbUserId!)
  })

  app.post('/api/v1/friends/request', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = FriendRequestSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: parsed.error.message })
    }
    const target = await opts.repo.getUserByUsername(parsed.data.targetUsername)
    if (!target) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'User not found' })
    }
    const res = await opts.repo.sendFriendRequest(request.authDbUserId!, target.id)
    if (!res.ok) {
      return reply.status(409).send({ code: ErrorCode.FORBIDDEN, message: `Cannot send friend request (${res.status})` })
    }
    opts.emitSocialEvent?.(target.publicId, 'friend_request', {
      fromUserId: request.authClaims!.publicId,
      fromUsername: request.authClaims!.username,
    })
    return { ok: true, status: res.status }
  })

  app.post<{ Params: { id: string } }>('/api/v1/friends/:id/respond', { preHandler: requireAuth }, async (request, reply) => {
    const friendshipId = Number(request.params.id)
    const parsed = RespondFriendSchema.safeParse(request.body ?? {})
    if (!Number.isInteger(friendshipId) || !parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: 'Invalid request' })
    }
    const ok = await opts.repo.respondFriendRequest(friendshipId, request.authDbUserId!, parsed.data.accept)
    if (!ok) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'Friend request not found' })
    }
    return { ok: true }
  })

  app.delete<{ Params: { userId: string } }>('/api/v1/friends/:userId', { preHandler: requireAuth }, async (request, reply) => {
    const other = await opts.repo.getUserByPublicId(request.params.userId)
    if (!other) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'User not found' })
    }
    await opts.repo.removeFriend(request.authDbUserId!, other.id)
    return { ok: true }
  })

  app.get('/api/v1/blocks', { preHandler: requireAuth }, async request => {
    return { blocked: await opts.repo.listBlocked(request.authDbUserId!) }
  })

  app.post('/api/v1/blocks', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = BlockUserSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: parsed.error.message })
    }
    const target = await opts.repo.getUserByPublicId(parsed.data.targetUserId)
    if (!target || target.id === request.authDbUserId!) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: 'Invalid target user' })
    }
    await opts.repo.blockUser(request.authDbUserId!, target.id, parsed.data.reason)
    return { ok: true }
  })

  app.delete<{ Params: { userId: string } }>('/api/v1/blocks/:userId', { preHandler: requireAuth }, async (request, reply) => {
    const target = await opts.repo.getUserByPublicId(request.params.userId)
    if (!target) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'User not found' })
    }
    await opts.repo.unblockUser(request.authDbUserId!, target.id)
    return { ok: true }
  })

  app.get('/api/v1/invitations', { preHandler: requireAuth }, async request => {
    return { invitations: await opts.repo.listInvitations(request.authDbUserId!) }
  })

  app.post<{ Params: { code: string } }>('/api/v1/rooms/:code/invite', { preHandler: requireAuth }, async (request, reply) => {
    const normalized = normalizeRoomCode(request.params.code)
    const parsed = SendRoomInviteSchema.safeParse(request.body ?? {})
    if (!normalized || !parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: 'Invalid room code or invitee' })
    }
    const room = await opts.repo.getRoomByCode(normalized)
    if (!room || room.status !== 'waiting') {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'Waiting room not found' })
    }
    const invitee = await opts.repo.getUserByPublicId(parsed.data.inviteeUserId)
    if (!invitee || invitee.id === request.authDbUserId!) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'Invitee not found' })
    }
    if (await opts.repo.isBlockedEitherWay(request.authDbUserId!, invitee.id)) {
      return reply.status(403).send({ code: ErrorCode.BLOCKED, message: 'Blocked user cannot be invited' })
    }
    const inviteId = await opts.repo.createRoomInvitation(room.id, request.authDbUserId!, invitee.id)
    opts.emitSocialEvent?.(invitee.publicId, 'room_invitation', {
      inviteId,
      roomCode: room.roomCode,
      fromDisplayName: request.authClaims!.displayName,
    })
    return { ok: true, inviteId }
  })

  app.post<{ Params: { id: string } }>('/api/v1/invitations/:id/respond', { preHandler: requireAuth }, async (request, reply) => {
    const inviteId = Number(request.params.id)
    const parsed = RespondFriendSchema.safeParse(request.body ?? {})
    if (!Number.isInteger(inviteId) || !parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: 'Invalid invitation response' })
    }
    const outcome = await opts.repo.respondRoomInvitation(inviteId, request.authDbUserId!, parsed.data.accept)
    if (!outcome) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'Invitation not found' })
    }
    return { ok: true, roomCode: outcome.roomCode }
  })
}
