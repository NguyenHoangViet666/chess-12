import type { PlatformAdapter } from '@chess12/ui-core'
import * as Haptics from 'expo-haptics'
import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { Linking, Platform } from 'react-native'

const REFRESH_KEY = 'chess12_mobile_refresh_token'
const DEVICE_KEY = 'chess12_mobile_device_id'
const PREF_PREFIX = 'chess12_pref_'

const memoryPrefs = new Map<string, string>()

export function createMobileAdapter(opts?: { apiBaseUrl?: string; wsBaseUrl?: string }): PlatformAdapter {
  const defaultHost = Platform.OS === 'android' ? 'http://10.0.2.2:3001' : 'http://127.0.0.1:3001'
  const defaultOrigin = process.env.EXPO_PUBLIC_API_URL ?? defaultHost
  const apiBaseUrl = opts?.apiBaseUrl ?? defaultOrigin
  const wsBaseUrl = opts?.wsBaseUrl ?? (process.env.EXPO_PUBLIC_WS_URL ?? apiBaseUrl)

  return {
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    clientVersion: '0.1.0-mobile',
    apiBaseUrl,
    wsBaseUrl,
    async getRefreshToken() {
      try {
        return await SecureStore.getItemAsync(REFRESH_KEY)
      } catch {
        return null
      }
    },
    async setRefreshToken(token) {
      try {
        if (token === null) await SecureStore.deleteItemAsync(REFRESH_KEY)
        else await SecureStore.setItemAsync(REFRESH_KEY, token)
      } catch {
        // SecureStore unavailable in headless test
      }
    },
    async getOrCreateDeviceId() {
      try {
        const existing = await SecureStore.getItemAsync(DEVICE_KEY)
        if (existing) return existing
        const created = `${Platform.OS}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
        await SecureStore.setItemAsync(DEVICE_KEY, created)
        return created
      } catch {
        return `${Platform.OS}-fallback-${Date.now().toString(36)}`
      }
    },
    async getPref(key) {
      try {
        const val = await SecureStore.getItemAsync(`${PREF_PREFIX}${key}`)
        return val ?? memoryPrefs.get(key) ?? null
      } catch {
        return memoryPrefs.get(key) ?? null
      }
    },
    async setPref(key, value) {
      if (value === null) memoryPrefs.delete(key)
      else memoryPrefs.set(key, value)
      try {
        if (value === null) await SecureStore.deleteItemAsync(`${PREF_PREFIX}${key}`)
        else await SecureStore.setItemAsync(`${PREF_PREFIX}${key}`, value)
      } catch {
        // ignore in fallback
      }
    },
    async notifyTurn(title, body) {
      try {
        await Notifications.scheduleNotificationAsync({
          content: { title, body },
          trigger: null,
        })
      } catch {
        // ignore if notification permissions not granted
      }
    },
    async triggerHaptic(kind) {
      try {
        if (kind === 'check' || kind === 'fire') {
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
        } else {
          await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
        }
      } catch {
        // ignore
      }
    },
    async openExternalUrl(url) {
      await Linking.openURL(url)
    },
  }
}
