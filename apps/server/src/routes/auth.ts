import {
  ErrorCode,
  GuestAuthRequestSchema,
  LoginRequestSchema,
  RefreshRequestSchema,
  RegisterRequestSchema,
  UpgradeAccountRequestSchema,
  type PlatformKind,
} from '@chess12/protocol'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { hashPassword, verifyPassword } from '../auth/password.js'
import {
  REFRESH_TOKEN_TTL_DAYS,
  generateRefreshToken,
  generateUuid,
  hashToken,
  signAccessToken,
} from '../auth/tokens.js'
import type { Coordinator } from '../coord/coordinator.js'
import { toSessionPlatform, type Repository, type UserRecord } from '../db/repository.js'
import { createAuthGuard } from '../middleware/authGuard.js'

const REFRESH_COOKIE_NAME = 'chess12_refresh'

function setRefreshCookie(reply: FastifyReply, token: string, expiresAt: Date) {
  reply.setCookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/api/v1/auth',
    expires: expiresAt,
    secure: process.env.NODE_ENV === 'production',
  })
}

async function issueAuthBundle(opts: {
  repo: Repository
  user: UserRecord
  identityId: number
  platform: PlatformKind
  deviceId: string
  tokenFamilyId?: string
  reply: FastifyReply
}) {
  const { token: refreshToken, hash: refreshHash } = generateRefreshToken()
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 86_400_000)
  await opts.repo.createSession({
    userId: opts.user.id,
    identityId: opts.identityId,
    tokenFamilyId: opts.tokenFamilyId ?? generateUuid(),
    refreshTokenHash: refreshHash,
    platform: toSessionPlatform(opts.platform),
    deviceId: opts.deviceId,
    expiresAt,
  })

  const accessToken = await signAccessToken({
    sub: opts.user.publicId,
    publicId: opts.user.publicId,
    username: opts.user.username,
    displayName: opts.user.displayName,
    accountType: opts.user.accountType,
    role: opts.user.role,
    tv: opts.user.tokenVersion,
  })
  const rapid = await opts.repo.getOrCreateRating(opts.user.id, 'rapid')

  if (opts.platform === 'web') {
    setRefreshCookie(opts.reply, refreshToken, expiresAt)
  }

  return {
    accessToken,
    ...(opts.platform === 'web' ? {} : { refreshToken }),
    user: {
      userId: opts.user.publicId,
      publicId: opts.user.publicId,
      username: opts.user.username,
      displayName: opts.user.displayName,
      accountType: opts.user.accountType,
      platform: opts.platform,
      elo: rapid.elo,
    },
  }
}

