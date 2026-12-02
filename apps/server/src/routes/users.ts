import {
  ErrorCode,
  FileReportSchema,
  RatingPoolSchema,
  RegisterPushTokenSchema,
  UpdateProfileRequestSchema,
  type RatingPool,
} from '@chess12/protocol'
import type { FastifyInstance } from 'fastify'
import type { Coordinator } from '../coord/coordinator.js'
import { toSessionPlatform, type Repository } from '../db/repository.js'
import { createAuthGuard } from '../middleware/authGuard.js'

export function registerUserRoutes(
  app: FastifyInstance,
  opts: { repo: Repository; coord: Coordinator },
) {
  const requireAuth = createAuthGuard(opts.repo)

  app.get('/api/v1/me', { preHandler: requireAuth }, async request => {
    const user = (await opts.repo.getUserById(request.authDbUserId!))!
    const rapid = await opts.repo.getOrCreateRating(user.id, 'rapid')
    return {
      userId: user.publicId,
      publicId: user.publicId,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl ?? null,
      countryCode: user.countryCode ?? null,
      preferredLocale: user.preferredLocale,
      accountType: user.accountType,
      elo: rapid.elo,
      provisional: rapid.provisional,
    }
  })

  app.patch('/api/v1/me', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = UpdateProfileRequestSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: parsed.error.message })
    }
    const updated = await opts.repo.updateUserProfile(request.authDbUserId!, parsed.data)
    if (!updated) {
      return reply.status(404).send({ code: ErrorCode.UNAUTHORIZED, message: 'User not found' })
    }
    const rapid = await opts.repo.getOrCreateRating(updated.id, 'rapid')
    return {
      user: {
        userId: updated.publicId,
        publicId: updated.publicId,
        username: updated.username,
        displayName: updated.displayName,
        avatarUrl: updated.avatarUrl ?? null,
        countryCode: updated.countryCode ?? null,
        preferredLocale: updated.preferredLocale,
        accountType: updated.accountType,
        elo: rapid.elo,
      },
    }
  })

  app.delete('/api/v1/me', { preHandler: requireAuth }, async request => {
    await opts.repo.softDeleteUser(request.authDbUserId!)
    await opts.repo.logAuditEvent({
      actorUserId: request.authDbUserId!,
      targetUserId: request.authDbUserId!,
      eventCategory: 'auth_security',
      eventAction: 'account_soft_deleted',
      payload: {},
    })
    return { ok: true }
  })

  app.get('/api/v1/me/active-match', { preHandler: requireAuth }, async request => {
    const active = await opts.coord.getActiveMatch(request.authClaims!.publicId)
    return active ?? { activeMatchId: null }
  })

  app.get<{ Querystring: { limit?: string; offset?: string } }>('/api/v1/me/matches', { preHandler: requireAuth }, async request => {
    const limit = Math.min(50, Math.max(1, Number(request.query.limit ?? 20) || 20))
    const offset = Math.max(0, Number(request.query.offset ?? 0) || 0)
    return opts.repo.listUserMatchesEnriched(request.authDbUserId!, limit, offset)
  })

  app.post('/api/v1/me/push-tokens', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = RegisterPushTokenSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: parsed.error.message })
    }
    await opts.repo.upsertPushToken({
      userId: request.authDbUserId!,
      provider: parsed.data.provider,
      platform: toSessionPlatform(parsed.data.platform),
      deviceId: parsed.data.deviceId,
      tokenOrEndpoint: parsed.data.tokenOrEndpoint,
      webpushP256dh: parsed.data.webpushP256dh,
      webpushAuth: parsed.data.webpushAuth,
    })
    return { ok: true }
  })

  app.get<{ Querystring: { pool?: string } }>('/api/v1/leaderboard', async request => {
    const parsedPool = RatingPoolSchema.safeParse(request.query.pool ?? 'rapid')
    const pool: RatingPool = parsedPool.success ? parsedPool.data : 'rapid'
    const entries = await opts.repo.listLeaderboard(pool, 50)
    return { pool, entries }
  })

  app.get<{ Params: { id: string } }>('/api/v1/users/:id', async (request, reply) => {
    const user = await opts.repo.getUserByPublicId(request.params.id)
    if (!user) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'User not found' })
    }
    const ratings = await opts.repo.getUserRatingsAllPools(user.id)
    return {
      userId: user.publicId,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl ?? null,
      countryCode: user.countryCode ?? null,
      accountType: user.accountType,
      createdAt: user.createdAt.toISOString(),
      ratings: {
        bullet: ratings.bullet,
        blitz: ratings.blitz,
        rapid: ratings.rapid,
        classical: ratings.classical,
      },
    }
  })

  app.get<{ Params: { id: string }; Querystring: { pool?: string } }>('/api/v1/users/:id/rating-history', async (request, reply) => {
    const user = await opts.repo.getUserByPublicId(request.params.id)
    if (!user) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'User not found' })
    }
    const parsedPool = RatingPoolSchema.safeParse(request.query.pool ?? 'rapid')
    const pool: RatingPool = parsedPool.success ? parsedPool.data : 'rapid'
    const history = await opts.repo.getRatingHistory(user.id, pool, 40)
    return { pool, history }
  })

  app.post('/api/v1/reports', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = FileReportSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: parsed.error.message })
    }
    const reported = await opts.repo.getUserByPublicId(parsed.data.reportedUserId)
    if (!reported) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'Reported user not found' })
    }
    const match = await opts.repo.getMatchByPublicId(parsed.data.matchId)
    await opts.repo.createReport({
      reporterUserId: request.authDbUserId!,
      reportedUserId: reported.id,
      matchId: match?.id ?? null,
      category: parsed.data.category,
      description: parsed.data.description,
    })
    await opts.repo.logAuditEvent({
      actorUserId: request.authDbUserId!,
      targetUserId: reported.id,
      matchId: match?.id ?? null,
      eventCategory: 'report',
      eventAction: `player_report_${parsed.data.category}`,
      payload: { descriptionLength: parsed.data.description?.length ?? 0 },
    })
    return { ok: true }
  })
}
