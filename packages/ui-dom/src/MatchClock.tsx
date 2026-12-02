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

  useEffect(() => {
    if (!clocks) return
    const baseMs = color === 'white' ? clocks.whiteMs : clocks.blackMs
    const isRunning = !ended && clocks.activeColor === color && clocks.firstMoveDeadlineEpochMs === null

    if (!isRunning) {
      setDisplayMs(baseMs)
      return
    }

    const syncedReceivedAt = Date.now()
    const update = () => {
      const serverElapsed = Math.max(0, Date.now() - syncedReceivedAt)
      setDisplayMs(Math.max(0, baseMs - serverElapsed))
    }
    update()
    const interval = window.setInterval(update, 100)
    return () => window.clearInterval(interval)
  }, [clocks, color, ended, serverClockOffsetMs])

  if (!clocks) return null

  const isRunning = !ended && clocks.activeColor === color
  const isLow = displayMs < 15_000
  return (
    <span
      className={`match-clock mono${isRunning ? ' is-running' : ''}${isLow ? ' is-low' : ''}`}
      aria-label={`${color} clock ${formatClockMs(displayMs)}`}
    >
      {formatClockMs(displayMs)}
    </span>
  )
})
