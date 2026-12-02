import { RULESET_VERSION as ENGINE_RULESET_VERSION } from '@chess12/engine/model'

export const PROTOCOL_VERSION = 1 as const
export const RULESET_VERSION = ENGINE_RULESET_VERSION
export const MAX_LAG_GRACE_MS = 200
export const DELTA_RING_SIZE = 50
export const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export type RatingPool = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'correspondence'
export type TimeControlPreset =
  | 'bullet_2_1'
  | 'bullet_3_0'
  | 'blitz_3_2'
  | 'blitz_5_3'
  | 'rapid_10_5'
  | 'rapid_15_10'
  | 'classical_30_15'
  | 'classical_30_20'
  | 'custom'

export interface TimeControlSpec {
  preset: TimeControlPreset
  label: string
  pool: RatingPool
  initialMs: number
  incrementMs: number
  firstMoveAbortMs: number
  disconnectGraceMs: number
}

export const TIME_CONTROL_PRESETS: Record<Exclude<TimeControlPreset, 'custom'>, TimeControlSpec> = {
  bullet_2_1: {
    preset: 'bullet_2_1',
    label: '2 + 1 Bullet',
    pool: 'bullet',
    initialMs: 120_000,
    incrementMs: 1_000,
    firstMoveAbortMs: 15_000,
    disconnectGraceMs: 20_000,
  },
  bullet_3_0: {
    preset: 'bullet_3_0',
    label: '3 + 0 Bullet',
    pool: 'bullet',
    initialMs: 180_000,
    incrementMs: 0,
    firstMoveAbortMs: 15_000,
    disconnectGraceMs: 20_000,
  },
  blitz_3_2: {
    preset: 'blitz_3_2',
    label: '3 + 2 Blitz',
    pool: 'blitz',
    initialMs: 180_000,
    incrementMs: 2_000,
    firstMoveAbortMs: 20_000,
    disconnectGraceMs: 45_000,
  },
  blitz_5_3: {
    preset: 'blitz_5_3',
    label: '5 + 3 Blitz',
    pool: 'blitz',
    initialMs: 300_000,
    incrementMs: 3_000,
    firstMoveAbortMs: 20_000,
    disconnectGraceMs: 45_000,
  },
  rapid_10_5: {
    preset: 'rapid_10_5',
    label: '10 + 5 Rapid',
    pool: 'rapid',
    initialMs: 600_000,
    incrementMs: 5_000,
    firstMoveAbortMs: 30_000,
    disconnectGraceMs: 45_000,
  },
  rapid_15_10: {
    preset: 'rapid_15_10',
    label: '15 + 10 Rapid',
    pool: 'rapid',
    initialMs: 900_000,
    incrementMs: 10_000,
    firstMoveAbortMs: 30_000,
    disconnectGraceMs: 45_000,
  },
  classical_30_15: {
    preset: 'classical_30_15',
    label: '30 + 15 Classical',
    pool: 'classical',
    initialMs: 1_800_000,
    incrementMs: 15_000,
    firstMoveAbortMs: 30_000,
    disconnectGraceMs: 90_000,
  },
  classical_30_20: {
    preset: 'classical_30_20',
    label: '30 + 20 Classical',
    pool: 'classical',
    initialMs: 1_800_000,
    incrementMs: 20_000,
    firstMoveAbortMs: 30_000,
    disconnectGraceMs: 90_000,
  },
}

export function classifyRatingPool(initialMs: number, incrementMs: number): RatingPool {
  const estimatedSeconds = initialMs / 1000 + (incrementMs / 1000) * 40
  if (estimatedSeconds < 180) return 'bullet'
  if (estimatedSeconds < 600) return 'blitz'
  if (estimatedSeconds < 1800) return 'rapid'
  return 'classical'
}

export const ErrorCode = {
  UPGRADE_REQUIRED: 'UPGRADE_REQUIRED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  STALE_PLY: 'STALE_PLY',
  OUT_OF_ORDER_PLY: 'OUT_OF_ORDER_PLY',
  ILLEGAL_ACTION: 'ILLEGAL_ACTION',
  INVALID_ACTION: 'INVALID_ACTION',
  MATCH_ENDED: 'MATCH_ENDED',
  NOT_YOUR_TURN: 'NOT_YOUR_TURN',
  ACCOUNT_ALREADY_EXISTS: 'ACCOUNT_ALREADY_EXISTS',
  ROOM_NOT_FOUND: 'ROOM_NOT_FOUND',
  ROOM_UNAVAILABLE: 'ROOM_UNAVAILABLE',
  BLOCKED: 'BLOCKED',
  RATE_LIMITED: 'RATE_LIMITED',
} as const

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode]
