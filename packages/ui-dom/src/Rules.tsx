import { useEffect, useId, useRef, type ReactNode } from 'react'
import { RULESET_VERSION, squareName, type GameState } from '@chess12/engine/model'
import { colorNames, nameOf } from '@chess12/ui-core'
import { Icon } from './Icon.js'
import { PieceGlyph } from './PieceGlyph.js'

export function Dialog({
  title,
  wide = false,
  onClose,
  children,
}: {
  title: string
  wide?: boolean
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!opener.current && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement
    }
    dialog?.showModal()
    return () => {
      dialog?.close()
      queueMicrotask(() => {
        if (!dialog?.open && opener.current?.isConnected && document.activeElement === document.body) {
          opener.current.focus()
        }
      })
    }
  }, [])
  function dismiss() {
    ref.current?.close()
    opener.current?.focus()
    onClose()
  }
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={`dialog${wide ? ' dialog-wide' : ''}`}
      onClick={event => {
        if (event.target === ref.current) dismiss()
      }}
      onCancel={event => {
        event.preventDefault()
        dismiss()
      }}
    >
      <div className="dialog-frame">
        <div className="dialog-heading">
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon-button" aria-label="Close dialog" onClick={dismiss}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>
  )
}

export function FireNotice({ game }: { game: GameState }) {
  const fire = game.moveHistory.at(-1)?.fire
  if (!fire || (!fire.created.length && !fire.expired.length && !fire.canceledBy.length)) return null
  return (
    <div className="fire-notice" role="status" aria-atomic="true">
      {fire.canceledBy.length > 0 && (
        <p>
          <strong>Fire canceled.</strong> Shielder neutralized the entire cone.
        </p>
      )}
      {fire.created.length > 0 && (
        <p>
          <strong>Fire ignited for 2 turns.</strong> 1 turn remains after the Dragon completes its action.
        </p>
      )}
      {fire.expired.length > 0 && (
        <p>
          <strong>Fire expired.</strong>{' '}
          {fire.captures.length
            ? `${fire.captures
                .map(({ pieceId, square }) => {
                  const piece = game.pieces[pieceId]
                  return `${colorNames[piece.color]} ${nameOf(piece.type)} at ${squareName(square)}`
                })
                .join(', ')} destroyed.`
            : 'No pieces destroyed.'}
        </p>
      )}
    </div>
  )
}

export function Rules() {
  return (
    <div className="rules-copy">
      <p className="guide-lead">
        Play cross-platform online matches on a 12×12 tactical board, create private room invites, or share a local board. White moves first and checkmate wins. <span>Ruleset {RULESET_VERSION}</span>.
      </p>

      <div className="guide-units">
        <article className="guide-row">
          <div className="guide-row-head">
            <span className="guide-glyph">
              <PieceGlyph type="dragon" color="white" />
            </span>
            <div>
              <h3>Dragon</h3>
              <p className="guide-sub">Knight leap, 4-square fire cone</p>
            </div>
          </div>
          <ul>
            <li>
              Jumps like a Knight and may ignite a 4-square cone facing the enemy side (<strong>Move only</strong>,{' '}
              <strong>Fire first</strong>, or <strong>Fire after</strong>).
            </li>
            <li>
              Fire persists through your turn and your opponent’s response, then destroys enemy pieces still inside on
              expiration.
            </li>
            <li>Hostile active fire puts a King in check, though fire never destroys a King.</li>
          </ul>
        </article>

        <article className="guide-row">
          <div className="guide-row-head">
            <span className="guide-glyph">
              <PieceGlyph type="necromancer" color="black" />
            </span>
            <div>
              <h3>Necromancer</h3>
              <p className="guide-sub">King step, ally resurrection</p>
            </div>
          </div>
          <ul>
            <li>Moves 1 square in any direction, or spends the turn returning one captured ally to its empty starting square.</li>
            <li>
              Each side may revive up to <strong>3 Pawns</strong> and <strong>1</strong> of each other non-King piece;
              promoted Pawns return as Pawns.
            </li>
            <li>Requires at least one living Necromancer on the board.</li>
          </ul>
        </article>

        <article className="guide-row">
          <div className="guide-row-head">
            <span className="guide-glyph">
              <PieceGlyph type="shielder" color="white" />
            </span>
            <div>
              <h3>Shielder</h3>
              <p className="guide-sub">1–3 line slide, frontal guard &amp; fire ward</p>
            </div>
          </div>
          <ul>
            <li>Slides 1 to 3 squares orthogonally along a rank or file.</li>
            <li>Resists direct captures from the square directly ahead along its frontal file.</li>
            <li>Any Shielder inside a newly ignited fire cone cancels the entire attack; Shielders are immune to already active fire.</li>
          </ul>
        </article>
      </div>

      <div className="guide-grid">
        <section className="guide-note">
          <h3>Pawns &amp; Castling</h3>
          <p>
            Pawns start on ranks 3 and 10, keep their first double step and en passant, and promote to Queen, Rook,
            Bishop, or Knight. Castle from file G to I or E with an unmoved Rook along a clear, safe path.
          </p>
        </section>
        <section className="guide-note">
          <h3>Draws &amp; Progress</h3>
          <p>
            Stalemate, bare Kings, fivefold repetition, and 75 moves without progress end automatically. Claim a draw on
            threefold repetition or 50 moves, or agree mutually. Pawn moves, captures, and revivals reset the clock.
          </p>
        </section>
      </div>
    </div>
  )
}
