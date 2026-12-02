import { describe, expect, it } from 'vitest'
import {
  MAGNIFIER_OFFSET_PT,
  MAGNIFIER_SCALE,
  clampBoardPan,
  clampBoardZoom,
  computeMagnifierFrame,
  parseMobileDeepLink,
  pointToBoardSquare,
} from '../hooks/boardGestureMath.js'

describe('Mobile board gesture & coordinate helpers', () => {
  it('enforces 1.65x zoom lens offset by -42pt above finger and clamps pinch zoom [1.0, 2.0]', () => {
    expect(MAGNIFIER_SCALE).toBe(1.65)
    expect(MAGNIFIER_OFFSET_PT).toBe(-42)
    expect(clampBoardZoom(0.4)).toBe(1.0)
    expect(clampBoardZoom(3.5)).toBe(2.0)
    expect(clampBoardZoom(1.4)).toBe(1.4)

    const frame = computeMagnifierFrame(180, 200, 360)
    expect(frame.visible).toBe(true)
    expect(frame.scale).toBe(1.65)
    expect(frame.lensY).toBeLessThan(200 - 46)

    const clampedPan = clampBoardPan(500, -500, 2.0, 360)
    expect(clampedPan.x).toBe(180)
    expect(clampedPan.y).toBe(-180)
  })

  it('maps visual touch coordinates cleanly for both white and black orientations', () => {
    const sqSize = 360 / 12
    // Top-left square in white orientation = A12 (file 0, rank 11)
    expect(pointToBoardSquare(sqSize * 0.5, sqSize * 0.5, 360, 'white')).toEqual({ file: 0, rank: 11 })
    // Bottom-right square in black orientation = A12 (file 0, rank 11)
    expect(pointToBoardSquare(360 - sqSize * 0.5, 360 - sqSize * 0.5, 360, 'black')).toEqual({ file: 0, rank: 11 })
    expect(pointToBoardSquare(-4, 10, 360, 'white')).toBeNull()
  })

  it('parses chess12:// and universal links cleanly', () => {
    expect(parseMobileDeepLink('chess12://join/94k7m2qp')).toEqual({ kind: 'join', code: '94K7M2QP' })
    expect(parseMobileDeepLink('https://chess12.example.com/match/abc-123')).toEqual({ kind: 'match', matchId: 'abc-123' })
    expect(parseMobileDeepLink('chess12://join/bad')).toBeNull()
  })
})
