import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native'
import { useMobileClient } from '../src/context/MobileClientContext.js'

interface EnrichedHistoryItem {
  matchId: string
  status: string
  result: string | null
  totalPlies: number
  myColor?: 'white' | 'black'
  opponent?: { displayName: string }
  eloDelta?: number | null
}

export default function HistoryScreen() {
  const { api } = useMobileClient()
  const router = useRouter()
  const [matches, setMatches] = useState<EnrichedHistoryItem[]>([])

  useEffect(() => {
    void api.ensureGuestSession()
      .then(() => api.getMyMatches())
      .then(r => setMatches(r.matches as EnrichedHistoryItem[]))
      .catch(() => undefined)
  }, [api])

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {matches.length === 0 ? (
        <Text style={styles.muted}>No matches recorded yet.</Text>
      ) : (
        matches.map(m => (
          <Pressable key={m.matchId} style={styles.row} onPress={() => router.push(`/replay/${m.matchId}`)}>
            <Text style={styles.title}>
              {m.opponent ? `vs ${m.opponent.displayName}` : m.matchId.slice(0, 8)} · {m.myColor ?? m.status}
            </Text>
            <Text style={styles.muted}>
              {m.result ?? 'active'} · {m.totalPlies} plies
              {m.eloDelta != null ? ` · ${m.eloDelta >= 0 ? `+${m.eloDelta}` : m.eloDelta} Elo` : ''} · Tap for Replay
            </Text>
          </Pressable>
        ))
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 10 },
  row: { backgroundColor: '#191c22', borderWidth: 1, borderColor: '#2d323b', borderRadius: 10, padding: 14, gap: 4 },
  title: { color: '#edeae1', fontSize: 14, fontWeight: '700' },
  muted: { color: '#8d939e', fontSize: 13 },
})
