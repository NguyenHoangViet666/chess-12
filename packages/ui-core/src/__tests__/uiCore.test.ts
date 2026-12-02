import { createGame } from '@chess12/engine/game'
import { describe, expect, it } from 'vitest'
import {
  fromVisualCell,
  groupPairedTurns,
  INITIAL_SELECTION_STATE,
  PIECE_GEOMETRY,
  resolveSquareTap,
  stepSquareByKey,
  toVisualCol,
  toVisualRow,
  UI_PALETTES,
} from '../index.js'

describe('@chess12/ui-core', () => {
  it('projects coordinates symmetrically for white and black orientations', () => {
    expect(toVisualRow(0, 'white')).toBe(11)
    expect(toVisualRow(0, 'black')).toBe(0)
    expect(toVisualCol(0, 'white')).toBe(0)
    expect(toVisualCol(0, 'black')).toBe(11)
    expect(fromVisualCell(0, 0, 'black')).toEqual({ file: 11, rank: 0 })
    expect(stepSquareByKey({ file: 5, rank: 5 }, 'ArrowUp', 'white')).toEqual({ file: 5, rank: 6 })
    expect(stepSquareByKey({ file: 5, rank: 5 }, 'ArrowUp', 'black')).toEqual({ file: 5, rank: 4 })
  })

  it('handles tactical selection and Dragon two-step confirmation', () => {
    const game = createGame()
    const committed: unknown[] = []
    let state = INITIAL_SELECTION_STATE

    // Select White Dragon at I1 (file 8, rank 0)
    state = resolveSquareTap(game, state, { file: 8, rank: 0 }, true, 'white', a => committed.push(a))
    expect(state.selectedId).toBe('white-I1')
    expect(committed).toHaveLength(0)

    // Switch timing to 'after' and tap destination K2 (file 10, rank 1) -> enters pending instead of committing
    state = { ...state, timing: 'after' }
    state = resolveSquareTap(game, state, { file: 10, rank: 1 }, true, 'white', a => committed.push(a))
    expect(state.pending).toEqual({
      kind: 'dragon',
      pieceId: 'white-I1',
      destination: { file: 10, rank: 1 },
      fireTiming: 'after',
    })
    expect(committed).toHaveLength(0)
  })

  it('allows premove selection during opponent turn when enabled', () => {
    const game = createGame()
    const premoves: unknown[] = []
    let state = INITIAL_SELECTION_STATE
    // Black tries to premove G10 (file 6, rank 9) -> G9 (file 6, rank 8) while White to move
    state = resolveSquareTap(game, state, { file: 6, rank: 9 }, false, 'black', () => undefined, true, p => premoves.push(p))
    expect(state.selectedId).toBe('black-G10')
    state = resolveSquareTap(game, state, { file: 6, rank: 8 }, false, 'black', () => undefined, true, p => premoves.push(p))
    expect(premoves).toHaveLength(1)
  })

  it('exports all 9 piece geometries and dark/light palettes', () => {
    expect(Object.keys(PIECE_GEOMETRY)).toHaveLength(9)
    expect(UI_PALETTES.dark.bg).toBe('#121418')
    expect(UI_PALETTES.light.bg).toBe('#f6f7f9')
    expect(groupPairedTurns([])).toEqual([])
  })
})
