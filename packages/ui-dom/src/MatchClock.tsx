import { memo, useEffect, useState } from 'react'
import type { Color } from '@chess12/engine/model'
import type { ClockSnapshot } from '@chess12/protocol'
import { formatClockMs } from '@chess12/ui-core'

interface MatchClockProps {
  color: Color
  clocks: ClockSnapshot | null
  serverClockOffsetMs?: number
  ended?: boolean
}

export const MatchClock = memo(function MatchClock({
  color,
  clocks,
  serverClockOffsetMs = 0,
  ended = false,
}: MatchClockProps) {
  const [displayMs, setDisplayMs] = useState(() =>
    clocks ? (color === 'white' ? clocks.whiteMs : clocks.blackMs) : 0,
  )
  const [abortRemainingSec, setAbortRemainingSec] = useState<number | null>(null)

  useEffect(() => {
    if (!clocks) return
    const baseMs = color === 'white' ? clocks.whiteMs : clocks.blackMs
    const isTurnActive = !ended && clocks.activeColor === color
    const isClockRunning = isTurnActive && clocks.firstMoveDeadlineEpochMs === null
    const isAbortCountdown = isTurnActive && clocks.firstMoveDeadlineEpochMs !== null

    if (!isClockRunning && !isAbortCountdown) {
      setDisplayMs(baseMs)
      setAbortRemainingSec(null)
      return
    }

    const update = () => {
      const syncedNow = Date.now() + serverClockOffsetMs
      if (isAbortCountdown && clocks.firstMoveDeadlineEpochMs !== null) {
        setDisplayMs(baseMs)
        const sec = Math.max(0, Math.ceil((clocks.firstMoveDeadlineEpochMs - syncedNow) / 1000))
        setAbortRemainingSec(sec)
      } else {
        setAbortRemainingSec(null)
        const elapsed = Math.max(0, syncedNow - clocks.serverEpochMs)
        setDisplayMs(Math.max(0, baseMs - elapsed))
      }
    }
    update()
    const interval = window.setInterval(update, 100)
    return () => window.clearInterval(interval)
  }, [clocks, color, ended, serverClockOffsetMs])

  if (!clocks) return null

  const isRunning = !ended && clocks.activeColor === color && clocks.firstMoveDeadlineEpochMs === null
  const isLow = displayMs < 15_000
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {abortRemainingSec !== null && (
        <span className="seat-pill seat-abort mono" title="Auto-abort timer if no move is played">
          Abort {abortRemainingSec}s
        </span>
      )}
      <span
        className={`match-clock mono${isRunning ? ' is-running' : ''}${isLow ? ' is-low' : ''}`}
        aria-label={`${color} clock ${formatClockMs(displayMs)}`}
      >
        {formatClockMs(displayMs)}
      </span>
    </span>
  )
})
