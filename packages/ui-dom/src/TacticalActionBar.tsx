import { memo } from 'react'
import type { FirePreview } from '@chess12/engine/fire'
import {
  pieceAt, remainingResurrections, squareName,
  type Action, type DragonAction, type DragonFireTiming, type GameState, type Piece,
} from '@chess12/engine/model'
import { actionFireRisk, resurrectionBlock } from '@chess12/engine/rules'
import { colorNames, nameOf, pieceDescriptions, timingLabels } from '@chess12/ui-core'
import { PieceGlyph } from './PieceGlyph.js'

function PreviewDetails({ game, preview }: { game: GameState; preview: FirePreview }) {
  const canceled = preview.canceledBy.length > 0
  const occupants = preview.cells.filter(cell => cell.pieceId)
  return (
    <div className={`ability-preview${canceled ? ' ability-canceled' : ''}`} aria-live="polite">
      <p>
        {canceled
          ? <strong>The Shielder cancels the entire Fire Breath.</strong>
          : preview.cells.length
            ? 'Fire preview · 2 turns on ignition.'
            : 'The cone is outside the board.'}
      </p>
      {occupants.length > 0 && (
        <ul className="fire-preview-list">
          {occupants.map(cell => {
            const piece = game.pieces[cell.pieceId!]
            const effect =
              cell.effect === 'shielder'
                ? 'cancels fire'
                : canceled
                  ? 'unaffected'
                  : cell.effect === 'ally'
                    ? 'immune'
                    : cell.effect === 'king'
                      ? 'in check once ignited'
                      : 'exposed to fire'
            return (
              <li key={cell.pieceId}>
                <span className="mono">{squareName(cell.square)}</span> · {colorNames[piece.color]} {nameOf(piece.type)} ({effect})
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

interface TacticalActionBarProps {
  game: GameState
  selected?: Piece
  allActions: readonly Action[]
  timing: DragonFireTiming
  preview?: FirePreview
  pending: DragonAction | null
  ready: boolean
  idleText?: string
  onChangeTiming: (timing: DragonFireTiming) => void
  onConfirmPending: (action: DragonAction) => void
  onCancelPending: () => void
  onTriggerAction: (action: Action) => void
}

export const TacticalActionBar = memo(function TacticalActionBar({
  game,
  selected,
  allActions,
  timing,
  preview,
  pending,
  ready,
  idleText,
  onChangeTiming,
  onConfirmPending,
  onCancelPending,
  onTriggerAction,
}: TacticalActionBarProps) {
  if (!selected) {
    return (
      <p className="empty-state inspector-idle">
        {idleText ?? (ready ? 'Select a piece to inspect moves or abilities.' : 'Match ended.')}
      </p>
    )
  }

  return (
    <div className="tactical-bar">
      <div className="selected-detail">
        <span className="action-glyph">
          <PieceGlyph type={selected.type} color={selected.color} />
        </span>
        <div>
          <h3>
            {nameOf(selected.type)} <span className="mono">{squareName(selected.currentSquare!)}</span>
          </h3>
          <p>{pieceDescriptions[selected.type]}</p>
        </div>
      </div>

      {selected.type === 'dragon' && (
        <>
          <div className="timing-controls" role="group" aria-label="Dragon fire timing">
            {(['none', 'before', 'after'] as const).map(choice => (
              <button
                type="button"
                key={choice}
                aria-pressed={timing === choice}
                onClick={() => onChangeTiming(choice)}
                disabled={
                  !allActions.some(
                    action => action.kind === 'dragon' && action.pieceId === selected.id && action.fireTiming === choice,
                  )
                }
              >
                {timingLabels[choice]}
              </button>
            ))}
          </div>
          {preview ? (
            <PreviewDetails game={game} preview={preview} />
          ) : (
            timing === 'after' && <p className="ability-preview">Choose a destination square to preview the fire cone.</p>
          )}
          {pending && (
            <div className="fire-confirm">
              <p>
                Dragon destination: <strong className="mono">{squareName(pending.destination)}</strong>
              </p>
              {actionFireRisk(game, pending) && (
                <p className="fire-risk-warning">
                  The Dragon will be destroyed when active fire expires on this turn.
                </p>
              )}
              <button type="button" className="primary-button" onClick={() => onConfirmPending(pending)}>
                Confirm dragon turn
              </button>
              <button type="button" className="text-button" onClick={onCancelPending}>
                Cancel destination
              </button>
            </div>
          )}
        </>
      )}

      {selected.type === 'shielder' && (
        <div className="ability-preview">
          <span className="legend-shield" /> Faces {selected.color === 'white' ? 'rank 12' : 'rank 1'}. The dashed line
          marks its frontal guard. A Shielder in any square of a new cone cancels the entire fire.
        </div>
      )}

      {selected.type === 'necromancer' && (
        <>
          <h3 className="ability-heading">Resurrect an ally</h3>
          {game.graveyard[game.currentPlayer].length ? (
            <ul className="revive-list">
              {game.graveyard[game.currentPlayer].map(id => {
                const piece = game.pieces[id]
                const action = allActions.find(
                  candidate =>
                    candidate.kind === 'resurrect' &&
                    candidate.necromancerId === selected.id &&
                    candidate.revivedPieceId === id,
                )
                const spawn = squareName(piece.spawnSquare)
                const occupied = Boolean(pieceAt(game, piece.spawnSquare))
                const remaining = remainingResurrections(game, piece.color, piece.baseType)
                const block = resurrectionBlock(game, piece)
                const hint = action
                  ? actionFireRisk(game, action)
                    ? 'Fire will destroy this piece on revival'
                    : 'Ready to revive'
                  : block === 'quota'
                    ? 'Quota exhausted'
                    : block === 'occupied'
                      ? 'Spawn occupied'
                      : block === 'no-necromancer'
                        ? 'No living Necromancer'
                        : block === 'ineligible'
                          ? 'Ineligible'
                          : 'King would be in check'
                return (
                  <li key={id}>
                    <button type="button" disabled={!action} onClick={() => { if (action) onTriggerAction(action) }}>
                      <span className="revive-glyph">
                        <PieceGlyph type={piece.baseType} color={piece.color} />
                      </span>
                      <span>
                        <strong>
                          {nameOf(piece.baseType)} · <span className="mono">{spawn}</span>
                        </strong>
                        <small>
                          {occupied ? 'Occupied spawn' : 'Empty spawn'} · {remaining} quota left
                        </small>
                        <small>{hint}</small>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="empty-state">No allies in your graveyard.</p>
          )}
        </>
      )}
    </div>
  )
})
