import type { PlatformAdapter } from '@chess12/ui-core'

const PREF_PREFIX = 'chess12.desktop.pref.'
const DEVICE_ID_KEY = 'chess12.desktop.deviceId'
const FALLBACK_REFRESH_KEY = 'chess12.desktop.refreshToken'

interface TauriInternals {
  invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>
}

function getTauriInvoke(): TauriInternals['invoke'] {
  return (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__?.invoke
}

export function parseDesktopDeepLink(rawUrl: string): string | null {
  try {
    const normalized = rawUrl.replace(/^chess12:\/\//i, 'https://chess12.local/')
    const url = new URL(normalized)
    if (url.pathname.startsWith('/join/')) {
      return `/join/${url.pathname.slice('/join/'.length).replace(/[^0-9A-Za-z]/g, '').toUpperCase()}`
    }
    if (url.pathname.startsWith('/match/')) {
      return `/match/${url.pathname.slice('/match/'.length)}`
    }
    return null
  } catch {
    return null
  }
}

export function createDesktopAdapter(): PlatformAdapter {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {}
  const inTauri = Boolean(getTauriInvoke())
  const apiBaseUrl = env.VITE_API_BASE_URL ?? (inTauri ? 'http://127.0.0.1:3001' : '')
  const wsBaseUrl = env.VITE_WS_BASE_URL ?? (inTauri ? 'http://127.0.0.1:3001' : window.location.origin)

  return {
    platform: 'desktop',
    clientVersion: '0.1.0-desktop',
    apiBaseUrl,
    wsBaseUrl,
    async getRefreshToken() {
      const invoke = getTauriInvoke()
      if (invoke) {
        try {
          return await invoke<string | null>('get_refresh_token')
        } catch {
          return null
        }
      }
      return window.localStorage.getItem(FALLBACK_REFRESH_KEY)
    },
    async setRefreshToken(token) {
      const invoke = getTauriInvoke()
      if (invoke) {
        try {
          await invoke('set_refresh_token', { token })
          return
        } catch {
          // fallback if keyring unavailable in sandboxed CI
        }
      }
      if (token === null) window.localStorage.removeItem(FALLBACK_REFRESH_KEY)
      else window.localStorage.setItem(FALLBACK_REFRESH_KEY, token)
    },
    async getOrCreateDeviceId() {
      let existing = window.localStorage.getItem(DEVICE_ID_KEY)
      if (!existing) {
        const suffix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
        existing = `desktop-${suffix}`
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
      if (typeof document !== 'undefined' && document.hasFocus() && !document.hidden) {
        return
      }
      const invoke = getTauriInvoke()
      if (invoke) {
        try {
          await invoke('notify_native', { title, body })
          return
        } catch {
          // ignore
        }
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
        new Notification(title, { body })
      }
    },
    async openExternalUrl(url) {
      window.open(url, '_blank', 'noopener,noreferrer')
    },
  }
}
