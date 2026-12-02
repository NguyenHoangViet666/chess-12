import { turnsRemaining } from './fire.js'
import { agreeDraw, applyAction, claimDraw, createGame } from './game.js'
import {
  COLORS, PROMOTION_TYPES, RESURRECTION_TYPES, RULESET_VERSION, inBounds,
  type Action, type ClaimableDrawReason, type Color, type DragonFireTiming, type GameState, type Square,
} from './model.js'

const FIRE_TIMINGS: readonly DragonFireTiming[] = ['none', 'before', 'after']

function compareUtf16(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function hasOnlyKeys(obj: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = Object.keys(obj)
  for (const key of keys) {
    if (!allowed.includes(key)) return false
  }
  return true
}

function parseSquareObj(raw: unknown): Square | null {
  if (!isPlainRecord(raw) || !hasOnlyKeys(raw, ['file', 'rank'])) return null
  const { file, rank } = raw
  if (typeof file !== 'number' || typeof rank !== 'number') return null
  const sq = { file, rank }
  return inBounds(sq) ? sq : null
}

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 48
}

/** Runtime structural and bounds validation for untrusted network Actions. */
export function parseAction(raw: unknown): Action | null {
  if (!isPlainRecord(raw) || typeof raw.kind !== 'string') return null

  switch (raw.kind) {
    case 'move': {
      if (!hasOnlyKeys(raw, ['kind', 'pieceId', 'destination', 'promotion'])) return null
      if (!isValidId(raw.pieceId)) return null
      const destination = parseSquareObj(raw.destination)
      if (!destination) return null
      if (raw.promotion !== undefined) {
        if (typeof raw.promotion !== 'string' || !(PROMOTION_TYPES as readonly string[]).includes(raw.promotion)) {
          return null
        }
        return { kind: 'move', pieceId: raw.pieceId, destination, promotion: raw.promotion as Action extends { promotion?: infer P } ? P : never }
      }
      return { kind: 'move', pieceId: raw.pieceId, destination }
    }

    case 'dragon': {
      if (!hasOnlyKeys(raw, ['kind', 'pieceId', 'destination', 'fireTiming'])) return null
      if (!isValidId(raw.pieceId)) return null
      const destination = parseSquareObj(raw.destination)
      if (!destination) return null
      if (typeof raw.fireTiming !== 'string' || !(FIRE_TIMINGS as readonly string[]).includes(raw.fireTiming)) {
        return null
      }
      return { kind: 'dragon', pieceId: raw.pieceId, destination, fireTiming: raw.fireTiming as DragonFireTiming }
    }

    case 'castle': {
      if (!hasOnlyKeys(raw, ['kind', 'side'])) return null
      if (raw.side !== 'kingSide' && raw.side !== 'queenSide') return null
      return { kind: 'castle', side: raw.side }
    }

    case 'resurrect': {
      if (!hasOnlyKeys(raw, ['kind', 'necromancerId', 'revivedPieceId'])) return null
      if (!isValidId(raw.necromancerId) || !isValidId(raw.revivedPieceId)) return null
      return { kind: 'resurrect', necromancerId: raw.necromancerId, revivedPieceId: raw.revivedPieceId }
    }

    default:
      return null
  }
}

export function repetitionCountsMap(repetitionHistory: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const key of repetitionHistory) {
    counts[key] = (counts[key] ?? 0) + 1
  }
  return counts
}

/**
 * Deterministic UTF-8 byte serialization of rules-significant GameState fields.
 * Uses pure UTF-16 codepoint sorting instead of localeCompare for cross-runtime parity (V8/JSC/Hermes).
 */
