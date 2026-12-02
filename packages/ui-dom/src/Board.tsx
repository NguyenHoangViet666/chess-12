import {
  memo, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode,
} from 'react'
import { isBurnable, turnsRemaining, type FirePreview } from '@chess12/engine/fire'
import {
  BOARD_SIZE, pieceAt, sameSquare, squareName,
  type Color, type FireEffect, type GameState, type PieceType, type Square,
} from '@chess12/engine/model'
import { kingOf } from '@chess12/engine/rules'
import {
  stepSquareByKey, toVisualCol, toVisualRow, visualFiles, visualRanks,
  type BoardOrientation, type VfxTier,
} from '@chess12/ui-core'
import { BoardVfxCanvas, type BoardVfxHandle } from './BoardVfxCanvas.js'
import { PieceGlyph } from './PieceGlyph.js'

const ownerNames = { white: 'White', black: 'Black' }

interface Props {
  game: GameState
  orientation?: BoardOrientation
  selected?: Square | null
  destinations: Map<string, { captures: boolean; fireRisk: boolean }>
  preview?: FirePreview
  axis: Square[]
  pending?: Square
  hintSquares?: { from: Square | null; to: Square } | null
  premoveSquares?: { from: Square; to: Square } | null
  premoveColor?: Color | null
  vfxTier?: VfxTier
  vfxRef?: React.Ref<BoardVfxHandle>
  onSquare: (square: Square) => void
  onHover?: (square: Square | null) => void
}

interface BurnGhost {
  key: string
  type: PieceType
  color: Color
  square: Square
}

function resolveSquareButton(target: EventTarget | null): {
  button: HTMLButtonElement
  name: string
  square: Square
} | null {
  if (!(target instanceof Element)) return null
  const button = target.closest<HTMLButtonElement>('button[data-square]')
  if (!button) return null
  const name = button.dataset.square
  const file = Number(button.dataset.file)
  const rank = Number(button.dataset.rank)
  if (!name || !Number.isInteger(file) || !Number.isInteger(rank)) return null
  return { button, name, square: { file, rank } }
}

