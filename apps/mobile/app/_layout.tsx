import { ChessApiClient, MatchSocketClient } from '@chess12/ui-core'
import { Stack, useRouter } from 'expo-router'
import { useEffect, useMemo } from 'react'
import { Linking } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { MobileClientContext } from '../src/context/MobileClientContext.js'
import { parseMobileDeepLink } from '../src/hooks/boardGestureMath.js'
import { createMobileAdapter } from '../src/platform/mobileAdapter.js'

export default function RootLayout() {
  const router = useRouter()

  const services = useMemo(() => {
    const adapter = createMobileAdapter()
    const api = new ChessApiClient(adapter)
    const socket = new MatchSocketClient(adapter, api)
    return { adapter, api, socket }
  }, [])

  useEffect(() => {
    void services.api.ensureGuestSession().catch(() => undefined)

    const handleUrl = (rawUrl: string) => {
      const parsed = parseMobileDeepLink(rawUrl)
      if (!parsed) return
      if (parsed.kind === 'join') {
        router.push(`/join/${parsed.code}`)
      } else {
        router.push(`/match/${parsed.matchId}`)
      }
    }

    void Linking.getInitialURL().then(url => {
      if (url) handleUrl(url)
    })

    const sub = Linking.addEventListener('url', event => handleUrl(event.url))
    return () => {
      sub.remove()
      services.socket.disconnect()
    }
  }, [services, router])

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <MobileClientContext.Provider value={services}>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: '#12151c' },
              headerTintColor: '#f8fafc',
              contentStyle: { backgroundColor: '#0f1115' },
            }}
          >
            <Stack.Screen name="index" options={{ title: '12×12 Chess' }} />
            <Stack.Screen name="queue" options={{ title: 'Matchmaking' }} />
            <Stack.Screen name="join/[code]" options={{ title: 'Join Room' }} />
            <Stack.Screen name="match/[id]" options={{ title: 'Live Match' }} />
            <Stack.Screen name="history" options={{ title: 'History' }} />
            <Stack.Screen name="leaderboard" options={{ title: 'Leaderboard' }} />
            <Stack.Screen name="settings" options={{ title: 'Settings' }} />
          </Stack>
        </MobileClientContext.Provider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
