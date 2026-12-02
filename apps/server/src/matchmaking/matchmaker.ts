import { TIME_CONTROL_PRESETS, type QueueStatusPayload, type TimeControlPreset } from '@chess12/protocol'
import type { Coordinator, QueueEntry } from '../coord/coordinator.js'
import type { MatchManager } from '../match/MatchManager.js'

const PRESET_LIST = Object.keys(TIME_CONTROL_PRESETS) as Array<Exclude<TimeControlPreset, 'custom'>>

export function allowedRatingGap(waitMs: number): number {
  if (waitMs >= 30_000) return 400
  if (waitMs >= 15_000) return 200
  return 100
}

function chooseColors(a: QueueEntry, b: QueueEntry): { white: QueueEntry; black: QueueEntry } {
  if (a.colorBalance < b.colorBalance) return { white: a, black: b }
  if (b.colorBalance < a.colorBalance) return { white: b, black: a }
  return Math.random() < 0.5 ? { white: a, black: b } : { white: b, black: a }
}

export class Matchmaker {
  private readonly coord: Coordinator
  private readonly matchManager: MatchManager
  private readonly onMatchCreated: (matchId: string, entries: [QueueEntry, QueueEntry]) => void
  private readonly onQueueStatus?: (entry: QueueEntry, status: QueueStatusPayload) => void
  private timer: NodeJS.Timeout | null = null
  private ticking = false
  private lastStatusEmitMs = 0

  constructor(opts: {
    coord: Coordinator
    matchManager: MatchManager
    onMatchCreated: (matchId: string, entries: [QueueEntry, QueueEntry]) => void
    onQueueStatus?: (entry: QueueEntry, status: QueueStatusPayload) => void
  }) {
    this.coord = opts.coord
    this.matchManager = opts.matchManager
    this.onMatchCreated = opts.onMatchCreated
    this.onQueueStatus = opts.onQueueStatus
  }

  start(intervalMs = 500): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      void this.tick()
    }, intervalMs)
    this.timer.unref()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      const now = Date.now()
      const emitStatus = this.onQueueStatus && now - this.lastStatusEmitMs >= 1_000
      if (emitStatus) this.lastStatusEmitMs = now

      for (const preset of PRESET_LIST) {
        for (const rated of [true, false]) {
          const entries = await this.coord.listQueue(preset, rated)
          if (entries.length === 0) continue

          const matched = new Set<number>()
          for (let i = 0; i < entries.length; i++) {
            const a = entries[i]
            if (matched.has(a.userId)) continue

            for (let j = i + 1; j < entries.length; j++) {
              const b = entries[j]
              if (matched.has(b.userId) || a.userId === b.userId) continue

              const waitMax = Math.max(now - a.enqueuedAtMs, now - b.enqueuedAtMs)
              const gap = Math.abs(a.elo - b.elo)
              if (gap <= allowedRatingGap(waitMax)) {
                matched.add(a.userId)
                matched.add(b.userId)
                await Promise.all([
                  this.coord.removeFromQueue(a.userId),
                  this.coord.removeFromQueue(b.userId),
                ])
                const spec = TIME_CONTROL_PRESETS[preset]
                const { white, black } = chooseColors(a, b)
                const actor = await this.matchManager.createMatch({
                  sourceKind: 'matchmaking',
                  customRoomId: null,
                  roomCode: null,
                  whiteUserId: white.userId,
                  blackUserId: black.userId,
                  whitePlatform: white.platform,
                  blackPlatform: black.platform,
                  rated,
                  allowSpectators: true,
                  timeControl: {
                    preset: spec.preset,
                    initialMs: spec.initialMs,
                    incrementMs: spec.incrementMs,
                    firstMoveAbortMs: spec.firstMoveAbortMs,
                    disconnectGraceMs: spec.disconnectGraceMs,
                  },
                })
                this.onMatchCreated(actor.matchId, [a, b])
                break
              }
            }
          }

          if (emitStatus && this.onQueueStatus) {
            for (const entry of entries) {
              if (!matched.has(entry.userId)) {
                const elapsedMs = Math.max(0, now - entry.enqueuedAtMs)
                this.onQueueStatus(entry, {
                  preset,
                  rated,
                  elapsedMs,
                  ratingWindow: allowedRatingGap(elapsedMs),
                })
              }
            }
          }
        }
      }
    } finally {
      this.ticking = false
    }
  }
}