export const Board = memo(function Board({
  game,
  orientation = 'white',
  selected,
  destinations,
  preview,
  axis,
  pending,
  hintSquares,
  premoveSquares,
  premoveColor,
  vfxTier = 'full',
  vfxRef,
  onSquare,
  onHover,
}: Props) {
  const [focusSquare, setFocusSquare] = useState('A12')
  const surfaceRef = useRef<HTMLDivElement>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const lastPointerSquareRef = useRef<string | null>(null)
  const spriteRefs = useRef(new Map<string, HTMLDivElement>())
  const shadowRefs = useRef(new Map<string, HTMLDivElement>())
  const prevHistoryLenRef = useRef(game.moveHistory.length)
  const [burnGhosts, setBurnGhosts] = useState<BurnGhost[]>([])

  // PointerEvents drag state
  const dragStateRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originSq: Square
    originName: string
    pieceType: PieceType
    pieceColor: Color
    active: boolean
    isTouch: boolean
  } | null>(null)
  const suppressClickRef = useRef(false)
  const [dragVisual, setDragVisual] = useState<{
    pieceType: PieceType
    pieceColor: Color
    x: number
    y: number
    size: number
  } | null>(null)

  if (!onHover) {
    lastPointerSquareRef.current = null
  }

  const ranks = useMemo(() => visualRanks(orientation), [orientation])
  const files = useMemo(() => visualFiles(orientation), [orientation])

  const currentKing = game.status.kind === 'checkmate' || (game.status.kind === 'active' && game.status.inCheck)
    ? kingOf(game, game.currentPlayer)?.currentSquare
    : null
  const last = game.moveHistory.at(-1)
  const previewCells = useMemo(() => new Map(preview?.cells.map(cell => [squareName(cell.square), cell])), [preview])
  const canceled = Boolean(preview?.canceledBy.length)
  const axisNames = useMemo(() => new Set(axis.map(squareName)), [axis])

  const activeFire = useMemo(() => {
    const map = new Map<string, { effect: FireEffect; remaining: number }[]>()
    for (const effect of game.fireState.effects) {
      const remaining = turnsRemaining(effect, game.fireState.currentTurnIndex)
      if (!remaining) continue
      const name = squareName(effect.square)
      const active = map.get(name) ?? []
      active.push({ effect, remaining })
      map.set(name, active)
    }
    return map
  }, [game.fireState])

  const livingPieces = useMemo(
    () =>
      Object.values(game.pieces)
        .filter(piece => piece.currentSquare !== null)
        .sort((a, b) => a.id.localeCompare(b.id)),
    [game.pieces],
  )

  const lastMovedPieceId = useMemo(() => {
    if (!last) return null
    if (last.action.kind === 'resurrect') return last.action.revivedPieceId
    if (last.action.kind === 'castle') return kingOf(game, last.color)?.id ?? null
    return last.action.pieceId
  }, [game, last])

  useLayoutEffect(() => {
    const prevLen = prevHistoryLenRef.current
    const currLen = game.moveHistory.length
    prevHistoryLenRef.current = currLen
    if (currLen !== prevLen + 1 || currLen === 0) return

    const reducedMotion =
      vfxTier === 'minimal' ||
      (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    if (reducedMotion) return

    const turn = game.moveHistory[currLen - 1]
    if (turn.action.kind === 'resurrect') {
      const sprite = spriteRefs.current.get(turn.action.revivedPieceId)
      sprite?.animate(
        [
          { transform: 'translateY(26%) scale(0.3)', opacity: 0 },
          { transform: 'translateY(-7%) scale(1.09)', opacity: 1, offset: 0.68 },
          { transform: 'translateY(0) scale(1)', opacity: 1 },
        ],
        { duration: 440, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      )
      return
    }

    if (turn.action.kind === 'move' || turn.action.kind === 'dragon') {
      if (turn.pieceType === 'knight' || turn.pieceType === 'dragon') {
        const sprite = spriteRefs.current.get(turn.action.pieceId)
        const shadow = shadowRefs.current.get(turn.action.pieceId)
        sprite?.animate(
          [
            { transform: 'translateY(0) scale(1)' },
            { transform: 'translateY(-34%) scale(1.25)', offset: 0.48 },
            { transform: 'translateY(0) scale(1)' },
          ],
          { duration: 270, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        )
        shadow?.animate(
          [
            { transform: 'scale(1)', opacity: 0.5 },
            { transform: 'scale(0.68)', opacity: 0.22, offset: 0.48 },
            { transform: 'scale(1)', opacity: 0.5 },
          ],
          { duration: 270, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        )
      }
    }
  }, [game.moveHistory, vfxTier])

  useEffect(() => {
    if (!last || last.fire.captures.length === 0) return
    const reducedMotion =
      vfxTier === 'minimal' ||
      (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    if (reducedMotion) return

    const ghosts: BurnGhost[] = last.fire.captures.map((cap, idx) => {
      const piece = game.pieces[cap.pieceId]
      return {
        key: `${game.fireState.currentTurnIndex}-${cap.pieceId}-${idx}`,
        type: piece.type,
        color: piece.color,
        square: cap.square,
      }
    })
    setBurnGhosts(ghosts)
    const timer = window.setTimeout(() => setBurnGhosts([]), 480)
    return () => window.clearTimeout(timer)
  }, [game.fireState.currentTurnIndex, game.pieces, last, vfxTier])

  function navigate(event: KeyboardEvent<HTMLDivElement>, square: Square) {
    const nextSq = stepSquareByKey(square, event.key, orientation)
    if (!nextSq) return
    event.preventDefault()
    const next = squareName(nextSq)
    setFocusSquare(next)
    surfaceRef.current?.querySelector<HTMLButtonElement>(`button[data-square="${next}"]`)?.focus()
  }

  function handleSurfaceClick(event: MouseEvent<HTMLDivElement>) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    const resolved = resolveSquareButton(event.target)
    if (resolved) onSquare(resolved.square)
  }

  function squareFromClientXY(clientX: number, clientY: number, isTouch: boolean): Square | null {
    const surface = surfaceRef.current
    if (!surface) return null
    const rect = surface.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const sqSize = rect.width / BOARD_SIZE
    const adjustedY = isTouch ? clientY - sqSize * 0.8 : clientY
    const col = Math.floor((clientX - rect.left) / (rect.width / BOARD_SIZE))
    const row = Math.floor((adjustedY - rect.top) / (rect.height / BOARD_SIZE))
    if (col < 0 || col >= BOARD_SIZE || row < 0 || row >= BOARD_SIZE) return null
    return {
      file: orientation === 'white' ? col : BOARD_SIZE - 1 - col,
      rank: orientation === 'white' ? BOARD_SIZE - 1 - row : row,
    }
  }

  function handleSurfacePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    const resolved = resolveSquareButton(event.target)
    if (!resolved) return
    const piece = pieceAt(game, resolved.square)
    const canDragPiece = piece && (piece.color === game.currentPlayer || piece.color === premoveColor)
    if (!canDragPiece) return

    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originSq: resolved.square,
      originName: resolved.name,
      pieceType: piece.type,
      pieceColor: piece.color,
      active: false,
      isTouch: event.pointerType === 'touch',
    }
  }

  function handleSurfacePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragStateRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const surface = surfaceRef.current
    if (!surface) return

    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.active && Math.hypot(dx, dy) > 8) {
      drag.active = true
      try {
        surface.setPointerCapture(event.pointerId)
      } catch {
        // ignore capture issues in synthetic tests
      }
      if (!sameSquare(selected, drag.originSq)) {
        onSquare(drag.originSq)
      }
    }

    if (drag.active) {
      const rect = surface.getBoundingClientRect()
      const sqSize = rect.width / BOARD_SIZE
      const visualOffsetY = drag.isTouch ? -sqSize * 0.8 : 0
      setDragVisual({
        pieceType: drag.pieceType,
        pieceColor: drag.pieceColor,
        x: event.clientX - rect.left,
        y: event.clientY - rect.top + visualOffsetY,
        size: sqSize * 1.12,
      })
      if (onHover) {
        const hoverSq = squareFromClientXY(event.clientX, event.clientY, drag.isTouch)
        onHover(hoverSq)
      }
    }
  }

  function handleSurfacePointerUp(event: PointerEvent<HTMLDivElement>) {
    const drag = dragStateRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragStateRef.current = null
    setDragVisual(null)

    if (!drag.active) return
    suppressClickRef.current = true
    const dropSq = squareFromClientXY(event.clientX, event.clientY, drag.isTouch)
    if (dropSq && !sameSquare(dropSq, drag.originSq)) {
      onSquare(dropSq)
    }
  }

  function handleSurfacePointerOver(event: PointerEvent<HTMLDivElement>) {
    if (!onHover || dragStateRef.current?.active) {
      if (!onHover) lastPointerSquareRef.current = null
      return
    }
    const resolved = resolveSquareButton(event.target)
    if (!resolved || resolved.name === lastPointerSquareRef.current) return
    lastPointerSquareRef.current = resolved.name
    onHover(resolved.square)
  }

  function handleSurfaceFocus(event: FocusEvent<HTMLDivElement>) {
    const resolved = resolveSquareButton(event.target)
    if (!resolved) return
    setFocusSquare(resolved.name)
    onHover?.(resolved.square)
  }

  function handleSurfaceKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const resolved = resolveSquareButton(event.target)
    if (resolved) navigate(event, resolved.square)
  }

  const squareButtons: ReactNode[] = []
  const hudCells: ReactNode[] = []

  for (const rank of ranks) {
    for (const { index: file } of files) {
      const square = { file, rank }
      const name = squareName(square)
      const piece = pieceAt(game, square)
      const legal = destinations.get(name)
      const projected = previewCells.get(name)
      const active = activeFire.get(name) ?? []
      const hasWhiteFire = active.some(({ effect }) => effect.owner === 'white')
      const hasBlackFire = active.some(({ effect }) => effect.owner === 'black')
      const imminentFire = active.some(({ remaining }) => remaining === 1)
      const exposed = Boolean(
        piece &&
          active.some(
            ({ effect }) =>
              isBurnable(piece, effect.owner) || (piece.type === 'king' && piece.color !== effect.owner),
          ),
      )
      const isSelected = sameSquare(selected, square)
      const isChecked = sameSquare(currentKing, square)
      const isLast = sameSquare(last?.from, square) || sameSquare(last?.to, square)
      const isHintFrom = hintSquares ? sameSquare(hintSquares.from, square) : false
      const isHintTo = hintSquares ? sameSquare(hintSquares.to, square) : false
      const isPremove = premoveSquares
        ? sameSquare(premoveSquares.from, square) || sameSquare(premoveSquares.to, square)
        : false

      const className = [
        'square',
        (file + rank) % 2 === 0 ? 'square-dark' : 'square-light',
        isSelected && 'square-selected',
        isLast && 'square-last',
        isChecked && 'square-checked',
        isHintFrom && 'square-hint-from',
        isHintTo && 'square-hint-to',
        isPremove && 'square-premove',
        active.length > 0 && 'square-burning',
        hasWhiteFire && 'square-burning-white',
        hasBlackFire && 'square-burning-black',
        imminentFire && 'square-burning-imminent',
        active.length > 1 && 'square-overlap',
        projected && (canceled ? 'preview-canceled' : 'preview-cone'),
        axisNames.has(name) && 'guard-axis',
        sameSquare(pending, square) && 'square-pending',
      ]
        .filter(Boolean)
        .join(' ')

      const label = [
        name,
        piece && `${piece.color} ${piece.type}`,
        isChecked && 'in check',
        legal && (legal.captures ? 'legal capture' : 'legal move'),
        legal?.fireRisk && 'this move loses the piece when fire expires',
        ...active.map(
          ({ effect, remaining }) =>
            `${ownerNames[effect.owner]} fire, ${remaining} ${remaining === 1 ? 'turn' : 'turns'} remaining`,
        ),
        exposed && (piece?.type === 'king' ? 'King threatened by active fire' : 'piece at risk from active fire'),
        projected &&
          (canceled
            ? projected.effect === 'shielder'
              ? 'Shielder blocks the entire fire preview'
              : 'canceled fire preview'
            : `fire preview${projected.effect === 'threatened' ? ', piece would be exposed' : ''}`),
      ]
        .filter(Boolean)
        .join(', ')

      squareButtons.push(
        <button
          key={name}
          type="button"
          className={className}
          aria-label={label}
          aria-pressed={isSelected}
          tabIndex={name === focusSquare ? 0 : -1}
          data-square={name}
          data-file={file}
          data-rank={rank}
        >
          {legal && <span className={legal.captures ? 'capture-marker' : 'move-marker'} aria-hidden="true" />}
        </button>,
      )

      const showDanger = Boolean(legal?.fireRisk || exposed)
      const showShielder = projected?.effect === 'shielder'
      if (active.length || showDanger || showShielder) {
        const vx = toVisualCol(file, orientation)
        const vy = toVisualRow(rank, orientation)
        hudCells.push(
          <div
            key={`hud-${name}`}
            className="hud-cell"
            style={{ transform: `translate3d(${vx * 100}%, ${vy * 100}%, 0)` }}
          >
            {showDanger && <span className="fire-danger">!</span>}
            {showShielder && (
              <span className="preview-shielder">
                <svg className="hud-shield-icon" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                  <path d="M6 1 10.5 2.7V5.8C10.5 8.4 8.6 10.2 6 11 3.4 10.2 1.5 8.4 1.5 5.8V2.7L6 1Z" />
                </svg>
              </span>
            )}
            {active.length > 0 && (
              <span className="square-fire-badges">
                {active.map(({ effect, remaining }) => (
                  <span key={effect.id} className={`fire-badge fire-badge-${effect.owner}`}>
                    {effect.owner === 'white' ? 'W' : 'B'}
                    {remaining}
                  </span>
                ))}
              </span>
            )}
          </div>,
        )
      }
    }
  }

  return (
    <div className="board-layout">
      <div className="rank-labels" aria-hidden="true">
        {ranks.map(rank => (
          <span key={rank}>{rank + 1}</span>
        ))}
      </div>
      <div
        ref={boardRef}
        className="board"
        role="group"
        aria-label="12 by 12 chessboard"
        onPointerLeave={() => {
          lastPointerSquareRef.current = null
          onHover?.(null)
        }}
        onBlur={event => {
          if (!event.relatedTarget || !event.currentTarget.contains(event.relatedTarget)) {
            lastPointerSquareRef.current = null
            onHover?.(null)
          }
        }}
      >
        <div
          ref={surfaceRef}
          className="board-surface"
          onClick={handleSurfaceClick}
          onPointerDown={handleSurfacePointerDown}
          onPointerMove={handleSurfacePointerMove}
          onPointerUp={handleSurfacePointerUp}
          onPointerCancel={() => {
            dragStateRef.current = null
            setDragVisual(null)
          }}
          onPointerOver={handleSurfacePointerOver}
          onFocus={handleSurfaceFocus}
          onKeyDown={handleSurfaceKeyDown}
        >
          {squareButtons}
        </div>

        <div className="pieces-layer" aria-hidden="true">
          {livingPieces.map(piece => {
            const sq = piece.currentSquare!
            const name = squareName(sq)
            const active = activeFire.get(name) ?? []
            const exposed = active.some(
              ({ effect }) => isBurnable(piece, effect.owner) || (piece.type === 'king' && piece.color !== effect.owner),
            )
            const isSelected = sameSquare(selected, sq)
            const isLastMoved = piece.id === lastMovedPieceId
            const vx = toVisualCol(sq.file, orientation)
            const vy = toVisualRow(sq.rank, orientation)
            const actorClass = [
              'piece-actor',
              isSelected && 'piece-actor-selected',
              isLastMoved && 'piece-actor-recent',
              exposed && 'piece-actor-exposed',
            ]
              .filter(Boolean)
              .join(' ')

            return (
              <div
                key={piece.id}
                className={actorClass}
                style={{ transform: `translate3d(${vx * 100}%, ${vy * 100}%, 0)` }}
              >
                <div
                  className="piece-ground-shadow"
                  ref={el => {
                    if (el) shadowRefs.current.set(piece.id, el)
                    else shadowRefs.current.delete(piece.id)
                  }}
                />
                <div
                  className="piece-sprite"
                  ref={el => {
                    if (el) spriteRefs.current.set(piece.id, el)
                    else spriteRefs.current.delete(piece.id)
                  }}
                >
                  <PieceGlyph type={piece.type} color={piece.color} />
                </div>
              </div>
            )
          })}

          {burnGhosts.map(ghost => (
            <div
              key={ghost.key}
              className="piece-actor piece-burn-ghost"
              style={{
                transform: `translate3d(${toVisualCol(ghost.square.file, orientation) * 100}%, ${
                  toVisualRow(ghost.square.rank, orientation) * 100
                }%, 0)`,
              }}
            >
              <div className="piece-sprite">
                <PieceGlyph type={ghost.type} color={ghost.color} />
              </div>
            </div>
          ))}
        </div>

        <BoardVfxCanvas ref={vfxRef} game={game} preview={preview} orientation={orientation} vfxTier={vfxTier} />

        <div className="board-hud-layer" aria-hidden="true">
          {hudCells}
        </div>

        {dragVisual && (
          <div
            className="drag-ghost"
            aria-hidden="true"
            style={{
              width: dragVisual.size,
              height: dragVisual.size,
              transform: `translate3d(${dragVisual.x - dragVisual.size * 0.5}px, ${
                dragVisual.y - dragVisual.size * 0.5
              }px, 0)`,
            }}
          >
            <PieceGlyph type={dragVisual.pieceType} color={dragVisual.pieceColor} />
          </div>
        )}
      </div>
      <div className="file-labels" aria-hidden="true">
        {files.map(file => (
          <span key={file.index}>{file.label}</span>
        ))}
      </div>
    </div>
  )
})
