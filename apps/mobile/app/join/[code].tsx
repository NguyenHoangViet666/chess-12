import type { RoomSummary } from '@chess12/ui-core'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useMobileClient } from '../../src/context/MobileClientContext.js'

export default function JoinRoomScreen() {
  const { code } = useLocalSearchParams<{ code: string }>()
  const { api } = useMobileClient()
  const router = useRouter()

  const [room, setRoom] = useState<RoomSummary | null>(null)
  const [password, setPassword] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!code) return
    void api.getRoom(code)
      .then(res => {
        setRoom(res)
        if (res.visibility === 'password') setNeedsPassword(true)
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Room not found'))
  }, [api, code])

  async function join(asSpectator: boolean) {
    if (!code) return
    setError(null)
    try {
      await api.ensureGuestSession()
      const res = await api.joinRoom(code, asSpectator, password || undefined)
      router.replace(`/match/${res.matchId}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to join room'
      if (msg.toLowerCase().includes('password')) setNeedsPassword(true)
      setError(msg)
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Room: {code?.toUpperCase()}</Text>
      {error && <Text style={styles.error}>{error}</Text>}
      {room && (
        <>
          <Text style={styles.sub}>
            Host: {room.hostDisplayName} · {room.preset} · {room.visibility}
          </Text>
          {needsPassword && (
            <TextInput
              style={styles.input}
              placeholder="Room password"
              placeholderTextColor="#7a8494"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />
          )}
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
  title: { color: '#edeae1', fontSize: 22, fontWeight: '700' },
  sub: { color: '#8d939e', fontSize: 14 },
  error: { color: '#eb7070', fontSize: 14 },
  input: { minHeight: 46, backgroundColor: '#191c22', borderWidth: 1, borderColor: '#3c434d', borderRadius: 8, paddingHorizontal: 14, color: '#edeae1' },
  primaryBtn: { minHeight: 48, borderRadius: 8, backgroundColor: '#4e9f76', alignItems: 'center', justifyContent: 'center' },
  secondaryBtn: { minHeight: 46, borderRadius: 8, backgroundColor: '#252a33', alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '700' },
})
