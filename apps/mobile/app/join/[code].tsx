import type { RoomSummary } from '@chess12/ui-core'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useMobileClient } from '../../src/context/MobileClientContext.js'

export default function JoinRoomScreen() {
  const { code } = useLocalSearchParams<{ code: string }>()
  const { api } = useMobileClient()
  const router = useRouter()

  const [room, setRoom] = useState<RoomSummary | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!code) return
    void api.getRoom(code).then(setRoom).catch((err: unknown) => setError(err instanceof Error ? err.message : 'Room not found'))
  }, [api, code])

  async function join(asSpectator: boolean) {
    if (!code) return
    try {
      await api.ensureGuestSession()
      const res = await api.joinRoom(code, asSpectator)
      router.replace(`/match/${res.matchId}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join room')
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Room: {code?.toUpperCase()}</Text>
      {error && <Text style={styles.error}>{error}</Text>}
      {room && (
        <>
          <Text style={styles.sub}>Host: {room.hostDisplayName} · {room.preset}</Text>
          <Pressable style={styles.primaryBtn} onPress={() => void join(false)}>
            <Text style={styles.primaryText}>{room.status === 'matched' ? 'Enter Match' : 'Join & Play'}</Text>
          </Pressable>
          {room.allowSpectators && room.status === 'matched' && (
            <Pressable style={styles.secondaryBtn} onPress={() => void join(true)}>
              <Text style={styles.primaryText}>Spectate</Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, gap: 14, justifyContent: 'center' },
  title: { color: '#f8fafc', fontSize: 22, fontWeight: '700' },
  sub: { color: '#9ca3af', fontSize: 14 },
  error: { color: '#f87171', fontSize: 14 },
  primaryBtn: { minHeight: 48, borderRadius: 10, backgroundColor: '#3b82f6', alignItems: 'center', justifyContent: 'center' },
  secondaryBtn: { minHeight: 46, borderRadius: 10, backgroundColor: '#242b37', alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '700' },
})
