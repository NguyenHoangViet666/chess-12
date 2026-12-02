import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60
export const REFRESH_TOKEN_TTL_DAYS = 30

export interface AccessTokenClaims {
  sub: string
  publicId: string
  username: string
  displayName: string
  accountType: 'guest' | 'registered'
  role: 'player' | 'moderator' | 'admin'
  tv: number
}

const DEFAULT_SECRET = 'dev-insecure-chess12-jwt-secret-change-in-prod-min-32-bytes'

function secretKey(secret?: string): Uint8Array {
  return Buffer.from(secret ?? process.env.JWT_SECRET ?? DEFAULT_SECRET, 'utf8')
}

export async function signAccessToken(claims: AccessTokenClaims, secret?: string): Promise<string> {
  return new SignJWT({
    publicId: claims.publicId,
    username: claims.username,
    displayName: claims.displayName,
    accountType: claims.accountType,
    role: claims.role,
    tv: claims.tv,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(secretKey(secret))
}

export async function verifyAccessToken(token: string, secret?: string): Promise<AccessTokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(secret), { algorithms: ['HS256'] })
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.publicId !== 'string' ||
      typeof payload.username !== 'string' ||
      typeof payload.displayName !== 'string' ||
      (payload.accountType !== 'guest' && payload.accountType !== 'registered') ||
      typeof payload.tv !== 'number'
    ) {
      return null
    }
    return {
      sub: payload.sub,
      publicId: payload.publicId,
      username: payload.username,
      displayName: payload.displayName,
      accountType: payload.accountType,
      role: (payload.role as AccessTokenClaims['role']) ?? 'player',
      tv: payload.tv,
    }
  } catch {
    return null
  }
}

export function generateRefreshToken(): { token: string; hash: Buffer } {
  const token = randomBytes(32).toString('base64url')
  return { token, hash: hashToken(token) }
}

export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest()
}

export function generateUuid(): string {
  return randomUUID()
}
