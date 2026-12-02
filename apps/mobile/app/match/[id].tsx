import { PROMOTION_TYPES, type Action, type Color, type Square } from '@chess12/engine/model'
import {
  INITIAL_SELECTION_STATE,
  computeSelectionContext,
  formatTerminationLabel,
  nameOf,
  resolveSquareTap,
  useAuthStore,
  useLiveMatchStore,
  useSocketStore,
  type BoardOrientation,
  type BoardSelectionState,
} from '@chess12/ui-core'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { MatchDrawers } from '../../src/components/MatchDrawers.js'
import { MobileBoard } from '../../src/components/MobileBoard.js'
import { SeatBarRN } from '../../src/components/SeatBarRN.js'
import { TacticalActionStripRN } from '../../src/components/TacticalActionStripRN.js'
import { useMobileClient } from '../../src/context/MobileClientContext.js'

export default function LiveMatchScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { socket, adapter } = useMobileClient()
  const router = useRouter()
  const { width } = useWindowDimensions()
  const boardPx = Math.min(width - 20, 560)

  const user = useAuthStore(s => s.user)
  const serverClockOffsetMs = useSocketStore(s => s.serverClockOffsetMs)
  const snapshot = useLiveMatchStore(s => s.snapshot)
  const serverGame = useLiveMatchStore(s => s.serverGame)
  const optimisticGame = useLiveMatchStore(s => s.optimisticGame)
  const clocks = useLiveMatchStore(s => s.clocks)
  const displayGame = optimisticGame ?? serverGame

  const [flipped, setFlipped] = useState(false)
  const [selection, setSelection] = useState<BoardSelectionState>(INITIAL_SELECTION_STATE)

  useEffect(() => {
    if (!id) return
    let active = true
    void (async () => {
      await socket.connect()
      if (active) socket.joinMatch(id)
    })()
    const unsubRematch = socket.onRematchCreated(nextId => router.replace(`/match/${nextId}`))
    return () => {
      active = false
      unsubRematch()
    }
  }, [id, socket, router])

  const myColor: Color | undefined = useMemo(() => {
    if (!snapshot || !user) return undefined
    if (snapshot.players.white.userId === user.userId) return 'white'
    if (snapshot.players.black.userId === user.userId) return 'black'
    return undefined
  }, [snapshot, user])

  const orientation: BoardOrientation = useMemo(() => {
    const base: BoardOrientation = myColor === 'black' ? 'black' : 'white'
    if (!flipped) return base
    return base === 'white' ? 'black' : 'white'
  }, [myColor, flipped])

  const canAct = Boolean(
    myColor &&
    snapshot &&
    !snapshot.termination &&
    displayGame.status.kind === 'active' &&
    displayGame.currentPlayer === myColor,
  )

  const ctx = useMemo(
    () => computeSelectionContext(displayGame, selection, canAct, myColor),
    [displayGame, selection, canAct, myColor],
  )

  function commitAction(action: Action) {
    if (!canAct) return
    if (socket.submitAction(action)) {
      setSelection(INITIAL_SELECTION_STATE)
      void adapter.triggerHaptic?.('move')
    }
  }

  function handleSquare(sq: Square) {
    setSelection(prev => resolveSquareTap(displayGame, prev, sq, canAct, myColor, commitAction))
  }

  const topColor: Color = orientation === 'white' ? 'black' : 'white'
  const bottomColor: Color = orientation

  return (
    <View style={styles.screen}>
      <View style={styles.body}>
        <SeatBarRN
          color={topColor}
          game={displayGame}
          player={snapshot?.players[topColor]}
          connected={snapshot?.presence[topColor].connected}
          clocks={clocks}
          serverClockOffsetMs={serverClockOffsetMs}
          termination={snapshot?.termination}
        />

        <MobileBoard
          boardPx={boardPx}
          game={displayGame}
          orientation={orientation}
          selected={ctx.selected?.currentSquare ?? null}
          destinations={ctx.destinations}
          preview={ctx.preview}
          axis={ctx.axis}
          onSquare={handleSquare}
        />

        <SeatBarRN
          color={bottomColor}
          game={displayGame}
          player={snapshot?.players[bottomColor]}
          connected={snapshot?.presence[bottomColor].connected}
          clocks={clocks}
          serverClockOffsetMs={serverClockOffsetMs}
          termination={snapshot?.termination}
        />

        <TacticalActionStripRN
          game={displayGame}
          selected={ctx.selected}
          allActions={ctx.allActions}
          timing={selection.timing}
          pending={selection.pending}
          onChangeTiming={timing => setSelection(prev => ({ ...prev, timing }))}
          onConfirmPending={commitAction}
          onCancelPending={() => setSelection(prev => ({ ...prev, pending: null }))}
          onTriggerAction={commitAction}
        />

        <View style={styles.quickRow}>
          <Pressable style={styles.pillBtn} onPress={() => setFlipped(v => !v)}>
            <Text style={styles.pillText}>Flip Board</Text>
          </Pressable>
          {snapshot?.termination && (
            <Text style={styles.termText}>{formatTerminationLabel(snapshot.termination)}</Text>
          )}
        </View>
      </View>

      {id && (
        <MatchDrawers
          game={displayGame}
          onOfferDraw={() => socket.offerDraw(id)}
          onResign={() => socket.resign(id)}
        />
      )}

      <Modal visible={selection.promotion.length > 0} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Choose Promotion</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {PROMOTION_TYPES.map(pt => {
                const choice = selection.promotion.find(a => a.promotion === pt)
                if (!choice) return null
                return (
                  <Pressable key={pt} style={styles.promoBtn} onPress={() => commitAction(choice)}>
                    <Text style={styles.pillText}>{nameOf(pt)}</Text>
                  </Pressable>
                )
              })}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0f1115' },
  body: { padding: 10, gap: 8, alignItems: 'center' },
  quickRow: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  pillBtn: { minHeight: 40, paddingHorizontal: 14, borderRadius: 8, backgroundColor: '#1f2530', justifyContent: 'center' },
  pillText: { color: '#f8fafc', fontSize: 13, fontWeight: '600' },
  termText: { color: '#fcd34d', fontSize: 13.5, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalCard: { backgroundColor: '#171b22', borderRadius: 14, padding: 20, gap: 14, width: '100%', maxWidth: 340 },
  modalTitle: { color: '#f8fafc', fontSize: 17, fontWeight: '700' },
  promoBtn: { minHeight: 44, paddingHorizontal: 16, borderRadius: 8, backgroundColor: '#2563eb', justifyContent: 'center' },
})