export function registerAuthRoutes(app: FastifyInstance, opts: { repo: Repository; coord: Coordinator }) {
  const requireAuth = createAuthGuard(opts.repo)

  app.post('/api/v1/auth/guest', async (request, reply) => {
    const parsed = GuestAuthRequestSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: parsed.error.message })
    }
    const { user, identity } = await opts.repo.createGuestUser(parsed.data.displayName)
    return issueAuthBundle({
      repo: opts.repo,
      user,
      identityId: identity.id,
      platform: parsed.data.platform,
      deviceId: parsed.data.deviceId,
      reply,
    })
  })

  app.post('/api/v1/auth/register', async (request, reply) => {
    const parsed = RegisterRequestSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: parsed.error.message })
    }
    try {
      const { user, identity } = await opts.repo.registerUser({
        username: parsed.data.username,
        displayName: parsed.data.displayName ?? parsed.data.username,
        email: parsed.data.email,
        passwordHash: hashPassword(parsed.data.password),
      })
      return issueAuthBundle({
        repo: opts.repo,
        user,
        identityId: identity.id,
        platform: parsed.data.platform,
        deviceId: parsed.data.deviceId,
        reply,
      })
    } catch (err) {
      if (err instanceof Error && err.message === 'ACCOUNT_ALREADY_EXISTS') {
        return reply.status(409).send({ code: ErrorCode.ACCOUNT_ALREADY_EXISTS, message: 'Username or email already exists' })
      }
      throw err
    }
  })

  app.post('/api/v1/auth/login', async (request, reply) => {
    const parsed = LoginRequestSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: parsed.error.message })
    }
    const found = await opts.repo.findIdentityByEmailOrUsername(parsed.data.emailOrUsername)
    if (!found || !found.identity.passwordHash || !verifyPassword(parsed.data.password, found.identity.passwordHash)) {
      return reply.status(401).send({ code: ErrorCode.UNAUTHORIZED, message: 'Invalid credentials' })
    }
    return issueAuthBundle({
      repo: opts.repo,
      user: found.user,
      identityId: found.identity.id,
      platform: parsed.data.platform,
      deviceId: parsed.data.deviceId,
      reply,
    })
  })

  app.post('/api/v1/auth/upgrade', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = UpgradeAccountRequestSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: parsed.error.message })
    }
    if (parsed.data.method !== 'email' || !parsed.data.username || !parsed.data.email || !parsed.data.password) {
      return reply.status(400).send({ code: ErrorCode.INVALID_ACTION, message: 'Username, email, and password required' })
    }
    const dbUser = await opts.repo.getUserById(request.authDbUserId!)
    if (!dbUser || dbUser.accountType === 'registered') {
      return reply.status(409).send({ code: ErrorCode.ACCOUNT_ALREADY_EXISTS, message: 'Account already registered' })
    }
    try {
      const upgraded = await opts.repo.upgradeGuestUser({
        userId: dbUser.id,
        username: parsed.data.username,
        email: parsed.data.email,
        passwordHash: hashPassword(parsed.data.password),
      })
      const platform = parsed.data.platform ?? 'web'
      const accessToken = await signAccessToken({
        sub: upgraded.publicId,
        publicId: upgraded.publicId,
        username: upgraded.username,
        displayName: upgraded.displayName,
        accountType: upgraded.accountType,
        role: upgraded.role,
        tv: upgraded.tokenVersion,
      })
      const rapid = await opts.repo.getOrCreateRating(upgraded.id, 'rapid')
      await opts.repo.logAuditEvent({
        actorUserId: upgraded.id,
        targetUserId: upgraded.id,
        eventCategory: 'auth_security',
        eventAction: 'guest_upgraded',
        payload: { platform },
      })
      return {
        accessToken,
        user: {
          userId: upgraded.publicId,
          publicId: upgraded.publicId,
          username: upgraded.username,
          displayName: upgraded.displayName,
          accountType: upgraded.accountType,
          platform,
          elo: rapid.elo,
        },
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'ACCOUNT_ALREADY_EXISTS') {
        return reply.status(409).send({ code: ErrorCode.ACCOUNT_ALREADY_EXISTS, message: 'Username or email already exists' })
      }
      throw err
    }
  })

  app.post('/api/v1/auth/refresh', async (request, reply) => {
    const parsed = RefreshRequestSchema.safeParse(request.body ?? {})
    const rawToken =
      (parsed.success ? parsed.data.refreshToken : undefined) ??
      (typeof request.cookies?.[REFRESH_COOKIE_NAME] === 'string' ? request.cookies[REFRESH_COOKIE_NAME] : undefined)
    if (!rawToken) {
      return reply.status(401).send({ code: ErrorCode.UNAUTHORIZED, message: 'Missing refresh token' })
    }

    const oldHash = hashToken(rawToken)
    const { token: nextToken, hash: nextHash } = generateRefreshToken()
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 86_400_000)

    const result = await opts.repo.rotateRefreshSession({ oldTokenHash: oldHash, newTokenHash: nextHash, expiresAt })
    if (!result) {
      reply.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' })
      return reply.status(401).send({ code: ErrorCode.UNAUTHORIZED, message: 'Invalid refresh token' })
    }
    if ('reuseDetected' in result) {
      await opts.repo.logAuditEvent({
        targetUserId: result.userId,
        eventCategory: 'auth_security',
        eventAction: 'refresh_token_reuse_revoked',
        payload: {},
      })
      reply.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' })
      return reply.status(401).send({ code: ErrorCode.UNAUTHORIZED, message: 'Refresh token reuse detected; family revoked' })
    }

    const { user, session } = result
    const accessToken = await signAccessToken({
      sub: user.publicId,
      publicId: user.publicId,
      username: user.username,
      displayName: user.displayName,
      accountType: user.accountType,
      role: user.role,
      tv: user.tokenVersion,
    })
    const rapid = await opts.repo.getOrCreateRating(user.id, 'rapid')
    const isWeb = session.platform === 'web'
    if (isWeb) {
      setRefreshCookie(reply, nextToken, expiresAt)
    }

    return {
      accessToken,
      ...(isWeb ? {} : { refreshToken: nextToken }),
      user: {
        userId: user.publicId,
        publicId: user.publicId,
        username: user.username,
        displayName: user.displayName,
        accountType: user.accountType,
        platform: session.platform.startsWith('desktop_') ? 'desktop' : session.platform,
        elo: rapid.elo,
      },
    }
  })

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const rawToken =
      (request.body as { refreshToken?: string } | undefined)?.refreshToken ??
      request.cookies?.[REFRESH_COOKIE_NAME]
    if (typeof rawToken === 'string' && rawToken.length > 0) {
      await opts.repo.revokeSessionByHash(hashToken(rawToken), 'user_logout')
    }
    reply.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' })
    return { ok: true }
  })

  app.post('/api/v1/ws/ticket', { preHandler: requireAuth }, async request => {
    const claims = request.authClaims!
    return opts.coord.createWsTicket({
      userId: request.authDbUserId!,
      publicId: claims.publicId,
      username: claims.username,
      displayName: claims.displayName,
      accountType: claims.accountType,
      role: claims.role,
    })
  })
}
