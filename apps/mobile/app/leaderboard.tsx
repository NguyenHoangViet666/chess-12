import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useMobileClient } from '../src/context/MobileClientContext.js'

export default function LeaderboardScreen() {
  const { api } = useMobileClient()
  const [entries, setEntries] = useState<Array<{ userId: string; displayName: string; elo: number; gamesPlayed: number; provisional: boolean }>>([])

  useEffect(() => {
    void api.getLeaderboard('rapid').then(r => setEntries(r.entries as typeof entries)).catch(() => undefined)
  }, [api])

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {entries.map((entry, idx) => (
        <View key={entry.userId} style={styles.row}>
          <Text style={styles.rank}>#{idx + 1}</Text>
          <Text style={styles.name}>{entry.displayName}</Text>
          <Text style={styles.elo}>{entry.elo}{entry.provisional ? '?' : ''}</Text>
        </View>
      ))}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#171b22', borderRadius: 10, padding: 14, gap: 12 },
  rank: { color: '#9ca3af', fontWeight: '700', width: 32 },
  name: { color: '#f8fafc', fontWeight: '600', flex: 1 },
  elo: { color: '#60a5fa', fontWeight: '700' },
})