export function canonicalStateBytes(
  state: GameState,
  repetitionCounts: Readonly<Record<string, number>> = repetitionCountsMap(state.repetitionHistory),
): Uint8Array {
  const pieces = Object.values(state.pieces)
    .sort((a, b) => compareUtf16(a.id, b.id))
    .map(p => [
      p.id,
      p.color,
      p.baseType,
      p.type,
      p.spawnSquare.file,
      p.spawnSquare.rank,
      p.currentSquare ? [p.currentSquare.file, p.currentSquare.rank] : null,
      p.hasMoved,
      p.promoted,
    ])

  const graveyard: Record<Color, string[]> = {
    white: [...state.graveyard.white].sort(compareUtf16),
    black: [...state.graveyard.black].sort(compareUtf16),
  }

  const quotas = COLORS.map(color =>
    RESURRECTION_TYPES.map(type => state.resurrectionState[color][type]),
  )

  const activeFire = state.fireState.effects
    .map(eff => [
      eff.owner,
      eff.square.file,
      eff.square.rank,
      turnsRemaining(eff, state.fireState.currentTurnIndex),
    ] as const)
    .filter(item => item[3] > 0)
    .sort((a, b) => a[1] - b[1] || a[2] - b[2] || compareUtf16(a[0], b[0]) || a[3] - b[3])

  const repPairs = Object.keys(repetitionCounts)
    .filter(k => repetitionCounts[k] > 0)
    .sort(compareUtf16)
    .map(k => [k, repetitionCounts[k]])

  const payload = [
    RULESET_VERSION,
    state.currentPlayer,
    COLORS.map(c => [state.castlingRights[c].kingSide, state.castlingRights[c].queenSide]),
    state.enPassant ? [state.enPassant.target.file, state.enPassant.target.rank, state.enPassant.pawnId] : null,
    pieces,
    [graveyard.white, graveyard.black],
    quotas,
    activeFire,
    state.halfMoveClock,
    state.fullMoveNumber,
    state.status,
    repPairs,
  ]

  return utf8Encode(JSON.stringify(payload))
}

function utf8Encode(input: string): Uint8Array {
  const TextEncoderCtor = (globalThis as { TextEncoder?: new () => { encode(value: string): Uint8Array } }).TextEncoder
  if (typeof TextEncoderCtor === 'function') {
    return new TextEncoderCtor().encode(input)
  }
  const bytes: number[] = []
  for (let i = 0; i < input.length; i++) {
    let code = input.charCodeAt(i)
    if (code < 0x80) {
      bytes.push(code)
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code < 0xd800 || code >= 0xe000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    } else {
      i++
      code = 0x10000 + (((code & 0x3ff) << 10) | (input.charCodeAt(i) & 0x3ff))
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      )
    }
  }
  return new Uint8Array(bytes)
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits))
}

/** Pure-TypeScript FIPS 180-4 SHA-256 hex digest (zero Node/DOM crypto deps). */
export function sha256Hex(data: Uint8Array): string {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ])

  const bitLen = data.length * 8
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64
  const padded = new Uint8Array(paddedLen)
  padded.set(data)
  padded[data.length] = 0x80

  const view = new DataView(padded.buffer)
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false)
  view.setUint32(paddedLen - 4, bitLen >>> 0, false)

  const w = new Uint32Array(64)
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false)
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }

    let a = h[0]
    let b = h[1]
    let c = h[2]
    let d = h[3]
    let e = h[4]
    let f = h[5]
    let g = h[6]
    let hh = h[7]

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0

      hh = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }

    h[0] = (h[0] + a) >>> 0
    h[1] = (h[1] + b) >>> 0
    h[2] = (h[2] + c) >>> 0
    h[3] = (h[3] + d) >>> 0
    h[4] = (h[4] + e) >>> 0
    h[5] = (h[5] + f) >>> 0
    h[6] = (h[6] + g) >>> 0
    h[7] = (h[7] + hh) >>> 0
  }

  let hex = ''
  for (let i = 0; i < 8; i++) {
    hex += h[i].toString(16).padStart(8, '0')
  }
  return hex
}

export function stateHash(
  state: GameState,
  repetitionCounts?: Readonly<Record<string, number>>,
): string {
  return sha256Hex(canonicalStateBytes(state, repetitionCounts))
}

export type TurnEvent =
  | { kind: 'action'; action: Action }
  | { kind: 'claim-draw'; reason: ClaimableDrawReason }
  | { kind: 'agree-draw' }

export type ReplayResult =
  | { ok: true; state: GameState; hashes: string[]; finalHash: string }
  | { ok: false; error: string; atIndex: number }

export function replayMatch(
  events: readonly TurnEvent[],
  initialState: GameState = createGame(),
): ReplayResult {
  let state = initialState
  const hashes: string[] = [stateHash(state)]

  for (let i = 0; i < events.length; i++) {
    const ev = events[i]
    let next: GameState | null = null
    if (ev.kind === 'action') {
      const parsed = parseAction(ev.action)
      if (!parsed) return { ok: false, error: 'Invalid action payload', atIndex: i }
      next = applyAction(state, parsed)
    } else if (ev.kind === 'claim-draw') {
      next = claimDraw(state, ev.reason)
    } else if (ev.kind === 'agree-draw') {
      next = agreeDraw(state)
    }
    if (!next) {
      return { ok: false, error: `Illegal event kind=${ev.kind}`, atIndex: i }
    }
    state = next
    hashes.push(stateHash(state))
  }

  return { ok: true, state, hashes, finalHash: hashes[hashes.length - 1] }
}
