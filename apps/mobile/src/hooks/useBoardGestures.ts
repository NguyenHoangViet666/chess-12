import type { Square } from '@chess12/engine/model'
import type { BoardOrientation } from '@chess12/ui-core'
import { useMemo, useState } from 'react'
import { Gesture } from 'react-native-gesture-handler'
import { runOnJS, useSharedValue } from 'react-native-reanimated'
import {
  clampBoardPan,
  clampBoardZoom,
  computeMagnifierFrame,
  screenPointToBoardSquare,
  type MagnifierFrame,
} from './boardGestureMath.js'

const HIDDEN_MAGNIFIER: MagnifierFrame = {
  visible: false,
  cx: 0,
  cy: 0,
  lensX: 0,
  lensY: 0,
  scale: 1,
}

export function useBoardGestures(opts: {
  boardPx: number
  orientation: BoardOrientation
  onSquareTap: (sq: Square) => void
}) {
  const { boardPx, orientation, onSquareTap } = opts
  const zoom = useSharedValue(1)
  const savedZoom = useSharedValue(1)
  const panX = useSharedValue(0)
  const panY = useSharedValue(0)
  const savedPanX = useSharedValue(0)
  const savedPanY = useSharedValue(0)
  const [magnifier, setMagnifier] = useState<MagnifierFrame>(HIDDEN_MAGNIFIER)

  const handleTapPoint = (x: number, y: number, curZoom: number, curPanX: number, curPanY: number) => {
    const sq = screenPointToBoardSquare(x, y, boardPx, orientation, curZoom, curPanX, curPanY)
    if (sq) onSquareTap(sq)
  }

  const updateMagnifier = (x: number, y: number, curZoom: number, curPanX: number, curPanY: number) => {
    const half = boardPx / 2
    const localX = curZoom > 0 ? (x - half - curPanX) / curZoom + half : x
    const localY = curZoom > 0 ? (y - half - curPanY) / curZoom + half : y
    setMagnifier(computeMagnifierFrame(localX, localY, boardPx))
  }

  const hideMagnifier = (
    x: number,
    y: number,
    commit: boolean,
    curZoom: number,
    curPanX: number,
    curPanY: number,
  ) => {
    setMagnifier(HIDDEN_MAGNIFIER)
    if (commit) handleTapPoint(x, y, curZoom, curPanX, curPanY)
  }

  const gesture = useMemo(() => {
    const tap = Gesture.Tap().onEnd(e => {
      runOnJS(handleTapPoint)(e.x, e.y, zoom.value, panX.value, panY.value)
    })

    const pinch = Gesture.Pinch()
      .onUpdate(e => {
        zoom.value = clampBoardZoom(savedZoom.value * e.scale)
      })
      .onEnd(() => {
        savedZoom.value = zoom.value
        const clamped = clampBoardPan(panX.value, panY.value, zoom.value, boardPx)
        panX.value = clamped.x
        panY.value = clamped.y
        savedPanX.value = clamped.x
        savedPanY.value = clamped.y
      })

    const drag = Gesture.Pan()
      .minDistance(6)
      .onStart(e => {
        runOnJS(updateMagnifier)(e.x, e.y, zoom.value, panX.value, panY.value)
      })
      .onUpdate(e => {
        if (zoom.value > 1.05) {
          const clamped = clampBoardPan(
            savedPanX.value + e.translationX,
            savedPanY.value + e.translationY,
            zoom.value,
            boardPx,
          )
          panX.value = clamped.x
          panY.value = clamped.y
        }
        runOnJS(updateMagnifier)(e.x, e.y, zoom.value, panX.value, panY.value)
      })
      .onEnd(e => {
        savedPanX.value = panX.value
        savedPanY.value = panY.value
        const shouldCommitTap = zoom.value <= 1.05
        runOnJS(hideMagnifier)(e.x, e.y, shouldCommitTap, zoom.value, panX.value, panY.value)
      })

    return Gesture.Simultaneous(pinch, Gesture.Exclusive(drag, tap))
  }, [boardPx, orientation])

  return { gesture, zoom, panX, panY, magnifier }
}
