import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useMobileClient } from '../src/context/MobileClientContext.js'

export default function HistoryScreen() {
  const { api } = useMobileClient()
  const [matches, setMatches] = useState<Array<{ matchId: string; status: string; result: string | null; totalPlies: number }>>([])

  useEffect(() => {
    void api.ensureGuestSession().then(() => api.getMyMatches()).then(r => setMatches(r.matches as typeof matches)).catch(() => undefined)
  }, [api])

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {matches.length === 0 ? (
        <Text style={styles.muted}>No matches recorded yet.</Text>
      ) : (
        matches.map(m => (
          <View key={m.matchId} style={styles.row}>
            <Text style={styles.title}>{m.matchId.slice(0, 8)} · {m.status}</Text>
            <Text style={styles.muted}>{m.result ?? 'active'} · {m.totalPlies} plies</Text>
          </View>
        ))
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 10 },
  row: { backgroundColor: '#171b22', borderWidth: 1, borderColor: '#262c38', borderRadius: 10, padding: 14, gap: 4 },
  title: { color: '#f8fafc', fontSize: 14, fontWeight: '700' },
  muted: { color: '#9ca3af', fontSize: 13 },
})
