import type { Color, GameState } from '@chess12/engine/model'
import type { ClockSnapshot, MatchTermination, PlayerSummary } from '@chess12/protocol'
import { formatClockMs } from '@chess12/ui-core'
import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'

export function SeatBarRN({
  color,
  game,
  player,
  connected = true,
  clocks,
  serverClockOffsetMs = 0,
  termination,
}: {
  color: Color
  game: GameState
  player?: PlayerSummary
  connected?: boolean
  clocks?: ClockSnapshot | null
  serverClockOffsetMs?: number
  termination?: MatchTermination | null
}) {
  const [nowMs, setNowMs] = useState(Date.now())
  const isTurn = !termination && game.status.kind === 'active' && game.currentPlayer === color

  useEffect(() => {
    if (!isTurn) return
    const timer = setInterval(() => setNowMs(Date.now()), 200)
    return () => clearInterval(timer)
  }, [isTurn])

  let remainingMs = clocks ? (color === 'white' ? clocks.whiteMs : clocks.blackMs) : 600_000
  if (clocks && !termination && clocks.activeColor === color && clocks.firstMoveDeadlineEpochMs === null) {
    const elapsed = Math.max(0, nowMs + serverClockOffsetMs - clocks.serverEpochMs)
    remainingMs = Math.max(0, remainingMs - elapsed)
  }

  return (
    <View style={[styles.bar, isTurn && styles.activeBar]}>
      <View style={styles.identity}>
        <View style={[styles.dot, { backgroundColor: connected ? '#34d399' : '#f59e0b' }]} />
        <Text style={styles.name} numberOfLines={1}>
          {player?.displayName ?? (color === 'white' ? 'White' : 'Black')}
          {player ? ` (${player.elo}${player.provisional ? '?' : ''})` : ''}
        </Text>
      </View>
      <Text style={[styles.clock, isTurn && styles.activeClock]}>
        {formatClockMs(remainingMs)}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#171b22',
    borderWidth: 1,
    borderColor: '#262c38',
  },
  activeBar: {
    borderColor: '#3b82f6',
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  name: {
    color: '#e5e7eb',
    fontSize: 14,
    fontWeight: '600',
  },
  clock: {
    color: '#9ca3af',
    fontSize: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  activeClock: {
    color: '#f8fafc',
  },
})
