import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createGame, legalActions } from '../game.js'
import { parseSquare } from '../model.js'
import { canonicalStateBytes, parseAction, replayMatch, sha256Hex, stateHash } from '../verify.js'

describe('engine verification utilities', () => {
  it('matches Node crypto SHA-256 over canonical state bytes', () => {
    const game = createGame()
    const bytes = canonicalStateBytes(game)
    const expected = createHash('sha256').update(bytes).digest('hex')
    expect(sha256Hex(bytes)).toBe(expected)
    expect(stateHash(game)).toBe(expected)
  })

  it('validates and fuzzes parseAction strictly', () => {
    const valid = [
      { kind: 'move', pieceId: 'white-G3', destination: { file: 6, rank: 4 } },
      { kind: 'move', pieceId: 'white-A11', destination: { file: 0, rank: 11 }, promotion: 'queen' },
      { kind: 'dragon', pieceId: 'white-D1', destination: { file: 2, rank: 2 }, fireTiming: 'after' },
      { kind: 'castle', side: 'kingSide' },
      { kind: 'resurrect', necromancerId: 'white-C1', revivedPieceId: 'white-A3' },
    ]
    for (const item of valid) {
      expect(parseAction(item)).toEqual(item)
    }

    const invalid: unknown[] = [
      null,
      [],
      42,
      { kind: 'unknown' },
      { kind: 'move', pieceId: '', destination: { file: 0, rank: 0 } },
      { kind: 'move', pieceId: 'white-A3', destination: { file: -1, rank: 0 } },
      { kind: 'move', pieceId: 'white-A3', destination: { file: 12, rank: 0 } },
      { kind: 'move', pieceId: 'white-A3', destination: { file: 1.5, rank: 0 } },
      { kind: 'move', pieceId: 'white-A3', destination: { file: 0, rank: 1 }, promotion: 'king' },
      { kind: 'move', pieceId: 'white-A3', destination: { file: 0, rank: 1 }, extra: true },
      { kind: 'dragon', pieceId: 'white-D1', destination: { file: 2, rank: 2 }, fireTiming: 'during' },
      { kind: 'castle', side: 'invalid' },
      { kind: 'resurrect', necromancerId: 'white-C1', revivedPieceId: '' },
    ]
    for (const bad of invalid) {
      expect(parseAction(bad)).toBeNull()
    }
  })

  it('replays tactical sequences deterministically and preserves JSON round-trip hashes', () => {
    const start = createGame()
    const d1 = parseSquare('D1')!
    const d2 = parseSquare('D2')!
    const dragonMove = legalActions(start).find(
      a => a.kind === 'dragon' && a.pieceId === 'white-D1' && a.fireTiming === 'after',
    )
    expect(dragonMove).toBeDefined()

    const afterWhite = replayMatch([{ kind: 'action', action: dragonMove! }])
    expect(afterWhite.ok).toBe(true)
    const pawnReply = afterWhite.ok
      ? legalActions(afterWhite.state).find(a => a.kind === 'move' && a.pieceId === 'black-G10')
      : undefined
    expect(pawnReply).toBeDefined()

    const r1 = replayMatch([
      { kind: 'action', action: dragonMove! },
      { kind: 'action', action: pawnReply! },
      { kind: 'agree-draw' },
    ])
    const r2 = replayMatch([
      { kind: 'action', action: dragonMove! },
      { kind: 'action', action: pawnReply! },
      { kind: 'agree-draw' },
    ])
    expect(r1.ok).toBe(true)
    expect(r2.ok).toBe(true)
    if (r1.ok && r2.ok) {
      expect(r1.hashes).toEqual(r2.hashes)
      expect(r1.state.status).toEqual({ kind: 'draw', reason: 'agreement' })
      const roundTripped = JSON.parse(JSON.stringify(r1.state))
      expect(stateHash(roundTripped)).toBe(r1.finalHash)
    }
    expect(d1.file).toBe(3)
    expect(d2.rank).toBe(1)
  })
})
