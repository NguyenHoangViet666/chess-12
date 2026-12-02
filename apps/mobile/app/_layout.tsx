import {
  ChessApiClient,
  MatchSocketClient,
  usePreferencesStore,
  type BoardThemeId,
  type VfxTier,
} from '@chess12/ui-core'
import NetInfo from '@react-native-community/netinfo'
import * as Notifications from 'expo-notifications'
import { Stack, useRouter } from 'expo-router'
import { useEffect, useMemo } from 'react'
import { AppState, Linking, Platform } from 'react-native'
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
    let active = true
    void (async () => {
      const prefs = usePreferencesStore.getState()
      const [bt, vt, snd, pm] = await Promise.all([
        services.adapter.getPref('boardTheme'),
        services.adapter.getPref('vfxTier'),
        services.adapter.getPref('soundEnabled'),
        services.adapter.getPref('premoveEnabled'),
      ])
      if (!active) return
      if (bt === 'slate' || bt === 'walnut' || bt === 'obsidian' || bt === 'jade') {
        prefs.setBoardTheme(bt as BoardThemeId)
      }
      if (vt === 'full' || vt === 'reduced' || vt === 'minimal') {
        prefs.setVfxTier(vt as VfxTier)
      }
      if (snd === 'true' || snd === 'false') prefs.setSoundEnabled(snd === 'true')
      if (pm === 'true' || pm === 'false') prefs.setPremoveEnabled(pm === 'true')

      try {
        await services.api.ensureGuestSession()
        const perm = await Notifications.getPermissionsAsync()
        if (perm.status === 'granted') {
          const token = await Notifications.getDevicePushTokenAsync()
          if (typeof token.data === 'string' && token.data.length >= 8) {
            await services.api.registerPushToken({
              provider: Platform.OS === 'ios' ? 'apns' : 'fcm',
              tokenOrEndpoint: token.data,
            })
          }
        }
      } catch {
        // Ignore offline startup or simulator push errors
      }
    })()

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

    const linkSub = Linking.addEventListener('url', event => handleUrl(event.url))
    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void services.socket.connect().then(() => services.socket.requestSync()).catch(() => undefined)
      }
    })
    const netUnsub = NetInfo.addEventListener(state => {
      if (state.isConnected) {
        void services.socket.connect().then(() => services.socket.requestSync()).catch(() => undefined)
      }
    })

    return () => {
      active = false
      linkSub.remove()
      appStateSub.remove()
      netUnsub()
      services.socket.disconnect()
    }
  }, [services, router])

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <MobileClientContext.Provider value={services}>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: '#121418' },
              headerTintColor: '#edeae1',
              contentStyle: { backgroundColor: '#121418' },
            }}
          >
            <Stack.Screen name="index" options={{ title: '12×12 Chess' }} />
            <Stack.Screen name="queue" options={{ title: 'Matchmaking' }} />
            <Stack.Screen name="join/[code]" options={{ title: 'Join Room' }} />
            <Stack.Screen name="match/[id]" options={{ title: 'Live Match' }} />
            <Stack.Screen name="replay/[id]" options={{ title: 'Match Replay' }} />
            <Stack.Screen name="history" options={{ title: 'History' }} />
            <Stack.Screen name="leaderboard" options={{ title: 'Leaderboard' }} />
            <Stack.Screen name="friends" options={{ title: 'Friends & Invites' }} />
            <Stack.Screen name="auth" options={{ title: 'Sign In / Register' }} />
            <Stack.Screen name="settings" options={{ title: 'Settings' }} />
          </Stack>
        </MobileClientContext.Provider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
