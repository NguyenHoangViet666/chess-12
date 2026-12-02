import { BOARD_SIZE, type Square } from '@chess12/engine/model'
import type { BoardOrientation } from '@chess12/ui-core'

export const MAGNIFIER_SCALE = 1.65
export const MAGNIFIER_OFFSET_PT = -42
export const MIN_BOARD_ZOOM = 1.0
export const MAX_BOARD_ZOOM = 2.0

export interface MagnifierFrame {
  visible: boolean
  cx: number
  cy: number
  lensX: number
  lensY: number
  scale: number
}

export function clampBoardZoom(scale: number): number {
  if (!Number.isFinite(scale)) return MIN_BOARD_ZOOM
  return Math.max(MIN_BOARD_ZOOM, Math.min(MAX_BOARD_ZOOM, scale))
}

export function clampBoardPan(
  tx: number,
  ty: number,
  scale: number,
  boardPx: number,
): { x: number; y: number } {
  const maxOffset = Math.max(0, (boardPx * (scale - 1)) / 2)
  return {
    x: Math.max(-maxOffset, Math.min(maxOffset, tx)),
    y: Math.max(-maxOffset, Math.min(maxOffset, ty)),
  }
}

export function computeMagnifierFrame(
  touchX: number,
  touchY: number,
  boardPx: number,
  lensSize = 92,
): MagnifierFrame {
  const clampedX = Math.max(0, Math.min(boardPx, touchX))
  const clampedY = Math.max(0, Math.min(boardPx, touchY))
  return {
    visible: true,
    cx: clampedX,
    cy: clampedY,
    lensX: Math.max(0, Math.min(boardPx - lensSize, clampedX - lensSize / 2)),
    lensY: Math.max(-48, Math.min(boardPx - lensSize, clampedY + MAGNIFIER_OFFSET_PT - lensSize / 2)),
    scale: MAGNIFIER_SCALE,
  }
}

export function pointToBoardSquare(
  x: number,
  y: number,
  boardPx: number,
  orientation: BoardOrientation,
): Square | null {
  if (boardPx <= 0 || x < 0 || y < 0 || x >= boardPx || y >= boardPx) return null
  const sq = boardPx / BOARD_SIZE
  const col = Math.floor(x / sq)
  const row = Math.floor(y / sq)
  if (col < 0 || col >= BOARD_SIZE || row < 0 || row >= BOARD_SIZE) return null

  return orientation === 'white'
    ? { file: col, rank: BOARD_SIZE - 1 - row }
    : { file: BOARD_SIZE - 1 - col, rank: row }
}

/**
 * Inverts center-origin scale + pan transforms applied to the animated board
 * view so touch coordinates hit the visual square accurately when zoomed in.
 */
export function screenPointToBoardSquare(
  x: number,
  y: number,
  boardPx: number,
  orientation: BoardOrientation,
  zoom = 1,
  panX = 0,
  panY = 0,
): Square | null {
  if (zoom <= 0 || boardPx <= 0) return null
  const half = boardPx / 2
  const localX = (x - half - panX) / zoom + half
  const localY = (y - half - panY) / zoom + half
  return pointToBoardSquare(localX, localY, boardPx, orientation)
}

export function parseMobileDeepLink(url: string): { kind: 'join'; code: string } | { kind: 'match'; matchId: string } | null {
  const joinMatch = /\/join\/([0-9A-Za-z-]+)/i.exec(url)
  if (joinMatch) {
    const code = joinMatch[1].replace(/[^0-9A-Za-z]/g, '').toUpperCase()
    return code.length === 8 ? { kind: 'join', code } : null
  }
  const matchMatch = /\/match\/([^\s?#]+)/i.exec(url)
  if (matchMatch) {
    const matchId = matchMatch[1].trim()
    return matchId.length > 0 ? { kind: 'match', matchId } : null
  }
  return null
}
