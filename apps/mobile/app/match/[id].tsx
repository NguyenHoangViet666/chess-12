import { PROMOTION_TYPES, type Action, type Color, type Square } from '@chess12/engine/model'
import {
  INITIAL_SELECTION_STATE,
  computeSelectionContext,
  formatTerminationLabel,
  nameOf,
  resolveSquareTap,
  useAuthStore,
  useLiveMatchStore,
  usePreferencesStore,
  useSocketStore,
  type BoardOrientation,
  type BoardSelectionState,
} from '@chess12/ui-core'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Alert, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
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
  const premoveEnabled = usePreferencesStore(s => s.premoveEnabled)
  const serverClockOffsetMs = useSocketStore(s => s.serverClockOffsetMs)
  const snapshot = useLiveMatchStore(s => s.snapshot)
  const serverGame = useLiveMatchStore(s => s.serverGame)
  const optimisticGame = useLiveMatchStore(s => s.optimisticGame)
  const clocks = useLiveMatchStore(s => s.clocks)
  const premove = useLiveMatchStore(s => s.premove)
  const ratingDeltas = useLiveMatchStore(s => s.ratingDeltas)
  const rematchDeclined = useLiveMatchStore(s => s.rematchDeclined)
  const displayGame = optimisticGame ?? serverGame

  const [flipped, setFlipped] = useState(false)
  const [selection, setSelection] = useState<BoardSelectionState>(INITIAL_SELECTION_STATE)
  const [summaryOpen, setSummaryOpen] = useState(false)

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
      socket.clearActiveMatch()
      useLiveMatchStore.getState().resetMatch()
    }
  }, [id, socket, router])

  const termination = snapshot?.termination ?? null

  useEffect(() => {
    if (termination) setSummaryOpen(true)
    else setSummaryOpen(false)
  }, [termination])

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
    !termination &&
    displayGame.status.kind === 'active' &&
    displayGame.currentPlayer === myColor,
  )

  const allowPremove = Boolean(premoveEnabled && myColor && !termination && displayGame.status.kind === 'active')

  const ctx = useMemo(
    () => computeSelectionContext(displayGame, selection, canAct, myColor, allowPremove),
    [displayGame, selection, canAct, myColor, allowPremove],
  )

  function commitAction(action: Action) {
    if (!canAct) return
    if (socket.submitAction(action)) {
      setSelection(INITIAL_SELECTION_STATE)
      void adapter.triggerHaptic?.('move')
    }
  }

  function handleSquare(sq: Square) {
    setSelection(prev =>
      resolveSquareTap(
        displayGame,
        prev,
        sq,
        canAct,
        myColor,
        commitAction,
        allowPremove,
        act => useLiveMatchStore.getState().setPremove(act),
      ),
    )
  }

  function confirmResign() {
    if (!id) return
    Alert.alert('Resign Match', 'Are you sure you want to resign?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Resign', style: 'destructive', onPress: () => socket.resign(id) },
    ])
  }

  const topColor: Color = orientation === 'white' ? 'black' : 'white'
  const bottomColor: Color = orientation
  const lastTurn = displayGame.moveHistory[displayGame.moveHistory.length - 1]
  const lastMove = lastTurn ? { from: lastTurn.from, to: lastTurn.to } : null
  const premoveSquares =
    premove && 'destination' in premove && 'pieceId' in premove && displayGame.pieces[premove.pieceId]?.currentSquare
      ? { from: displayGame.pieces[premove.pieceId]!.currentSquare!, to: premove.destination }
      : null
  const claimable = displayGame.status.kind === 'active' ? displayGame.status.claimable : []

  return (
    <View style={styles.screen}>
      <View style={styles.body}>
        {id && snapshot?.pendingDrawOfferBy && snapshot.pendingDrawOfferBy !== myColor && myColor && !termination && (
          <View style={styles.alertRow}>
            <Text style={styles.alertText}>Opponent offered a draw</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable style={styles.acceptBtn} onPress={() => socket.respondDraw(id, true)}>
                <Text style={styles.pillText}>Accept</Text>
              </Pressable>
              <Pressable style={styles.pillBtn} onPress={() => socket.respondDraw(id, false)}>
                <Text style={styles.pillText}>Decline</Text>
              </Pressable>
            </View>
          </View>
        )}

        {id && snapshot?.pendingRematchBy && snapshot.pendingRematchBy !== myColor && myColor && termination && (
          <View style={styles.alertRow}>
            <Text style={styles.alertText}>Opponent wants a rematch</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable style={styles.acceptBtn} onPress={() => socket.respondRematch(id, true)}>
                <Text style={styles.pillText}>Accept</Text>
              </Pressable>
              <Pressable style={styles.pillBtn} onPress={() => socket.respondRematch(id, false)}>
                <Text style={styles.pillText}>Decline</Text>
              </Pressable>
            </View>
          </View>
        )}

        {rematchDeclined && (
          <View style={styles.alertRow}>
            <Text style={styles.alertText}>Rematch declined</Text>
            <Pressable style={styles.pillBtn} onPress={() => useLiveMatchStore.getState().setRematchDeclined(false)}>
              <Text style={styles.pillText}>Dismiss</Text>
            </Pressable>
          </View>
        )}

        <SeatBarRN
          color={topColor}
          game={displayGame}
          player={snapshot?.players[topColor]}
          connected={snapshot?.presence[topColor].connected}
          clocks={clocks}
          serverClockOffsetMs={serverClockOffsetMs}
          termination={termination}
        />

        <MobileBoard
          boardPx={boardPx}
          game={displayGame}
          orientation={orientation}
          selected={ctx.selected?.currentSquare ?? null}
          destinations={ctx.destinations}
          preview={ctx.preview}
          axis={ctx.axis}
          lastMove={lastMove}
          premoveSquares={premoveSquares}
          onSquare={handleSquare}
        />

        <SeatBarRN
          color={bottomColor}
          game={displayGame}
          player={snapshot?.players[bottomColor]}
          connected={snapshot?.presence[bottomColor].connected}
          clocks={clocks}
          serverClockOffsetMs={serverClockOffsetMs}
          termination={termination}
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
          {premove && !termination && (
            <Pressable style={styles.pillBtn} onPress={() => useLiveMatchStore.getState().setPremove(null)}>
              <Text style={styles.pillText}>Clear Premove</Text>
            </Pressable>
          )}
          {id && claimable.map(reason => (
            <Pressable key={reason} style={styles.acceptBtn} onPress={() => socket.claimDraw(id, reason)}>
              <Text style={styles.pillText}>Claim {reason}</Text>
            </Pressable>
          ))}
          {termination && (
            <Pressable style={styles.pillBtn} onPress={() => setSummaryOpen(true)}>
              <Text style={styles.termText}>{formatTerminationLabel(termination)}</Text>
            </Pressable>
          )}
        </View>
      </View>

      {id && (
        <MatchDrawers
          game={displayGame}
          onOfferDraw={() => socket.offerDraw(id)}
          onResign={confirmResign}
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

      <Modal visible={Boolean(selection.riskAction)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Fire Hazard Warning</Text>
            <Text style={styles.modalBody}>
              This square has expiring fire. Moving here will burn the acting piece when fire expires.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                style={[styles.promoBtn, { flex: 1, backgroundColor: '#c93838' }]}
                onPress={() => {
                  const act = selection.riskAction!
                  setSelection(prev => ({ ...prev, riskAction: null }))
                  commitAction(act)
                }}
              >
                <Text style={[styles.pillText, { textAlign: 'center' }]}>Confirm Anyway</Text>
              </Pressable>
              <Pressable
                style={[styles.pillBtn, { flex: 1, alignItems: 'center' }]}
                onPress={() => setSelection(prev => ({ ...prev, riskAction: null }))}
              >
                <Text style={styles.pillText}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(termination && summaryOpen)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{termination ? formatTerminationLabel(termination) : 'Match Over'}</Text>
            {ratingDeltas && snapshot && (
              <View style={{ gap: 6 }}>
                <Text style={styles.modalBody}>
                  White ({snapshot.players.white.displayName}): {ratingDeltas.white.before} → {ratingDeltas.white.after} ({ratingDeltas.white.delta >= 0 ? `+${ratingDeltas.white.delta}` : ratingDeltas.white.delta})
                </Text>
                <Text style={styles.modalBody}>
                  Black ({snapshot.players.black.displayName}): {ratingDeltas.black.before} → {ratingDeltas.black.after} ({ratingDeltas.black.delta >= 0 ? `+${ratingDeltas.black.delta}` : ratingDeltas.black.delta})
                </Text>
              </View>
            )}
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
              {id && myColor && (
                <Pressable style={styles.acceptBtn} onPress={() => socket.offerRematch(id)}>
                  <Text style={styles.pillText}>Rematch</Text>
                </Pressable>
              )}
              {id && (
                <Pressable
                  style={styles.pillBtn}
                  onPress={() => {
                    setSummaryOpen(false)
                    router.push(`/replay/${id}`)
                  }}
                >
                  <Text style={styles.pillText}>Replay</Text>
                </Pressable>
              )}
              <Pressable style={styles.pillBtn} onPress={() => setSummaryOpen(false)}>
                <Text style={styles.pillText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#121418' },
  body: { padding: 10, gap: 8, alignItems: 'center' },
  alertRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#1f2622',
    borderWidth: 1,
    borderColor: '#4e9f76',
  },
  alertText: { color: '#edeae1', fontSize: 13, fontWeight: '600' },
  acceptBtn: { minHeight: 36, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#4e9f76', justifyContent: 'center' },
  quickRow: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  pillBtn: { minHeight: 38, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#252a33', justifyContent: 'center' },
  pillText: { color: '#edeae1', fontSize: 13, fontWeight: '600' },
  termText: { color: '#d99a2b', fontSize: 13.5, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.68)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalCard: { backgroundColor: '#191c22', borderWidth: 1, borderColor: '#2d323b', borderRadius: 12, padding: 20, gap: 14, width: '100%', maxWidth: 360 },
  modalTitle: { color: '#edeae1', fontSize: 17, fontWeight: '700' },
  modalBody: { color: '#8d939e', fontSize: 13.5 },
  promoBtn: { minHeight: 44, paddingHorizontal: 16, borderRadius: 8, backgroundColor: '#4e9f76', justifyContent: 'center' },
})
