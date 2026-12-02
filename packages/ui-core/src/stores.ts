import { applyAction, createGame } from '@chess12/engine/game'
import type { Action, Color, GameState } from '@chess12/engine/model'
import { stateHash } from '@chess12/engine/verify'
import type {
  ClockSnapshot, MatchChatPayload, MatchDelta, MatchEndedRatingDeltas,
  MatchSnapshot, MatchTermination, PlatformKind,
} from '@chess12/protocol'
import { create } from 'zustand'
import type { BoardThemeId, ThemeMode, VfxTier } from './themes.js'

export interface AuthUser {
  userId: string
  publicId: string
  username: string
  displayName: string
  accountType: 'guest' | 'registered'
  platform: PlatformKind
  elo?: number
  avatarUrl?: string | null
  countryCode?: string | null
  preferredLocale?: string
}

interface AuthStoreState {
  accessToken: string | null
  user: AuthUser | null
  isRestoring: boolean
  setSession: (accessToken: string, user: AuthUser) => void
  setRestoring: (restoring: boolean) => void
  clearSession: () => void
}

export const useAuthStore = create<AuthStoreState>(set => ({
  accessToken: null,
  user: null,
  isRestoring: false,
  setSession: (accessToken, user) => set({ accessToken, user, isRestoring: false }),
  setRestoring: isRestoring => set({ isRestoring }),
  clearSession: () => set({ accessToken: null, user: null, isRestoring: false }),
}))

interface PreferencesStoreState {
  theme: ThemeMode
  boardTheme: BoardThemeId
  vfxTier: VfxTier
  soundEnabled: boolean
  premoveEnabled: boolean
  setTheme: (theme: ThemeMode) => void
  setBoardTheme: (boardTheme: BoardThemeId) => void
  setVfxTier: (vfxTier: VfxTier) => void
  setSoundEnabled: (enabled: boolean) => void
  setPremoveEnabled: (enabled: boolean) => void
}

export const usePreferencesStore = create<PreferencesStoreState>(set => ({
  theme: 'dark',
  boardTheme: 'slate',
  vfxTier: 'full',
  soundEnabled: true,
  premoveEnabled: true,
  setTheme: theme => set({ theme }),
  setBoardTheme: boardTheme => set({ boardTheme }),
  setVfxTier: vfxTier => set({ vfxTier }),
  setSoundEnabled: soundEnabled => set({ soundEnabled }),
  setPremoveEnabled: premoveEnabled => set({ premoveEnabled }),
}))

export type SocketConnectionStatus = 'disconnected' | 'connecting' | 'connected'

interface SocketStoreState {
  status: SocketConnectionStatus
  latencyMs: number
  serverClockOffsetMs: number
  error: string | null
  setConnecting: () => void
  setConnected: () => void
  setDisconnected: (error?: string | null) => void
  setClockMetrics: (latencyMs: number, serverClockOffsetMs: number) => void
  setError: (error: string | null) => void
}

export const useSocketStore = create<SocketStoreState>(set => ({
  status: 'disconnected',
  latencyMs: 0,
  serverClockOffsetMs: 0,
  error: null,
  setConnecting: () => set({ status: 'connecting', error: null }),
  setConnected: () => set({ status: 'connected', error: null }),
  setDisconnected: error => set({ status: 'disconnected', error: error ?? null }),
  setClockMetrics: (latencyMs, serverClockOffsetMs) => set({ latencyMs, serverClockOffsetMs }),
  setError: error => set({ error }),
}))

export interface PendingActionState {
  idempotencyKey: string
  expectedPly: number
  action: Action
}

interface LiveMatchStoreState {
  matchId: string | null
  snapshot: MatchSnapshot | null
  serverGame: GameState
  optimisticGame: GameState | null
  pendingAction: PendingActionState | null
  premove: Action | null
  clocks: ClockSnapshot | null
  lastHashMismatchSeq: number | null
  toast: string | null
  ratingDeltas: MatchEndedRatingDeltas | null
  rematchDeclined: boolean
  chatMessages: MatchChatPayload[]
  hydrateSnapshot: (snapshot: MatchSnapshot) => void
  beginOptimistic: (pending: PendingActionState, nextGame: GameState) => void
  applyServerDelta: (delta: MatchDelta, myColor: Color | null) => { hashMismatch: boolean }
  ackAction: (idempotencyKey: string, accepted: boolean, reason?: string) => void
  rollbackOptimistic: (reason?: string) => void
  syncClocks: (clocks: ClockSnapshot) => void
  setPresence: (color: Color, connected: boolean, graceExpiresAtEpochMs: number | null) => void
  setDrawOffer: (by: Color | null) => void
  setRematchOffer: (by: Color | null) => void
  setRematchDeclined: (declined: boolean) => void
  setSpectatorCount: (count: number) => void
  setTermination: (termination: MatchTermination, clocks?: ClockSnapshot, ratingDeltas?: MatchEndedRatingDeltas | null) => void
  addChatMessage: (msg: MatchChatPayload) => void
  setPremove: (action: Action | null) => void
  clearToast: () => void
  resetMatch: () => void
}

