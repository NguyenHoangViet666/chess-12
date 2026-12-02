import type { FirePreview } from '@chess12/engine/fire'
import { BOARD_SIZE, type GameState, type Square } from '@chess12/engine/model'
import { toVisualCol, toVisualRow, type BoardOrientation, type VfxTier } from '@chess12/ui-core'
import { Canvas, Circle, Line, RoundedRect, vec } from '@shopify/react-native-skia'

export function BoardVfxSkia({
  boardPx,
  game,
  orientation,
  preview,
  axis,
  vfxTier = 'full',
}: {
  boardPx: number
  game: GameState
  orientation: BoardOrientation
  preview?: FirePreview
  axis: readonly Square[]
  vfxTier?: VfxTier
}) {
  if (boardPx <= 0 || vfxTier === 'minimal') return null
  const sq = boardPx / BOARD_SIZE

  const centerOf = (s: Square) => {
    const col = toVisualCol(s.file, orientation)
    const row = toVisualRow(s.rank, orientation)
    return { x: (col + 0.5) * sq, y: (row + 0.5) * sq }
  }

  const axisStart = axis.length > 1 ? centerOf(axis[0]) : null
  const axisEnd = axis.length > 1 ? centerOf(axis[axis.length - 1]) : null

  return (
    <Canvas
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: boardPx,
        height: boardPx,
      }}
    >
      {game.fireState.effects.map(eff => {
        const c = centerOf(eff.square)
        return (
          <Circle
            key={eff.id}
            cx={c.x}
            cy={c.y}
            r={sq * 0.42}
            color={eff.owner === 'white' ? 'rgba(255, 168, 56, 0.36)' : 'rgba(239, 68, 68, 0.36)'}
          />
        )
      })}

      {preview?.cells.map((cell, i) => {
        const col = toVisualCol(cell.square.file, orientation)
        const row = toVisualRow(cell.square.rank, orientation)
        return (
          <RoundedRect
            key={`prev-${i}`}
            x={col * sq + 2}
            y={row * sq + 2}
            width={sq - 4}
            height={sq - 4}
            r={4}
            color="rgba(251, 146, 60, 0.28)"
          />
        )
      })}

      {axisStart && axisEnd && (
        <Line
          p1={vec(axisStart.x, axisStart.y)}
          p2={vec(axisEnd.x, axisEnd.y)}
          color="rgba(96, 165, 250, 0.65)"
          strokeWidth={3}
        />
      )}
    </Canvas>
  )
}
