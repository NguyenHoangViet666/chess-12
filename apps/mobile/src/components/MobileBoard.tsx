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
  lastMove,
  premoveSquares,
  onSquare,
}: {
  boardPx: number
  game: GameState
  orientation: BoardOrientation
  selected: Square | null
  destinations: Map<string, { captures: boolean; fireRisk: boolean }>
  preview?: FirePreview
  axis: readonly Square[]
  lastMove?: { from: Square | null; to: Square } | null
  premoveSquares?: { from: Square; to: Square } | null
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
  const kingInCheckSq =
    game.status.kind === 'active' && game.status.inCheck
      ? Object.values(game.pieces).find(p => p.type === 'king' && p.color === game.currentPlayer)?.currentSquare ?? null
      : null

  const fireMap = new Map<string, number>()
  for (const eff of game.fireState.effects) {
    const ttl = Math.max(1, eff.expiresAfterTurn - game.fireState.currentTurnIndex + 1)
    fireMap.set(squareName(eff.square), ttl)
  }

  return (
    <View style={[styles.frame, { width: boardPx, height: boardPx, backgroundColor: palette.boardFrame }]}>
      <GestureDetector gesture={gesture}>
        <View style={{ width: boardPx, height: boardPx }}>
          <Animated.View style={[{ width: boardPx, height: boardPx }, animatedBoardStyle]}>
            {Array.from({ length: BOARD_SIZE }, (_, visualRow) =>
              Array.from({ length: BOARD_SIZE }, (_, visualCol) => {
                const file = orientation === 'white' ? visualCol : BOARD_SIZE - 1 - visualCol
                const rank = orientation === 'white' ? BOARD_SIZE - 1 - visualRow : visualRow
                const sqObj = { file, rank }
                const sqKey = squareName(sqObj)
                const isLight = (file + rank) % 2 === 1
                const dest = destinations.get(sqKey)
                const isSelected = selected?.file === file && selected?.rank === rank
                const isLastMove =
                  (lastMove?.from?.file === file && lastMove.from.rank === rank) ||
                  (lastMove?.to.file === file && lastMove.to.rank === rank)
                const isPremove =
                  (premoveSquares?.from.file === file && premoveSquares?.from.rank === rank) ||
                  (premoveSquares?.to.file === file && premoveSquares?.to.rank === rank)
                const isCheck = kingInCheckSq?.file === file && kingInCheckSq?.rank === rank
                const fireTtl = fireMap.get(sqKey)

                let bgColor = isLight ? palette.sqLight : palette.sqDark
                if (isLastMove) bgColor = 'rgba(217, 154, 43, 0.34)'
                if (isPremove) bgColor = 'rgba(139, 116, 217, 0.42)'
                if (isSelected) bgColor = 'rgba(78, 159, 118, 0.52)'
                if (isCheck) bgColor = 'rgba(217, 79, 79, 0.58)'

                return (
                  <View
                    key={sqKey}
                    style={{
                      position: 'absolute',
                      left: visualCol * sq,
                      top: visualRow * sq,
                      width: sq,
                      height: sq,
                      backgroundColor: bgColor,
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
                          borderColor: dest.fireRisk ? '#f97316' : 'rgba(78, 159, 118, 0.9)',
                          backgroundColor: dest.captures ? 'transparent' : 'rgba(78, 159, 118, 0.48)',
                        }}
                      />
                    )}
                    {fireTtl != null && (
                      <Text style={styles.fireBadge}>{fireTtl}</Text>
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
        </View>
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
  fireBadge: {
    position: 'absolute',
    right: 2,
    bottom: 1,
    color: '#fed7aa',
    fontSize: 9,
    fontWeight: '800',
  },
  magnifier: {
    position: 'absolute',
    width: 92,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(18, 20, 24, 0.92)',
    borderWidth: 1.5,
    borderColor: '#4e9f76',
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
