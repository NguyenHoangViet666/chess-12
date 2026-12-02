import { describe, expect, it } from 'vitest'
import {
  ActionSchema,
  PROTOCOL_VERSION,
  RULESET_VERSION,
  SubmitActionSchema,
  TIME_CONTROL_PRESETS,
  WsHandshakeAuthSchema,
} from '../index.js'

describe('@chess12/protocol contracts', () => {
  it('exposes ruleset 0.4 and calibrated 12x12 time controls', () => {
    expect(PROTOCOL_VERSION).toBe(1)
    expect(RULESET_VERSION).toBe('0.4')
    expect(TIME_CONTROL_PRESETS.rapid_10_5.initialMs).toBe(600_000)
    expect(TIME_CONTROL_PRESETS.bullet_2_1.disconnectGraceMs).toBe(20_000)
  })

  it('validates actions and rejects out-of-bounds squares or unknown fire timings', () => {
    expect(ActionSchema.safeParse({
      kind: 'dragon',
      pieceId: 'white-D1',
      destination: { file: 2, rank: 2 },
      fireTiming: 'after',
    }).success).toBe(true)

    expect(ActionSchema.safeParse({
      kind: 'move',
      pieceId: 'white-A3',
      destination: { file: 12, rank: 0 },
    }).success).toBe(false)

    expect(ActionSchema.safeParse({
      kind: 'dragon',
      pieceId: 'white-D1',
      destination: { file: 2, rank: 2 },
      fireTiming: 'during',
    }).success).toBe(false)

    expect(SubmitActionSchema.safeParse({
      matchId: 'm-123',
      expectedPly: 0,
      idempotencyKey: 'uuid-12345678',
      action: { kind: 'castle', side: 'kingSide' },
    }).success).toBe(true)
  })

  it('validates handshake platform fields', () => {
    expect(WsHandshakeAuthSchema.safeParse({
      ticket: 'wst_1234567890',
      protocolVersion: 1,
      rulesetVersion: '0.4',
      platform: 'mobile',
      clientVersion: '1.0.0',
    }).success).toBe(false)

    expect(WsHandshakeAuthSchema.safeParse({
      ticket: 'wst_1234567890',
      protocolVersion: 1,
      rulesetVersion: '0.4',
      platform: 'ios',
      clientVersion: '1.0.0',
    }).success).toBe(true)
  })
})
