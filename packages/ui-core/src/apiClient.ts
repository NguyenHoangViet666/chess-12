import type { PlatformKind, TimeControlPreset } from '@chess12/protocol'
import type { PlatformAdapter } from './platformAdapter.js'
import { useAuthStore, type AuthUser } from './stores.js'

export interface AuthResponse {
  accessToken: string
  refreshToken?: string
  user: AuthUser
}

export interface RoomSummary {
  roomCode: string
  publicId: string
  status: string
  visibility: string
  preset: string
  rated: boolean
  allowSpectators: boolean
  hostColorPref: string
  hostDisplayName: string
  hostPlatform: PlatformKind
  matchId: string | null
  joinUrl: string
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

interface HttpRequestInit {
  method?: string
  headers?: Record<string, string>
  body?: string
}

interface HttpResponse {
  ok: boolean
  status: number
  text(): Promise<string>
  json(): Promise<unknown>
}

type RuntimeFetch = (
  url: string,
  init: HttpRequestInit & { credentials?: 'include' | 'omit' },
) => Promise<HttpResponse>

function runtimeFetch(): RuntimeFetch {
  return (globalThis as unknown as { fetch: RuntimeFetch }).fetch
}

export class ChessApiClient {
  private readonly adapter: PlatformAdapter
  private refreshInFlight: Promise<string | null> | null = null

  constructor(adapter: PlatformAdapter) {
    this.adapter = adapter
  }

  private async request<T>(
    path: string,
    init: HttpRequestInit = {},
    retryOnUnauthorized = true,
  ): Promise<T> {
    const token = useAuthStore.getState().accessToken
    const headers: Record<string, string> = { ...(init.headers ?? {}) }
    if (init.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json'
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }

    const response = await runtimeFetch()(`${this.adapter.apiBaseUrl}${path}`, {
      ...init,
      headers,
      credentials: this.adapter.platform === 'web' ? 'include' : 'omit',
    })

    if (response.status === 401 && retryOnUnauthorized) {
      const nextToken = await this.refreshAccessToken()
      if (nextToken) {
        return this.request<T>(path, init, false)
      }
    }

    const text = await response.text()
    const payload = text ? JSON.parse(text) : null
    if (!response.ok) {
      throw new ApiError(
        response.status,
        payload?.code ?? 'REQUEST_FAILED',
        payload?.message ?? `HTTP ${response.status}`,
      )
    }
    return payload as T
  }

