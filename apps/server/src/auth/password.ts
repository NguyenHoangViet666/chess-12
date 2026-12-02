import { randomBytes, timingSafeEqual } from 'node:crypto'
import { argon2id } from '@noble/hashes/argon2'

const SALT_BYTES = 16
const KEY_BYTES = 32
const PARAMS = { t: 2, m: 19_456, p: 1, dkLen: KEY_BYTES }

export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_BYTES)
  const derived = argon2id(Buffer.from(password, 'utf8'), salt, PARAMS)
  return `argon2id$v=19$m=${PARAMS.m},t=${PARAMS.t},p=${PARAMS.p}$${salt.toString('base64url')}$${Buffer.from(derived).toString('base64url')}`
}

export function verifyPassword(password: string, encoded: string): boolean {
  const parts = encoded.split('$')
  if (parts.length !== 5 || parts[0] !== 'argon2id') return false
  const meta = parts[2]
  const mMatch = /m=(\d+)/.exec(meta)
  const tMatch = /t=(\d+)/.exec(meta)
  const pMatch = /p=(\d+)/.exec(meta)
  if (!mMatch || !tMatch || !pMatch) return false
  const m = Number(mMatch[1])
  const t = Number(tMatch[1])
  const p = Number(pMatch[1])
  const salt = Buffer.from(parts[3], 'base64url')
  const expected = Buffer.from(parts[4], 'base64url')
  const actual = Buffer.from(
    argon2id(Buffer.from(password, 'utf8'), salt, { t, m, p, dkLen: expected.length }),
  )
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
