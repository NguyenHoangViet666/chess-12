import { describe, expect, it } from 'vitest'
import { isProvisional, settleHeadToHeadGlicko2, updateGlicko2 } from '../rating/glicko2.js'

describe('Glicko-2 rating engine', () => {
  it('computes symmetric rating gains and losses for identical players', () => {
    const start = { elo: 1500, rd: 350, volatility: 0.06 }
    const { white, black } = settleHeadToHeadGlicko2(start, start, 'white_win')
    expect(white.elo).toBeGreaterThan(1500)
    expect(black.elo).toBeLessThan(1500)
    expect(white.elo - 1500).toBe(1500 - black.elo)
    expect(white.rd).toBeLessThan(350)
    expect(black.rd).toBeLessThan(350)
  })

  it('clamps rating deviation to [30, 350] and tracks provisional threshold', () => {
    const veteran = updateGlicko2({ elo: 1850, rd: 30, volatility: 0.05 }, { elo: 1850, rd: 35, volatility: 0.05 }, 0.5)
    expect(veteran.rd).toBeGreaterThanOrEqual(30)
    expect(veteran.rd).toBeLessThanOrEqual(350)
    expect(isProvisional(120, 15)).toBe(true)
    expect(isProvisional(95, 8)).toBe(true)
    expect(isProvisional(95, 10)).toBe(false)
  })
})
