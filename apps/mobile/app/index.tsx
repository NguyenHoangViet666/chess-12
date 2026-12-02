import { TIME_CONTROL_PRESETS, type TimeControlPreset } from '@chess12/protocol'
import { useAuthStore } from '@chess12/ui-core'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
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

  const isGuest = !user || user.accountType === 'guest'
  const [rated, setRated] = useState(false)
  const [roomCode, setRoomCode] = useState('')
  const [creating, setCreating] = useState(false)
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null)

  useEffect(() => {
    if (isGuest) setRated(false)
  }, [isGuest])

  useEffect(() => {
    if (!user) return
    void api.getActiveMatch()
      .then(res => setActiveMatchId(res.activeMatchId))
      .catch(() => undefined)
  }, [api, user])

  async function startQueue(preset: Exclude<TimeControlPreset, 'custom'>) {
    await socket.connect()
    const effectiveRated = isGuest ? false : rated
    socket.joinQueue(preset, effectiveRated)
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
      {activeMatchId && (
        <View style={styles.rejoinCard}>
          <Text style={styles.rejoinText}>Active match in progress</Text>
          <Pressable style={styles.primaryBtn} onPress={() => router.push(`/match/${activeMatchId}`)}>
            <Text style={styles.primaryBtnText}>Resume Match</Text>
          </Pressable>
        </View>
      )}

      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>Cross-Play Quick Match</Text>
          <View style={styles.ratedRow}>
            <Text style={styles.sub}>Rated</Text>
            <Switch value={!isGuest && rated} disabled={isGuest} onValueChange={setRated} />
          </View>
        </View>
        <Text style={styles.sub}>
          {user?.displayName ?? 'Guest'} {user?.elo ? `· ${user.elo} Elo` : ''}
          {isGuest ? ' · Casual only (Sign in for Rated)' : ''}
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
            placeholderTextColor="#7a8494"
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
        <Pressable style={styles.navBtn} onPress={() => router.push('/friends')}>
          <Text style={styles.secondaryBtnText}>Friends</Text>
        </Pressable>
        <Pressable style={styles.navBtn} onPress={() => router.push('/history')}>
          <Text style={styles.secondaryBtnText}>History</Text>
        </Pressable>
        <Pressable style={styles.navBtn} onPress={() => router.push('/leaderboard')}>
          <Text style={styles.secondaryBtnText}>Ranks</Text>
        </Pressable>
      </View>

      <View style={styles.navRow}>
        <Pressable style={styles.navBtn} onPress={() => router.push('/auth')}>
          <Text style={styles.secondaryBtnText}>{isGuest ? 'Sign In / Join' : 'Switch Account'}</Text>
        </Pressable>
        <Pressable style={styles.navBtn} onPress={() => router.push('/settings')}>
          <Text style={styles.secondaryBtnText}>Settings</Text>
        </Pressable>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  rejoinCard: { backgroundColor: '#1e2724', borderWidth: 1, borderColor: '#4e9f76', borderRadius: 12, padding: 14, gap: 10 },
  rejoinText: { color: '#79c29c', fontSize: 14, fontWeight: '700' },
  card: { backgroundColor: '#191c22', borderWidth: 1, borderColor: '#2d323b', borderRadius: 12, padding: 16, gap: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ratedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { color: '#edeae1', fontSize: 16, fontWeight: '700' },
  sub: { color: '#8d939e', fontSize: 13 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  presetBtn: { width: '48%', backgroundColor: '#1f232b', borderWidth: 1, borderColor: '#3c434d', borderRadius: 8, padding: 12, minHeight: 58 },
  presetLabel: { color: '#edeae1', fontSize: 14, fontWeight: '700' },
  presetPool: { color: '#8d939e', fontSize: 11, marginTop: 2 },
  primaryBtn: { minHeight: 46, borderRadius: 8, backgroundColor: '#4e9f76', alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  joinRow: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, minHeight: 44, backgroundColor: '#121418', borderWidth: 1, borderColor: '#3c434d', borderRadius: 8, paddingHorizontal: 12, color: '#edeae1' },
  secondaryBtn: { minHeight: 44, paddingHorizontal: 18, borderRadius: 8, backgroundColor: '#252a33', alignItems: 'center', justifyContent: 'center' },
  secondaryBtnText: { color: '#edeae1', fontSize: 13.5, fontWeight: '600' },
  navRow: { flexDirection: 'row', gap: 10 },
  navBtn: { flex: 1, minHeight: 44, borderRadius: 8, backgroundColor: '#191c22', borderWidth: 1, borderColor: '#2d323b', alignItems: 'center', justifyContent: 'center' },
})
