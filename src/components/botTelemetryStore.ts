import type { BotAnalysis, BotThinking } from '../bot/protocol'
import type { BotDisplay, useBotHint } from '../bot/useBot'
import type { GameState } from '../engine/model'

export interface RetainedAnalysis {
  position: GameState
  analysis: BotAnalysis
  nodes: number
  elapsedMs: number
  nps: number
}

export type BotHintState = ReturnType<typeof useBotHint>['hint']

export type BotPonderState = {
  position: GameState
  thinking: BotThinking | null
  analysis: BotAnalysis | null
} | null

export interface BotTelemetrySnapshot {
  display: BotDisplay | null
  ponder: BotPonderState
  hint: BotHintState
  retained: RetainedAnalysis | null
  resetKey: number
}

export interface BotTelemetryStore {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => BotTelemetrySnapshot
  publish: (next: BotTelemetrySnapshot) => void
}

const INITIAL_SNAPSHOT: BotTelemetrySnapshot = {
  display: null,
  ponder: null,
  hint: null,
  retained: null,
  resetKey: 0,
}

export function createBotTelemetryStore(): BotTelemetryStore {
  let current: BotTelemetrySnapshot = INITIAL_SNAPSHOT
  const listeners = new Set<() => void>()

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot() {
      return current
    },
    publish(next) {
      if (
        current.display === next.display &&
        current.ponder === next.ponder &&
        current.hint === next.hint &&
        current.retained === next.retained &&
        current.resetKey === next.resetKey
      ) {
        return
      }
      current = next
      for (const listener of listeners) listener()
    },
  }
}
