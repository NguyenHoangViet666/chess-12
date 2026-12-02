import { applyAction, createGame } from '@chess12/engine/game'
import type { Action } from '@chess12/engine/model'
import { EMPTY_AXIS, type BoardOrientation } from '@chess12/ui-core'
import { useLocalSearchParams } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { MobileBoard } from '../../src/components/MobileBoard.js'
import { useMobileClient } from '../../src/context/MobileClientContext.js'

const EMPTY_MAP = new Map<string, { captures: boolean; fireRisk: boolean }>()

export default function ReplayScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { api } = useMobileClient()
  const { width } = useWindowDimensions()
  const boardPx = Math.min(width - 20, 560)

  const [moves, setMoves] = useState<Array<{ plyIndex: number; action: Action }>>([])
  const [ply, setPly] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [verifiedHash, setVerifiedHash] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    void api.getMatchReplay(id).then(raw => {
      const data = raw as { moves: Array<{ plyIndex: number; action: Action }>; verifiedFinalHash: string | null }
      setMoves(data.moves)
      setPly(data.moves.length)
      setVerifiedHash(data.verifiedFinalHash)
    }).catch(() => undefined)
  }, [api, id])

  const boardAtPly = useMemo(() => {
    let cur = createGame()
    for (let i = 0; i < Math.min(ply, moves.length); i++) {
      const next = applyAction(cur, moves[i]!.action)
      if (!next) break
      cur = next
    }
    return cur
  }, [moves, ply])

  const orientation: BoardOrientation = flipped ? 'black' : 'white'
  const lastTurn = boardAtPly.moveHistory[boardAtPly.moveHistory.length - 1]
  const lastMove = lastTurn ? { from: lastTurn.from, to: lastTurn.to } : null

  return (
    <View style={styles.screen}>
      <MobileBoard
        boardPx={boardPx}
        game={boardAtPly}
        orientation={orientation}
        selected={null}
        destinations={EMPTY_MAP}
        axis={EMPTY_AXIS}
        lastMove={lastMove}
        onSquare={() => undefined}
      />

      <View style={styles.controls}>
        <Pressable style={styles.btn} onPress={() => setPly(0)}><Text style={styles.btnText}>|&lt;</Text></Pressable>
        <Pressable style={styles.btn} onPress={() => setPly(p => Math.max(0, p - 1))}><Text style={styles.btnText}>&lt;</Text></Pressable>
        <Text style={styles.label}>Ply {ply} / {moves.length}</Text>
        <Pressable style={styles.btn} onPress={() => setPly(p => Math.min(moves.length, p + 1))}><Text style={styles.btnText}>&gt;</Text></Pressable>
        <Pressable style={styles.btn} onPress={() => setPly(moves.length)}><Text style={styles.btnText}>&gt;|</Text></Pressable>
        <Pressable style={styles.btn} onPress={() => setFlipped(v => !v)}><Text style={styles.btnText}>Flip</Text></Pressable>
      </View>

      <Text style={styles.hash} numberOfLines={2}>
        SHA-256: {verifiedHash ?? 'computing...'}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 10, gap: 12, alignItems: 'center', backgroundColor: '#121418' },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  btn: { minHeight: 40, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#252a33', justifyContent: 'center' },
  btnText: { color: '#edeae1', fontSize: 13.5, fontWeight: '700' },
  label: { color: '#edeae1', fontSize: 13.5, fontWeight: '600', paddingHorizontal: 6 },
  hash: { color: '#8d939e', fontSize: 11.5, paddingHorizontal: 8 },
})
