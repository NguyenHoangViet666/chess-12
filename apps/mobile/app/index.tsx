import { TIME_CONTROL_PRESETS, type TimeControlPreset } from '@chess12/protocol'
import { useAuthStore } from '@chess12/ui-core'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useMobileClient } from '../src/context/MobileClientContext.js'

const PRESETS: Array<Exclude<TimeControlPreset, 'custom'>> = [
  'bullet_2_1',
  'blitz_3_2',
  'blitz_5_3',
  'rapid_10_5',
  'rapid_15_10',
  'classical_30_15',
]

export default function HomeScreen() {
  const { api, socket } = useMobileClient()
  const user = useAuthStore(s => s.user)
  const router = useRouter()
  const [roomCode, setRoomCode] = useState('')
  const [creating, setCreating] = useState(false)

  async function startQueue(preset: Exclude<TimeControlPreset, 'custom'>) {
    await socket.connect()
    socket.joinQueue(preset, true)
    router.push({ pathname: '/queue', params: { preset } })
  }

  async function createCustomRoom() {
    setCreating(true)
    try {
      await api.ensureGuestSession()
      const room = await api.createRoom({ preset: 'rapid_10_5', visibility: 'public_lobby', rated: false })
      router.push(`/join/${room.roomCode}`)
    } finally {
      setCreating(false)
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Cross-Play Quick Match</Text>
        <Text style={styles.sub}>
          Signed in as {user?.displayName ?? 'Guest'} {user?.elo ? `(${user.elo} Elo)` : ''}
        </Text>
        <View style={styles.grid}>
          {PRESETS.map(p => (
            <Pressable key={p} style={styles.presetBtn} onPress={() => void startQueue(p)}>
              <Text style={styles.presetLabel}>{TIME_CONTROL_PRESETS[p].label}</Text>
              <Text style={styles.presetPool}>{TIME_CONTROL_PRESETS[p].pool.toUpperCase()}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Custom Room</Text>
        <Pressable style={styles.primaryBtn} disabled={creating} onPress={() => void createCustomRoom()}>
          <Text style={styles.primaryBtnText}>{creating ? 'Creating...' : 'Create Rapid 10+5 Room'}</Text>
        </Pressable>
        <View style={styles.joinRow}>
          <TextInput
            style={styles.input}
            placeholder="8-char code (e.g. 94K7M2QP)"
            placeholderTextColor="#6b7280"
            value={roomCode}
            autoCapitalize="characters"
            onChangeText={setRoomCode}
          />
          <Pressable
            style={styles.secondaryBtn}
            onPress={() => {
              const clean = roomCode.trim().toUpperCase().replace(/[^0-9A-Z]/g, '')
              if (clean.length === 8) router.push(`/join/${clean}`)
            }}
          >
            <Text style={styles.secondaryBtnText}>Join</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.navRow}>
        <Pressable style={styles.navBtn} onPress={() => router.push('/history')}>
          <Text style={styles.secondaryBtnText}>History</Text>
        </Pressable>
        <Pressable style={styles.navBtn} onPress={() => router.push('/leaderboard')}>
          <Text style={styles.secondaryBtnText}>Leaderboard</Text>
        </Pressable>
        <Pressable style={styles.navBtn} onPress={() => router.push('/settings')}>
          <Text style={styles.secondaryBtnText}>Settings</Text>
        </Pressable>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16 },
  card: { backgroundColor: '#171b22', borderWidth: 1, borderColor: '#262c38', borderRadius: 14, padding: 16, gap: 12 },
  title: { color: '#f8fafc', fontSize: 16, fontWeight: '700' },
  sub: { color: '#9ca3af', fontSize: 13 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  presetBtn: { width: '48%', backgroundColor: '#202632', borderWidth: 1, borderColor: '#2e3646', borderRadius: 10, padding: 12, minHeight: 58 },
  presetLabel: { color: '#f8fafc', fontSize: 14, fontWeight: '700' },
  presetPool: { color: '#9ca3af', fontSize: 11, marginTop: 2 },
  primaryBtn: { minHeight: 46, borderRadius: 10, backgroundColor: '#3b82f6', alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  joinRow: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, minHeight: 44, backgroundColor: '#12151c', borderWidth: 1, borderColor: '#2e3646', borderRadius: 9, paddingHorizontal: 12, color: '#f8fafc' },
  secondaryBtn: { minHeight: 44, paddingHorizontal: 18, borderRadius: 9, backgroundColor: '#242b37', alignItems: 'center', justifyContent: 'center' },
  secondaryBtnText: { color: '#f8fafc', fontSize: 13.5, fontWeight: '600' },
  navRow: { flexDirection: 'row', gap: 10 },
  navBtn: { flex: 1, minHeight: 44, borderRadius: 10, backgroundColor: '#171b22', borderWidth: 1, borderColor: '#262c38', alignItems: 'center', justifyContent: 'center' },
})