const DEFAULT_GAME = createGame()

export const useLiveMatchStore = create<LiveMatchStoreState>((set, get) => ({
  matchId: null,
  snapshot: null,
  serverGame: DEFAULT_GAME,
  optimisticGame: null,
  pendingAction: null,
  premove: null,
  clocks: null,
  lastHashMismatchSeq: null,
  toast: null,
  ratingDeltas: null,
  rematchDeclined: false,
  chatMessages: [],

  hydrateSnapshot: snapshot =>
    set({
      matchId: snapshot.matchId,
      snapshot,
      serverGame: snapshot.gameState,
      optimisticGame: null,
      pendingAction: null,
      clocks: snapshot.clocks,
      lastHashMismatchSeq: null,
      rematchDeclined: false,
    }),

  beginOptimistic: (pending, nextGame) =>
    set({
      pendingAction: pending,
      optimisticGame: nextGame,
    }),

  applyServerDelta: (delta) => {
    const state = get()
    if (!state.snapshot || state.snapshot.matchId !== delta.matchId) {
      return { hashMismatch: false }
    }
    if (delta.seq <= state.snapshot.seq) {
      return { hashMismatch: false }
    }

    const nextServerGame = applyAction(state.serverGame, delta.action)
    if (!nextServerGame) {
      return { hashMismatch: true }
    }

    const localHash = stateHash(nextServerGame)
    if (localHash !== delta.stateHash) {
      set({ lastHashMismatchSeq: delta.seq })
      return { hashMismatch: true }
    }

    const nextSnapshot: MatchSnapshot = {
      ...state.snapshot,
      seq: delta.seq,
      ply: delta.ply,
      clocks: delta.clocks,
      pendingDrawOfferBy: null,
      gameState: nextServerGame,
      stateHash: delta.stateHash,
    }

    const matchesOptimistic =
      state.pendingAction &&
      state.optimisticGame &&
      state.pendingAction.expectedPly + 1 === delta.ply &&
      stateHash(state.optimisticGame) === delta.stateHash

    set({
      snapshot: nextSnapshot,
      serverGame: nextServerGame,
      optimisticGame: matchesOptimistic ? null : null,
      pendingAction: matchesOptimistic ? null : state.pendingAction,
      clocks: delta.clocks,
    })

    return { hashMismatch: false }
  },

  ackAction: (idempotencyKey, accepted, reason) => {
    const state = get()
    if (!state.pendingAction || state.pendingAction.idempotencyKey !== idempotencyKey) return
    if (!accepted) {
      set({
        optimisticGame: null,
        pendingAction: null,
        toast: reason ?? 'Move rejected by server',
      })
    } else {
      set({
        optimisticGame: null,
        pendingAction: null,
      })
    }
  },

  rollbackOptimistic: reason =>
    set({
      optimisticGame: null,
      pendingAction: null,
      toast: reason ?? 'Move reverted',
    }),

  syncClocks: clocks =>
    set(state => ({
      clocks,
      snapshot: state.snapshot ? { ...state.snapshot, clocks } : null,
    })),

  setPresence: (color, connected, graceExpiresAtEpochMs) =>
    set(state => {
      if (!state.snapshot) return state
      return {
        snapshot: {
          ...state.snapshot,
          presence: {
            ...state.snapshot.presence,
            [color]: { connected, graceExpiresAtEpochMs },
          },
        },
      }
    }),

  setDrawOffer: by =>
    set(state => ({
      snapshot: state.snapshot ? { ...state.snapshot, pendingDrawOfferBy: by } : null,
    })),

  setRematchOffer: by =>
    set(state => ({
      rematchDeclined: false,
      snapshot: state.snapshot ? { ...state.snapshot, pendingRematchBy: by } : null,
    })),

  setRematchDeclined: rematchDeclined =>
    set(state => ({
      rematchDeclined,
      snapshot: state.snapshot ? { ...state.snapshot, pendingRematchBy: null } : null,
    })),

  setSpectatorCount: count =>
    set(state => ({
      snapshot: state.snapshot ? { ...state.snapshot, spectatorCount: count } : null,
    })),

  setTermination: (termination, clocks, ratingDeltas = null) =>
    set(state => ({
      clocks: clocks ?? state.clocks,
      premove: null,
      optimisticGame: null,
      pendingAction: null,
      ratingDeltas: ratingDeltas ?? state.ratingDeltas,
      snapshot: state.snapshot
        ? {
            ...state.snapshot,
            termination,
            clocks: clocks ?? state.snapshot.clocks,
          }
        : null,
    })),

  addChatMessage: msg =>
    set(state => ({
      chatMessages: [...state.chatMessages.slice(-49), msg],
    })),

  setPremove: premove => set({ premove }),
  clearToast: () => set({ toast: null }),
  resetMatch: () =>
    set({
      matchId: null,
      snapshot: null,
      serverGame: DEFAULT_GAME,
      optimisticGame: null,
      pendingAction: null,
      premove: null,
      clocks: null,
      lastHashMismatchSeq: null,
      toast: null,
      ratingDeltas: null,
      rematchDeclined: false,
      chatMessages: [],
    }),
}))
