import { randomBytes } from 'node:crypto'
import { CROCKFORD_ALPHABET } from '@chess12/protocol'

export function generateRoomCode(length = 8): string {
  const bytes = randomBytes(length)
  let out = ''
  for (let i = 0; i < length; i++) {
    out += CROCKFORD_ALPHABET[bytes[i] % CROCKFORD_ALPHABET.length]
  }
  return out
}

export function normalizeRoomCode(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0')
  if (cleaned.length !== 8) return null
  for (const ch of cleaned) {
    if (!CROCKFORD_ALPHABET.includes(ch)) return null
  }
  return cleaned
}
