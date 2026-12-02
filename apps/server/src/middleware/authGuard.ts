import { ErrorCode } from '@chess12/protocol'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { verifyAccessToken, type AccessTokenClaims } from '../auth/tokens.js'
import type { Repository } from '../db/repository.js'

declare module 'fastify' {
  interface FastifyRequest {
    authClaims?: AccessTokenClaims
    authDbUserId?: number
  }
}

export function createAuthGuard(repo: Repository) {
  return async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
    const header = request.headers.authorization
    if (!header || !header.startsWith('Bearer ')) {
      return reply.status(401).send({ code: ErrorCode.UNAUTHORIZED, message: 'Missing bearer token' })
    }
    const token = header.slice('Bearer '.length).trim()
    const claims = await verifyAccessToken(token)
    if (!claims) {
      return reply.status(401).send({ code: ErrorCode.UNAUTHORIZED, message: 'Invalid or expired token' })
    }
    const user = await repo.getUserByPublicId(claims.publicId)
    if (!user || user.tokenVersion !== claims.tv || user.status === 'banned' || user.status === 'suspended') {
      return reply.status(401).send({ code: ErrorCode.UNAUTHORIZED, message: 'Session revoked or user unavailable' })
    }
    request.authClaims = claims
    request.authDbUserId = user.id
  }
}