  async refreshAccessToken(): Promise<string | null> {
    if (this.refreshInFlight) return this.refreshInFlight
    this.refreshInFlight = (async () => {
      try {
        const storedRefresh = await this.adapter.getRefreshToken()
        const body = storedRefresh ? JSON.stringify({ refreshToken: storedRefresh }) : JSON.stringify({})
        const res = await runtimeFetch()(`${this.adapter.apiBaseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          credentials: this.adapter.platform === 'web' ? 'include' : 'omit',
        })
        if (!res.ok) {
          await this.adapter.setRefreshToken(null)
          useAuthStore.getState().clearSession()
          return null
        }
        const data = (await res.json()) as AuthResponse
        if (data.refreshToken) {
          await this.adapter.setRefreshToken(data.refreshToken)
        }
        useAuthStore.getState().setSession(data.accessToken, data.user)
        return data.accessToken
      } catch {
        return null
      } finally {
        this.refreshInFlight = null
      }
    })()
    return this.refreshInFlight
  }

  async ensureGuestSession(displayName?: string): Promise<AuthResponse> {
    const existing = useAuthStore.getState()
    if (existing.accessToken && existing.user) {
      return { accessToken: existing.accessToken, user: existing.user }
    }
    const refreshed = await this.refreshAccessToken()
    const afterRefresh = useAuthStore.getState()
    if (refreshed && afterRefresh.user) {
      return { accessToken: refreshed, user: afterRefresh.user }
    }
    const deviceId = await this.adapter.getOrCreateDeviceId()
    const res = await this.request<AuthResponse>(
      '/api/v1/auth/guest',
      {
        method: 'POST',
        body: JSON.stringify({
          ...(displayName ? { displayName } : {}),
          platform: this.adapter.platform,
          deviceId,
        }),
      },
      false,
    )
    if (res.refreshToken) {
      await this.adapter.setRefreshToken(res.refreshToken)
    }
    useAuthStore.getState().setSession(res.accessToken, res.user)
    return res
  }

  async register(username: string, email: string, password: string, displayName?: string): Promise<AuthResponse> {
    const deviceId = await this.adapter.getOrCreateDeviceId()
    const res = await this.request<AuthResponse>(
      '/api/v1/auth/register',
      {
        method: 'POST',
        body: JSON.stringify({
          username,
          email,
          password,
          ...(displayName ? { displayName } : {}),
          platform: this.adapter.platform,
          deviceId,
        }),
      },
      false,
    )
    if (res.refreshToken) await this.adapter.setRefreshToken(res.refreshToken)
    useAuthStore.getState().setSession(res.accessToken, res.user)
    return res
  }

  async login(emailOrUsername: string, password: string): Promise<AuthResponse> {
    const deviceId = await this.adapter.getOrCreateDeviceId()
    const res = await this.request<AuthResponse>(
      '/api/v1/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({
          emailOrUsername,
          password,
          platform: this.adapter.platform,
          deviceId,
        }),
      },
      false,
    )
    if (res.refreshToken) await this.adapter.setRefreshToken(res.refreshToken)
    useAuthStore.getState().setSession(res.accessToken, res.user)
    return res
  }

  async upgradeGuest(username: string, email: string, password: string): Promise<AuthResponse> {
    const res = await this.request<AuthResponse>('/api/v1/auth/upgrade', {
      method: 'POST',
      body: JSON.stringify({
        method: 'email',
        username,
        email,
        password,
        platform: this.adapter.platform,
      }),
    })
    useAuthStore.getState().setSession(res.accessToken, res.user)
    return res
  }

  async logout(): Promise<void> {
    try {
      await this.request('/api/v1/auth/logout', { method: 'POST', body: '{}' }, false)
    } finally {
      await this.adapter.setRefreshToken(null)
      useAuthStore.getState().clearSession()
    }
  }

  async deleteAccount(): Promise<void> {
    await this.request('/api/v1/me', { method: 'DELETE' })
    await this.adapter.setRefreshToken(null)
    useAuthStore.getState().clearSession()
  }

  async updateProfile(opts: {
    displayName?: string
    avatarUrl?: string | null
    countryCode?: string | null
    preferredLocale?: string
  }): Promise<{ user: AuthUser }> {
    const res = await this.request<{ user: AuthUser }>('/api/v1/me', {
      method: 'PATCH',
      body: JSON.stringify(opts),
    })
    const cur = useAuthStore.getState()
    if (cur.accessToken && cur.user) {
      cur.setSession(cur.accessToken, { ...cur.user, ...res.user })
    }
    return res
  }

  async getWsTicket(): Promise<{ ticket: string; expiresAtEpochMs: number }> {
    return this.request('/api/v1/ws/ticket', { method: 'POST', body: '{}' })
  }

  async getActiveMatch(): Promise<{ activeMatchId: string | null; role?: 'white' | 'black' | 'spectator' }> {
    return this.request('/api/v1/me/active-match')
  }

  async createRoom(opts: {
    preset?: TimeControlPreset
    customInitialMs?: number
    customIncrementMs?: number
    hostColorPref?: 'white' | 'black' | 'random'
    visibility?: 'public_lobby' | 'link_only' | 'friends_only' | 'password'
    password?: string
    rated?: boolean
    allowSpectators?: boolean
  } = {}): Promise<RoomSummary> {
    return this.request('/api/v1/rooms', {
      method: 'POST',
      body: JSON.stringify({ ...opts, platform: this.adapter.platform }),
    })
  }

  async cancelRoom(roomCode: string): Promise<{ ok: true }> {
    return this.request(`/api/v1/rooms/${encodeURIComponent(roomCode)}`, { method: 'DELETE' })
  }

  async getRoom(roomCode: string): Promise<RoomSummary> {
    return this.request(`/api/v1/rooms/${encodeURIComponent(roomCode)}`)
  }

  async joinRoom(
    roomCode: string,
    asSpectator = false,
    password?: string,
  ): Promise<{ matchId: string; role: 'white' | 'black' | 'spectator' }> {
    return this.request(`/api/v1/rooms/${encodeURIComponent(roomCode)}/join`, {
      method: 'POST',
      body: JSON.stringify({
        asSpectator,
        ...(password ? { password } : {}),
        platform: this.adapter.platform,
      }),
    })
  }

  async listPublicRooms(): Promise<{ rooms: RoomSummary[] }> {
    return this.request('/api/v1/rooms')
  }

  async listLiveMatches(): Promise<{ matches: unknown[] }> {
    return this.request('/api/v1/matches/live')
  }

  async getMatchReplay(matchId: string): Promise<unknown> {
    return this.request(`/api/v1/matches/${encodeURIComponent(matchId)}/replay`)
  }

  async getMyMatches(limit = 30, offset = 0): Promise<{ matches: unknown[]; hasMore?: boolean }> {
    return this.request(`/api/v1/me/matches?limit=${limit}&offset=${offset}`)
  }

  async getLeaderboard(pool = 'rapid'): Promise<{ entries: unknown[] }> {
    return this.request(`/api/v1/leaderboard?pool=${encodeURIComponent(pool)}`)
  }

  async getProfile(userId: string): Promise<unknown> {
    return this.request(`/api/v1/users/${encodeURIComponent(userId)}`)
  }

  async getRatingHistory(userId: string, pool = 'rapid'): Promise<{ history: unknown[] }> {
    return this.request(`/api/v1/users/${encodeURIComponent(userId)}/rating-history?pool=${encodeURIComponent(pool)}`)
  }

  async registerPushToken(opts: {
    provider: 'fcm' | 'apns' | 'webpush'
    tokenOrEndpoint: string
    webpushP256dh?: string
    webpushAuth?: string
  }): Promise<{ ok: true }> {
    const deviceId = await this.adapter.getOrCreateDeviceId()
    return this.request('/api/v1/me/push-tokens', {
      method: 'POST',
      body: JSON.stringify({ ...opts, platform: this.adapter.platform, deviceId }),
    })
  }

  async listFriends(): Promise<{
    friends: Array<{ userId: string; username: string; displayName: string; elo: number; status: string }>
    incoming: Array<{ friendshipId: number; userId: string; username: string; displayName: string }>
    outgoing: Array<{ friendshipId: number; userId: string; username: string; displayName: string }>
  }> {
    return this.request('/api/v1/friends')
  }

  async sendFriendRequest(targetUsername: string): Promise<{ ok: true; status: string }> {
    return this.request('/api/v1/friends/request', {
      method: 'POST',
      body: JSON.stringify({ targetUsername }),
    })
  }

  async respondFriendRequest(friendshipId: number, accept: boolean): Promise<{ ok: true }> {
    return this.request(`/api/v1/friends/${friendshipId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ accept }),
    })
  }

  async removeFriend(userPublicId: string): Promise<{ ok: true }> {
    return this.request(`/api/v1/friends/${encodeURIComponent(userPublicId)}`, { method: 'DELETE' })
  }

  async listBlocked(): Promise<{ blocked: Array<{ userId: string; username: string; displayName: string; reason: string | null }> }> {
    return this.request('/api/v1/blocks')
  }

  async blockUser(targetUserId: string, reason?: string): Promise<{ ok: true }> {
    return this.request('/api/v1/blocks', {
      method: 'POST',
      body: JSON.stringify({ targetUserId, reason }),
    })
  }

  async unblockUser(targetUserId: string): Promise<{ ok: true }> {
    return this.request(`/api/v1/blocks/${encodeURIComponent(targetUserId)}`, { method: 'DELETE' })
  }

  async listInvitations(): Promise<{
    invitations: Array<{
      id: number
      roomCode: string
      inviterDisplayName: string
      inviterUserId: string
      preset: string
      rated: boolean
      createdAt: string
    }>
  }> {
    return this.request('/api/v1/invitations')
  }

  async sendRoomInvite(roomCode: string, inviteeUserId: string): Promise<{ ok: true }> {
    return this.request(`/api/v1/rooms/${encodeURIComponent(roomCode)}/invite`, {
      method: 'POST',
      body: JSON.stringify({ inviteeUserId }),
    })
  }

  async respondRoomInvite(inviteId: number, accept: boolean): Promise<{ ok: true; matchId?: string; roomCode?: string }> {
    return this.request(`/api/v1/invitations/${inviteId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ accept }),
    })
  }

  async fileReport(matchId: string, reportedUserId: string, category: string, description?: string): Promise<{ ok: true }> {
    return this.request('/api/v1/reports', {
      method: 'POST',
      body: JSON.stringify({ matchId, reportedUserId, category, description }),
    })
  }
}
