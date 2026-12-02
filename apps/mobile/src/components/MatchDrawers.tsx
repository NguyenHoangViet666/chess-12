import { remainingResurrections, type GameState } from '@chess12/engine/model'
import { groupPairedTurns } from '@chess12/ui-core'
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet'
import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

export function MatchDrawers({
  game,
  onResign,
  onOfferDraw,
}: {
  game: GameState
  onResign: () => void
  onOfferDraw: () => void
}) {
  const snapPoints = useMemo(() => ['14%', '52%'], [])
  const [tab, setTab] = useState<'moves' | 'graveyard' | 'actions'>('moves')
  const pairs = useMemo(() => groupPairedTurns(game.moveHistory), [game.moveHistory])

  return (
    <BottomSheet index={0} snapPoints={snapPoints} backgroundStyle={styles.sheetBg} handleIndicatorStyle={styles.handle}>
      <View style={styles.tabRow}>
        {(['moves', 'graveyard', 'actions'] as const).map(k => (
          <Pressable key={k} style={[styles.tabBtn, tab === k && styles.tabActive]} onPress={() => setTab(k)}>
            <Text style={styles.tabText}>{k.toUpperCase()}</Text>
          </Pressable>
        ))}
      </View>

      <BottomSheetScrollView contentContainerStyle={styles.body}>
        {tab === 'moves' && (
          pairs.length === 0 ? (
            <Text style={styles.muted}>No moves played yet.</Text>
          ) : (
            pairs.map(p => (
              <Text key={p.fullMoveNumber} style={styles.moveLine}>
                {p.fullMoveNumber}. {p.white?.turn.description ?? '...'}  {p.black?.turn.description ?? ''}
              </Text>
            ))
          )
        )}

        {tab === 'graveyard' && (
          <View style={{ gap: 8 }}>
            <Text style={styles.sectionTitle}>Captured White ({game.graveyard.white.length})</Text>
            <Text style={styles.muted}>
              Necromancer Queen quota left: {remainingResurrections(game, 'white', 'queen')} · Pawn quota left: {remainingResurrections(game, 'white', 'pawn')}
            </Text>
            <Text style={styles.sectionTitle}>Captured Black ({game.graveyard.black.length})</Text>
            <Text style={styles.muted}>
              Necromancer Queen quota left: {remainingResurrections(game, 'black', 'queen')} · Pawn quota left: {remainingResurrections(game, 'black', 'pawn')}
            </Text>
          </View>
        )}

        {tab === 'actions' && (
          <View style={styles.actionRow}>
            <Pressable style={styles.actionBtn} onPress={onOfferDraw}>
              <Text style={styles.actionText}>Offer Draw</Text>
            </Pressable>
            <Pressable style={[styles.actionBtn, styles.dangerBtn]} onPress={onResign}>
              <Text style={styles.actionText}>Resign</Text>
            </Pressable>
          </View>
        )}
      </BottomSheetScrollView>
    </BottomSheet>
  )
}

const styles = StyleSheet.create({
  sheetBg: { backgroundColor: '#151921', borderTopWidth: 1, borderColor: '#262c38' },
  handle: { backgroundColor: '#4b5563' },
  tabRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 8 },
  tabBtn: { flex: 1, minHeight: 38, borderRadius: 8, backgroundColor: '#1e2430', justifyContent: 'center', alignItems: 'center' },
  tabActive: { backgroundColor: '#2563eb' },
  tabText: { color: '#e5e7eb', fontSize: 12, fontWeight: '700' },
  body: { padding: 14, gap: 6 },
  sectionTitle: { color: '#f3f4f6', fontSize: 13.5, fontWeight: '700' },
  moveLine: { color: '#d1d5db', fontSize: 13 },
  muted: { color: '#9ca3af', fontSize: 13 },
  actionRow: { flexDirection: 'row', gap: 10 },
  actionBtn: { flex: 1, minHeight: 44, borderRadius: 10, backgroundColor: '#2563eb', justifyContent: 'center', alignItems: 'center' },
  dangerBtn: { backgroundColor: '#b91c1c' },
  actionText: { color: '#fff', fontSize: 14, fontWeight: '700' },
})
