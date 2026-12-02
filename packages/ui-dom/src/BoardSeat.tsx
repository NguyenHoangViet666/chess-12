import { memo, useEffect, useState, type ReactNode } from 'react'
import type { Color, GameState } from '@chess12/engine/model'
import type { ClockSnapshot, MatchTermination, PlatformKind, PlayerSummary } from '@chess12/protocol'
import { colorNames, drawNames } from '@chess12/ui-core'
import { MatchClock } from './MatchClock.js'

const platformBadgeLabel: Record<PlatformKind, string> = {
  web: 'Web',
  ios: 'iOS',
  android: 'Android',
  desktop: 'Desktop',
}

interface BoardSeatProps {
  color: Color
  game: GameState
  player?: PlayerSummary
  roleText?: string | null
  connected?: boolean
  graceExpiresAtEpochMs?: number | null
  clocks?: ClockSnapshot | null
  serverClockOffsetMs?: number
  termination?: MatchTermination | null
}

export const BoardSeat = memo(function BoardSeat({
  color,
  game,
  player,
  roleText,
  connected = true,
  graceExpiresAtEpochMs,
  clocks,
  serverClockOffsetMs = 0,
  termination,
}: BoardSeatProps) {
  const ready = game.status.kind === 'active' && !termination
  const isTurn = ready && game.currentPlayer === color
  const status = game.status

  const [graceSecondsLeft, setGraceSecondsLeft] = useState<number | null>(null)
  useEffect(() => {
    if (connected || !graceExpiresAtEpochMs || !ready) {
      setGraceSecondsLeft(null)
      return
    }
    const tick = () => {
      const syncedNow = Date.now() + serverClockOffsetMs
      setGraceSecondsLeft(Math.max(0, Math.ceil((graceExpiresAtEpochMs - syncedNow) / 1000)))
    }
    tick()
    const timer = window.setInterval(tick, 500)
    return () => window.clearInterval(timer)
  }, [connected, graceExpiresAtEpochMs, ready, serverClockOffsetMs])

  let statusPill: ReactNode = null
  if (termination) {
    if ('winner' in termination) {
      statusPill = termination.winner === color
        ? <span className="seat-pill seat-win">Winner</span>
        : <span className="seat-pill seat-check">{termination.kind === 'timeout' ? 'Time out' : 'Defeated'}</span>
    } else if (termination.kind === 'draw') {
      statusPill = <span className="seat-pill seat-draw">Draw</span>
    } else {
      statusPill = <span className="seat-pill seat-draw">Aborted</span>
    }
  } else if (status.kind === 'checkmate') {
    statusPill = status.winner === color
      ? <span className="seat-pill seat-win">Checkmate · Winner</span>
      : <span className="seat-pill seat-check">Checkmated</span>
  } else if (status.kind === 'draw') {
    statusPill = color === game.currentPlayer
      ? <span className="seat-pill seat-draw">Draw · {drawNames[status.reason]}</span>
      : <span className="seat-pill seat-draw">Draw</span>
  } else if (isTurn) {
    statusPill = status.inCheck
      ? <span className="seat-pill seat-check">In check · Turn {game.fullMoveNumber}</span>
      : <span className="seat-pill seat-active">To move · Turn {game.fullMoveNumber}</span>
  }

  return (
    <div className={`board-seat seat-${color}${isTurn ? ' is-turn' : ''}`}>
      <div className="seat-identity">
        <span className={`seat-token token-${color}`} />
        <span className="seat-name">{player ? player.displayName : colorNames[color]}</span>
        {player && (
          <span className="seat-elo mono">
            {player.elo}{player.provisional ? '?' : ''}
          </span>
        )}
        {player && (
          <span className="seat-platform">{platformBadgeLabel[player.platform]}</span>
        )}
        {roleText && <span className="seat-role">{roleText}</span>}
        {player && (
          <span
            className={`presence-dot${connected ? ' is-online' : ' is-offline'}`}
            title={connected ? 'Connected' : 'Disconnected'}
          />
        )}
        {graceSecondsLeft !== null && (
          <span className="seat-pill seat-grace mono">
            Offline · {graceSecondsLeft}s
          </span>
        )}
      </div>
      <div className="seat-status" aria-live={isTurn || status.kind !== 'active' ? 'polite' : undefined}>
        {statusPill}
        {clocks && (
          <MatchClock
            color={color}
            clocks={clocks}
            serverClockOffsetMs={serverClockOffsetMs}
            ended={!ready}
          />
        )}
      </div>
    </div>
  )
})
