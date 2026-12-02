import type { FirePreview } from '@chess12/engine/fire'
import { BOARD_SIZE, squareName, type GameState, type Square } from '@chess12/engine/model'
import {
  BOARD_PALETTES,
  toVisualCol,
  toVisualRow,
  usePreferencesStore,
  type BoardOrientation,
} from '@chess12/ui-core'
import { StyleSheet, Text, View } from 'react-native'
import { GestureDetector } from 'react-native-gesture-handler'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { useBoardGestures } from '../hooks/useBoardGestures.js'
import { BoardVfxSkia } from './BoardVfxSkia.js'
import { PieceGlyphRN } from './PieceGlyphRN.js'

export function MobileBoard({
  boardPx,
  game,
  orientation,
  selected,
  destinations,
  preview,
  axis,
  onSquare,
}: {
  boardPx: number
  game: GameState
  orientation: BoardOrientation
  selected: Square | null
  destinations: Map<string, { captures: boolean; fireRisk: boolean }>
  preview?: FirePreview
  axis: readonly Square[]
  onSquare: (sq: Square) => void
}) {
  const boardTheme = usePreferencesStore(s => s.boardTheme)
  const vfxTier = usePreferencesStore(s => s.vfxTier)
  const palette = BOARD_PALETTES[boardTheme]
  const sq = boardPx / BOARD_SIZE

  const { gesture, zoom, panX, panY, magnifier } = useBoardGestures({
    boardPx,
    orientation,
    onSquareTap: onSquare,
  })

  const animatedBoardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: panX.value },
      { translateY: panY.value },
      { scale: zoom.value },
    ],
  }))

  const activePieces = Object.values(game.pieces).filter(p => p.currentSquare !== null)

  return (
    <View style={[styles.frame, { width: boardPx, height: boardPx, backgroundColor: palette.boardFrame }]}>
      <GestureDetector gesture={gesture}>
        <Animated.View style={[{ width: boardPx, height: boardPx }, animatedBoardStyle]}>
          {Array.from({ length: BOARD_SIZE }, (_, visualRow) =>
            Array.from({ length: BOARD_SIZE }, (_, visualCol) => {
              const file = orientation === 'white' ? visualCol : BOARD_SIZE - 1 - visualCol
              const rank = orientation === 'white' ? BOARD_SIZE - 1 - visualRow : visualRow
              const sqObj = { file, rank }
              const isLight = (file + rank) % 2 === 1
              const key = `${file},${rank}`
              const dest = destinations.get(key)
              const isSelected = selected?.file === file && selected?.rank === rank

              return (
                <View
                  key={key}
                  style={{
                    position: 'absolute',
                    left: visualCol * sq,
                    top: visualRow * sq,
                    width: sq,
                    height: sq,
                    backgroundColor: isSelected
                      ? 'rgba(94, 179, 255, 0.45)'
                      : isLight
                        ? palette.sqLight
                        : palette.sqDark,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {dest && (
                    <View
                      style={{
                        width: dest.captures ? sq * 0.78 : sq * 0.34,
                        height: dest.captures ? sq * 0.78 : sq * 0.34,
                        borderRadius: sq,
                        borderWidth: dest.captures ? 2 : 0,
                        borderColor: dest.fireRisk ? '#f97316' : 'rgba(59, 130, 246, 0.85)',
                        backgroundColor: dest.captures ? 'transparent' : 'rgba(59, 130, 246, 0.45)',
                      }}
                    />
                  )}
                </View>
              )
            }),
          )}

          <BoardVfxSkia
            boardPx={boardPx}
            game={game}
            orientation={orientation}
            preview={preview}
            axis={axis}
            vfxTier={vfxTier}
          />

          {activePieces.map(piece => {
            const loc = piece.currentSquare!
            const col = toVisualCol(loc.file, orientation)
            const row = toVisualRow(loc.rank, orientation)
            return (
              <View
                key={piece.id}
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: col * sq + sq * 0.08,
                  top: row * sq + sq * 0.08,
                  width: sq * 0.84,
                  height: sq * 0.84,
                }}
              >
                <PieceGlyphRN type={piece.type} color={piece.color} size={sq * 0.84} />
              </View>
            )
          })}
        </Animated.View>
      </GestureDetector>

      {magnifier.visible && (
        <View
          pointerEvents="none"
          style={[
            styles.magnifier,
            { left: magnifier.lensX, top: Math.max(4, magnifier.lensY) },
          ]}
        >
          <Text style={styles.magnifierText}>
            {(() => {
              const target =
                orientation === 'white'
                  ? {
                      file: Math.max(0, Math.min(BOARD_SIZE - 1, Math.floor(magnifier.cx / sq))),
                      rank: Math.max(0, Math.min(BOARD_SIZE - 1, BOARD_SIZE - 1 - Math.floor(magnifier.cy / sq))),
                    }
                  : {
                      file: Math.max(0, Math.min(BOARD_SIZE - 1, BOARD_SIZE - 1 - Math.floor(magnifier.cx / sq))),
                      rank: Math.max(0, Math.min(BOARD_SIZE - 1, Math.floor(magnifier.cy / sq))),
                    }
              return `${squareName(target)} (${magnifier.scale}×)`
            })()}
          </Text>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    borderRadius: 10,
    position: 'relative',
  },
  magnifier: {
    position: 'absolute',
    width: 92,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(15, 17, 21, 0.92)',
    borderWidth: 1.5,
    borderColor: '#5eb3ff',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 40,
  },
  magnifierText: {
    color: '#e5e7eb',
    fontSize: 12,
    fontWeight: '700',
  },
})
