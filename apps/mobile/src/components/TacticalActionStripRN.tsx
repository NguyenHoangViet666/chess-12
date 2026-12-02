import type {
  Action,
  CastleAction,
  DragonAction,
  DragonFireTiming,
  GameState,
  Piece,
  ResurrectionAction,
} from '@chess12/engine/model'
import { timingLabels } from '@chess12/ui-core'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

export function TacticalActionStripRN({
  game,
  selected,
  allActions,
  timing,
  pending,
  onChangeTiming,
  onConfirmPending,
  onCancelPending,
  onTriggerAction,
}: {
  game: GameState
  selected?: Piece
  allActions: readonly Action[]
  timing: DragonFireTiming
  pending: DragonAction | null
  onChangeTiming: (timing: DragonFireTiming) => void
  onConfirmPending: (action: DragonAction) => void
  onCancelPending: () => void
  onTriggerAction: (action: Action) => void
}) {
  const castles = allActions.filter((a): a is CastleAction => a.kind === 'castle')
  const revives = allActions.filter(
    (a): a is ResurrectionAction => a.kind === 'resurrect' && a.necromancerId === selected?.id,
  )

  return (
    <View style={styles.strip}>
      {selected?.type === 'dragon' ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {(['none', 'before', 'after'] as const).map(t => (
            <Pressable
              key={t}
              style={[styles.btn, timing === t && styles.activeBtn]}
              onPress={() => onChangeTiming(t)}
            >
              <Text style={styles.btnText}>{timingLabels[t]}</Text>
            </Pressable>
          ))}
          {pending && (
            <>
              <Pressable style={[styles.btn, styles.confirmBtn]} onPress={() => onConfirmPending(pending)}>
                <Text style={styles.btnText}>Ignite Fire</Text>
              </Pressable>
              <Pressable style={styles.btn} onPress={onCancelPending}>
                <Text style={styles.btnText}>Cancel</Text>
              </Pressable>
            </>
          )}
        </ScrollView>
      ) : revives.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {revives.map(act => (
            <Pressable
              key={act.revivedPieceId}
              style={[styles.btn, styles.confirmBtn]}
              onPress={() => onTriggerAction(act)}
            >
              <Text style={styles.btnText}>Revive {game.pieces[act.revivedPieceId]?.type ?? act.revivedPieceId}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : castles.length > 0 && selected?.type === 'king' ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {castles.map(c => (
            <Pressable key={c.side} style={styles.btn} onPress={() => onTriggerAction(c)}>
              <Text style={styles.btnText}>{c.side === 'kingSide' ? 'Castle O-O' : 'Castle O-O-O'}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : (
        <Text style={styles.idleText}>Tap a piece to move, ignite Dragon fire, or resurrect.</Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  strip: {
    minHeight: 54,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#171b22',
    borderWidth: 1,
    borderColor: '#262c38',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  btn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: '#242b37',
    justifyContent: 'center',
    alignItems: 'center',
  },
  activeBtn: {
    backgroundColor: '#2563eb',
  },
  confirmBtn: {
    backgroundColor: '#ea580c',
  },
  btnText: {
    color: '#f8fafc',
    fontSize: 13,
    fontWeight: '600',
  },
  idleText: {
    color: '#9ca3af',
    fontSize: 13,
  },
})
