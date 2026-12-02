import { memo, useMemo } from 'react'
import type { GameState } from '@chess12/engine/model'
import { formatMoveRecord, groupPairedTurns } from '@chess12/ui-core'
import { Icon } from './Icon.js'
import { PieceGlyph } from './PieceGlyph.js'

export const History = memo(function History({
  game,
  activePly,
  onSelectPly,
}: {
  game: GameState
  activePly?: number
  onSelectPly?: (plyIndex: number) => void
}) {
  const pairs = useMemo(() => groupPairedTurns(game.moveHistory), [game.moveHistory])
  const latestPly = activePly ?? game.moveHistory.length - 1

  return (
    <div className="history-body">
      {pairs.length ? (
        <ol className="history-list" reversed aria-label="Move list">
          {pairs.map(pair => (
            <li key={`${pair.fullMoveNumber}-${pair.white?.plyIndex ?? pair.black?.plyIndex}`} className="history-pair">
              <span className="history-num">{pair.fullMoveNumber}.</span>
              {[pair.white, pair.black].map((entry, idx) => {
                if (!entry) return <div key={`empty-${idx}`} className="history-ply is-empty" aria-hidden="true">—</div>
                const { coord, tags } = formatMoveRecord(game, entry.turn)
                const cls = `history-ply${entry.plyIndex === latestPly ? ' is-latest' : ''}`
                const inner = (
                  <>
                    <span className="history-glyph">
                      <PieceGlyph type={entry.turn.pieceType} color={entry.turn.color} />
                    </span>
                    <span className="history-move" title={entry.turn.description} aria-label={entry.turn.description}>
                      <span className="history-coord">{coord}</span>
                      {tags.length > 0 && (
                        <span className="history-meta">
                          {tags.map((tag, tagIdx) => (
                            <span key={tagIdx} className="history-tag">
                              {tag.icon === 'flame' && <Icon name="flame" />}
                              <span>{tag.text}</span>
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                  </>
                )
                return onSelectPly ? (
                  <button
                    key={entry.plyIndex}
                    type="button"
                    className={`${cls} is-clickable`}
                    onClick={() => onSelectPly(entry.plyIndex)}
                  >
                    {inner}
                  </button>
                ) : (
                  <div key={entry.plyIndex} className={cls}>
                    {inner}
                  </div>
                )
              })}
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty-state console-empty">No moves played yet.</p>
      )}
    </div>
  )
})
