import { memo } from 'react'
import {
  RESURRECTION_LIMIT, RESURRECTION_TYPES, remainingResurrections, squareName,
  type Color, type GameState,
} from '@chess12/engine/model'
import { livingNecromancers, resurrectionBlock } from '@chess12/engine/rules'
import { colorNames, nameOf } from '@chess12/ui-core'
import { PieceGlyph } from './PieceGlyph.js'

export const Graveyard = memo(function Graveyard({
  game,
  color,
  highlightRevivable = false,
}: {
  game: GameState
  color: Color
  highlightRevivable?: boolean
}) {
  const ids = game.graveyard[color]
  const necromancers = livingNecromancers(game, color).length
  return (
    <div className="graveyard">
      <div className="graveyard-label">
        <span>{colorNames[color]}</span>
        <span className="graveyard-meta">
          <span className="graveyard-necro" title={`${necromancers} living Necromancer${necromancers === 1 ? '' : 's'}`}>
            N:{necromancers}
          </span>
          <span className="count">{ids.length}</span>
        </span>
      </div>
      {ids.length ? (
        <ul className="captured-pieces">
          {ids.map(id => {
            const piece = game.pieces[id]
            const canRevive = highlightRevivable && resurrectionBlock(game, piece) === null
            const title = `${colorNames[color]} ${nameOf(piece.type)} · ${squareName(piece.spawnSquare)}`
            return (
              <li key={id} title={title} aria-label={title} className={canRevive ? 'revivable-ready' : undefined}>
                <span className="captured-glyph">
                  <PieceGlyph type={piece.type} color={color} />
                </span>
                <span className="mono">{squareName(piece.spawnSquare)}</span>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="empty-state graveyard-empty">None</p>
      )}
    </div>
  )
})

export const Quotas = memo(function Quotas({ game }: { game: GameState }) {
  return (
    <details className="quota-panel">
      <summary>Resurrection quotas</summary>
      <table className="match-stats-table" aria-label="Remaining resurrection quota">
        <thead>
          <tr>
            <th scope="col">Piece type</th>
            <th scope="col">White</th>
            <th scope="col">Black</th>
          </tr>
        </thead>
        <tbody>
          {RESURRECTION_TYPES.map(type => (
            <tr key={type}>
              <th scope="row">{nameOf(type)}</th>
              <td>
                {remainingResurrections(game, 'white', type)}/{RESURRECTION_LIMIT[type]}
              </td>
              <td>
                {remainingResurrections(game, 'black', type)}/{RESURRECTION_LIMIT[type]}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
})
