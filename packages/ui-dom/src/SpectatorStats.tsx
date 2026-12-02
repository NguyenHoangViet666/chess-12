import { memo, useMemo } from 'react'
import { COLORS, type GameState } from '@chess12/engine/model'
import { colorNames } from '@chess12/ui-core'

export const SpectatorStats = memo(function SpectatorStats({ game }: { game: GameState }) {
  const stats = useMemo(() => {
    const byColor = {
      white: { plies: 0, normalCaptures: 0, fireIgnitions: 0, burnCaptures: 0, revives: 0, shieldBlocks: 0 },
      black: { plies: 0, normalCaptures: 0, fireIgnitions: 0, burnCaptures: 0, revives: 0, shieldBlocks: 0 },
    }
    for (const turn of game.moveHistory) {
      const bucket = byColor[turn.color]
      bucket.plies += 1
      bucket.normalCaptures += turn.capturedIds.length
      if (turn.fire.created.length > 0) bucket.fireIgnitions += 1
      bucket.burnCaptures += turn.fire.captures.length
      if (turn.action.kind === 'resurrect') bucket.revives += 1
      if (turn.fire.canceledBy.length > 0) bucket.shieldBlocks += 1
    }
    return byColor
  }, [game.moveHistory])

  return (
    <table className="match-stats-table" aria-label="Live match statistics">
      <thead>
        <tr>
          <th>Metric</th>
          {COLORS.map(c => (
            <th key={c}>{colorNames[c]}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Moves</td>
          <td>{stats.white.plies}</td>
          <td>{stats.black.plies}</td>
        </tr>
        <tr>
          <td>Captures</td>
          <td>{stats.white.normalCaptures}</td>
          <td>{stats.black.normalCaptures}</td>
        </tr>
        <tr>
          <td>Dragon Ignitions</td>
          <td>{stats.white.fireIgnitions}</td>
          <td>{stats.black.fireIgnitions}</td>
        </tr>
        <tr>
          <td>Burn Captures</td>
          <td>{stats.white.burnCaptures}</td>
          <td>{stats.black.burnCaptures}</td>
        </tr>
        <tr>
          <td>Shielder Cancels</td>
          <td>{stats.white.shieldBlocks}</td>
          <td>{stats.black.shieldBlocks}</td>
        </tr>
        <tr>
          <td>Necro Revives</td>
          <td>{stats.white.revives}</td>
          <td>{stats.black.revives}</td>
        </tr>
      </tbody>
    </table>
  )
})
