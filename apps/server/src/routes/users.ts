import {
  ErrorCode,
  FileReportSchema,
  RatingPoolSchema,
  RegisterPushTokenSchema,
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
      username: user.username,
      displayName: user.displayName,
      accountType: user.accountType,
      elo: rapid.elo,
      provisional: rapid.provisional,
    }
  })

  app.delete('/api/v1/me', { preHandler: requireAuth }, async request => {
    await opts.repo.softDeleteUser(request.authDbUserId!)
    return { ok: true }
  })

  app.get('/api/v1/me/active-match', { preHandler: requireAuth }, async request => {
    const active = await opts.coord.getActiveMatch(request.authClaims!.publicId)
    return active ?? { activeMatchId: null }
  })

  app.get('/api/v1/me/matches', { preHandler: requireAuth }, async request => {
    const list = await opts.repo.listUserMatches(request.authDbUserId!, 30)
    return {
      matches: list.map(m => ({
        matchId: m.publicId,
        status: m.status,
        result: m.result,
        terminationReason: m.terminationReason,
        rated: m.isRated,
        totalPlies: m.totalPlies,
        startedAt: m.startedAt.toISOString(),
        endedAt: m.endedAt ? m.endedAt.toISOString() : null,
      })),
    }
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
    const rapid = await opts.repo.getOrCreateRating(user.id, 'rapid')
    const blitz = await opts.repo.getOrCreateRating(user.id, 'blitz')
    return {
      userId: user.publicId,
      username: user.username,
      displayName: user.displayName,
      accountType: user.accountType,
      createdAt: user.createdAt.toISOString(),
      ratings: {
        rapid: { elo: rapid.elo, rd: rapid.rd, gamesPlayed: rapid.gamesPlayed, wins: rapid.wins, provisional: rapid.provisional },
        blitz: { elo: blitz.elo, rd: blitz.rd, gamesPlayed: blitz.gamesPlayed, wins: blitz.wins, provisional: blitz.provisional },
      },
    }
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
    return { ok: true }
  })
}
