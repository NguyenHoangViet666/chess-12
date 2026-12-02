import type { PlatformAdapter } from '@chess12/ui-core'

const DEVICE_ID_KEY = 'chess12.web.deviceId'
const PREF_PREFIX = 'chess12.pref.'

function randomDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `web-${crypto.randomUUID()}`
  }
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function createWebAdapter(): PlatformAdapter {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {}
  const apiBaseUrl = env.VITE_API_BASE_URL ?? ''
  const wsBaseUrl = env.VITE_WS_BASE_URL ?? window.location.origin

  return {
    platform: 'web',
    clientVersion: '0.1.0',
    apiBaseUrl,
    wsBaseUrl,
    async getRefreshToken() {
      // Web uses HttpOnly cookie managed automatically by server with credentials: 'include'
      return null
    },
    async setRefreshToken() {
      // Managed via HttpOnly cookie
    },
    async getOrCreateDeviceId() {
      let existing = window.localStorage.getItem(DEVICE_ID_KEY)
      if (!existing) {
        existing = randomDeviceId()
        window.localStorage.setItem(DEVICE_ID_KEY, existing)
      }
      return existing
    },
    async getPref(key) {
      return window.localStorage.getItem(`${PREF_PREFIX}${key}`)
    },
    async setPref(key, value) {
      if (value === null) window.localStorage.removeItem(`${PREF_PREFIX}${key}`)
      else window.localStorage.setItem(`${PREF_PREFIX}${key}`, value)
    },
    async notifyTurn(title, body) {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
        new Notification(title, { body })
      }
    },
    async openExternalUrl(url) {
      window.open(url, '_blank', 'noopener,noreferrer')
    },
  }
}
