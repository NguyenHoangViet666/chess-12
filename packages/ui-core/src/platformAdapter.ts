import type { PlatformKind } from '@chess12/protocol'

export interface PlatformAdapter {
  readonly platform: PlatformKind
  readonly clientVersion: string
  readonly apiBaseUrl: string
  readonly wsBaseUrl: string
  getRefreshToken(): Promise<string | null>
  setRefreshToken(token: string | null): Promise<void>
  getOrCreateDeviceId(): Promise<string>
  getPref(key: string): Promise<string | null>
  setPref(key: string, value: string): Promise<void>
  notifyTurn?(title: string, body: string): void
  triggerHaptic?(kind: 'select' | 'move' | 'fire' | 'check'): void
  openExternalUrl?(url: string): Promise<void>
}
