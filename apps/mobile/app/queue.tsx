import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useMobileClient } from '../src/context/MobileClientContext.js'

export default function QueueScreen() {
  const { preset } = useLocalSearchParams<{ preset?: string }>()
  const { socket } = useMobileClient()
  const router = useRouter()

  useEffect(() => {
    return socket.onMatchFound(matchId => {
      router.replace(`/match/${matchId}`)
    })
  }, [socket, router])

  return (
    <View style={styles.box}>
      <Text style={styles.title}>Finding Opponent...</Text>
      <Text style={styles.sub}>Pool: {preset ?? 'rapid_10_5'} (Cross-Play)</Text>
      <Pressable
        style={styles.cancelBtn}
        onPress={() => {
          socket.leaveQueue()
          router.back()
        }}
      >
        <Text style={styles.cancelText}>Cancel Queue</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  box: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  title: { color: '#f8fafc', fontSize: 20, fontWeight: '700' },
  sub: { color: '#9ca3af', fontSize: 14 },
  cancelBtn: { minHeight: 46, paddingHorizontal: 24, borderRadius: 10, backgroundColor: '#242b37', justifyContent: 'center' },
  cancelText: { color: '#f8fafc', fontSize: 14, fontWeight: '600' },
})
