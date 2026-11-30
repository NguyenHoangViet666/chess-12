import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Board } from './components/Board'
import { BotEngineHost, type BotHostActions, type HintSquares } from './components/BotEngineHost'
import { BotPanel } from './components/BotPanel'
import { createBotTelemetryStore } from './components/botTelemetryStore'
import { BOT_PROFILES, UI_DIFFICULTIES } from './bot/profiles'
import { BOT_TURN_MS, type BotDecision, type BotDifficulty } from './bot/protocol'
import { createMatchStats, recordAction, type SideStats } from './selfPlay/stats'
import { PieceGlyph, PieceGlyphDefs } from './components/PieceGlyph'
import { agreeDraw, applyAction, claimDraw, createSession, legalActions, undo, updateSession, type Session } from './engine/game'
import { shielderAxis, type FirePreview } from './engine/fire'
import { actionFireRisk, actionLanding, dragonPreview, livingNecromancers, resurrectionBlock } from './engine/rules'
import {
  RESURRECTION_LIMIT, RESURRECTION_TYPES, RULESET_VERSION,
  opposite, pieceAt, remainingResurrections, sameSquare, squareName,
  type Action, type Color, type DragonAction, type DragonFireTiming, type DrawReason,
  type GameState, type MoveAction, type Piece, type PieceType, type Square, type TurnRecord,
} from './engine/model'

const colorNames = { white: 'White', black: 'Black' }
const drawNames: Record<DrawReason, string> = {
  threefold: 'Threefold repetition', fivefold: 'Fivefold repetition',
  'fifty-move': '50-move rule', 'seventy-five-move': '75-move rule',
  'bare-kings': 'Only the kings remain', stalemate: 'Stalemate', agreement: 'Mutual agreement',
}
const timingLabels: Record<DragonFireTiming, string> = {
  none: 'Move only', before: 'Fire first', after: 'Fire after',
}
const descriptions: Record<PieceType, string> = {
  king: 'One square in any direction. Keep it out of check.',
  queen: 'Any distance along a rank, file or diagonal.',
  rook: 'Any distance along a rank or file.',
  bishop: 'Any distance along a diagonal.',
  knight: 'Jumps in an L shape.',
  pawn: 'Moves forward and captures diagonally.',
  dragon: 'Jumps like a Knight and can ignite a cone before or after moving.',
  necromancer: 'Moves one square in any direction. Reviving an ally spends one turn and one quota for its original piece type.',
  shielder: 'Slides up to three squares along a rank or file. Guards its exact front and cancels new fire in any cone it occupies.',
}
const nameOf = (value: string) => value[0].toUpperCase() + value.slice(1)
const modeNames = {
  local: 'Two players', white: 'Play White vs bot', black: 'Play Black vs bot', 'self-play': 'Bot vs bot',
} as const
const modeShortLabels = {
  local: '2P', white: 'White vs AI', black: 'Black vs AI', 'self-play': 'AI vs AI',
} as const
const botTimeOptions = [500, 1000, 1200, 1500, 2500, 5000, 10000, 15000, 30000] as const
function formatTimeOption(ms: number) {
  return ms >= 1000 ? `${ms / 1000} s` : `${ms} ms`
}
type MatchMode = keyof typeof modeNames
type DialogKind = 'rules' | 'restart' | 'draw' | { mode: MatchMode } | { risk: Action }
type ConsoleTab = 'moves' | 'engine' | 'graveyard'

const consoleTabOrder: readonly ConsoleTab[] = ['moves', 'engine', 'graveyard']

function rewindIndex(session: Session, mode: MatchMode) {
  if (mode === 'local') return session.past.length - 1

  for (let index = session.past.length - 1; index >= 0; index--) {
    const previous = session.past[index]
    if (mode === 'self-play') {
      if (previous.moveHistory.length < session.game.moveHistory.length) return index
    } else if (previous.currentPlayer === mode) {
      return index
    }
  }
  return -1
}

type IconName = 'undo' | 'restart' | 'book' | 'close' | 'brand' | 'sun' | 'moon' | 'spark' | 'pause' | 'play' | 'flame'

function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, string> = {
    undo: 'M9 14 4 9l5-5M4 9h9a6 6 0 0 1 0 12h-2',
    restart: 'M3 11a9 9 0 1 1 2.4 7M3 4v7h7',
    book: 'M12 5.5C9 3.5 6 3.5 2.5 5v14c3.5-1.5 6.5-1.5 9.5.5 3-2 6-2 9.5-.5V5C18 3.5 15 3.5 12 5.5Zm0 0v14',
    close: 'm6 6 12 12M18 6 6 18',
    brand: 'M12 2.5 20 6v5.5c0 4.8-3 8-8 10-5-2-8-5.2-8-10V6l8-3.5Zm-3 11.3h6m-6.8-2L9 8l3 2 3-2 .8 3.8',
    sun: 'M12 4V2m0 20v-2M4.93 4.93 3.51 3.51m16.98 16.98-1.42-1.42M4 12H2m20 0h-2M4.93 19.07l-1.42 1.42M20.49 3.51l-1.42 1.42M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
    moon: 'M20.35 15.35A9 9 0 0 1 8.65 3.65a9 9 0 1 0 11.7 11.7Z',
    spark: 'm12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z',
    pause: 'M9 6v12m6-12v12',
    play: 'm8 6 10 6-10 6V6Z',
    flame: 'M12 2.5c1.5 3.2 4.5 4.7 4.5 8.5a4.5 4.5 0 1 1-9 0c0-2 .9-3.6 2-4.8.4 1.6 1.5 2.4 2.5 2.6-.4-2-.1-4.3 0-6.3Z',
  }
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
}

function Dialog({ title, wide = false, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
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
  return <dialog ref={ref} aria-labelledby={id} className={`dialog${wide ? ' dialog-wide' : ''}`}
    onClick={event => { if (event.target === ref.current) dismiss() }}
    onCancel={event => { event.preventDefault(); dismiss() }}>
    <div className="dialog-frame">
      <div className="dialog-heading">
        <h2 id={id}>{title}</h2>
        <button type="button" className="icon-button" aria-label="Close dialog" onClick={dismiss}><Icon name="close" /></button>
      </div>
      <div className="dialog-body">
        {children}
      </div>
    </div>
  </dialog>
}

function Rules() {
  return <div className="rules-copy">
    <p className="guide-lead">
      Share a board locally, play against the AI engine, or watch AI vs AI. White moves first and checkmate wins. <span>Ruleset {RULESET_VERSION}</span>.
    </p>

    <div className="guide-units">
      <article className="guide-row">
        <div className="guide-row-head">
          <span className="guide-glyph"><PieceGlyph type="dragon" color="white" /></span>
          <div>
            <h3>Dragon</h3>
            <p className="guide-sub">Knight leap, 4-square fire cone</p>
          </div>
        </div>
        <ul>
          <li>Jumps like a Knight and may ignite a 4-square cone facing the enemy side (<strong>Move only</strong>, <strong>Fire first</strong>, or <strong>Fire after</strong>).</li>
          <li>Fire persists through your turn and your opponent’s response, then destroys enemy pieces still inside on expiration.</li>
          <li>Hostile active fire puts a King in check, though fire never destroys a King.</li>
        </ul>
      </article>

      <article className="guide-row">
        <div className="guide-row-head">
          <span className="guide-glyph"><PieceGlyph type="necromancer" color="black" /></span>
          <div>
            <h3>Necromancer</h3>
            <p className="guide-sub">King step, ally resurrection</p>
          </div>
        </div>
        <ul>
          <li>Moves 1 square in any direction, or spends the turn returning one captured ally to its empty starting square.</li>
          <li>Each side may revive up to <strong>3 Pawns</strong> and <strong>1</strong> of each other non-King piece; promoted Pawns return as Pawns.</li>
          <li>Requires at least one living Necromancer on the board.</li>
        </ul>
      </article>

      <article className="guide-row">
        <div className="guide-row-head">
          <span className="guide-glyph"><PieceGlyph type="shielder" color="white" /></span>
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
        <p>Pawns start on ranks 3 and 10, keep their first double step and en passant, and promote to Queen, Rook, Bishop, or Knight. Castle from file G to I or E with an unmoved Rook along a clear, safe path.</p>
      </section>
      <section className="guide-note">
        <h3>Draws &amp; Progress</h3>
        <p>Stalemate, bare Kings, fivefold repetition, and 75 moves without progress end automatically. Claim a draw on threefold repetition or 50 moves, or agree mutually in 2P. Pawn moves, captures, and revivals reset the clock.</p>
      </section>
    </div>
  </div>
}

const Graveyard = memo(function Graveyard({ game, color, highlightRevivable = false }: { game: GameState; color: Color; highlightRevivable?: boolean }) {
  const ids = game.graveyard[color]
  const necromancers = livingNecromancers(game, color).length
  return <div className="graveyard">
    <div className="graveyard-label">
      <span>{colorNames[color]}</span>
      <span className="graveyard-meta">
        <span className="graveyard-necro" title={`${necromancers} living Necromancer${necromancers === 1 ? '' : 's'}`}>N:{necromancers}</span>
        <span className="count">{ids.length}</span>
      </span>
    </div>
    {ids.length ? <ul className="captured-pieces">{ids.map(id => {
      const piece = game.pieces[id]
      const canRevive = highlightRevivable && resurrectionBlock(game, piece) === null
      const title = `${colorNames[color]} ${nameOf(piece.type)} · ${squareName(piece.spawnSquare)}`
      return <li key={id} title={title} aria-label={title} className={canRevive ? 'revivable-ready' : undefined}>
        <span className="captured-glyph"><PieceGlyph type={piece.type} color={color} /></span>
        <span className="mono">{squareName(piece.spawnSquare)}</span>
      </li>
    })}</ul> : <p className="empty-state graveyard-empty">None</p>}
  </div>
})

const Quotas = memo(function Quotas({ game }: { game: GameState }) {
  return <details className="quota-panel">
    <summary>Resurrection quotas</summary>
    <table className="match-stats-table" aria-label="Remaining resurrection quota">
      <thead><tr><th scope="col">Piece type</th><th scope="col">White</th><th scope="col">Black</th></tr></thead>
      <tbody>{RESURRECTION_TYPES.map(type => <tr key={type}>
        <th scope="row">{nameOf(type)}</th>
        <td>{remainingResurrections(game, 'white', type)}/{RESURRECTION_LIMIT[type]}</td>
        <td>{remainingResurrections(game, 'black', type)}/{RESURRECTION_LIMIT[type]}</td>
      </tr>)}</tbody>
    </table>
  </details>
})

function FireNotice({ game }: { game: GameState }) {
  const fire = game.moveHistory.at(-1)?.fire
  if (!fire || (!fire.created.length && !fire.expired.length && !fire.canceledBy.length)) return null
  return <div className="fire-notice" role="status" aria-atomic="true">
    {fire.canceledBy.length > 0 && <p><strong>Fire canceled.</strong> Shielder neutralized the entire cone.</p>}
    {fire.created.length > 0 && <p><strong>Fire ignited for 2 turns.</strong> 1 turn remains after the Dragon completes its action.</p>}
    {fire.expired.length > 0 && <p><strong>Fire expired.</strong> {fire.captures.length
      ? fire.captures.map(({ pieceId, square }) => {
        const piece = game.pieces[pieceId]
        return `${colorNames[piece.color]} ${nameOf(piece.type)} at ${squareName(square)}`
      }).join(', ') + ' destroyed.'
      : 'No pieces destroyed.'}</p>}
  </div>
}

function PreviewDetails({ game, preview }: { game: GameState; preview: FirePreview }) {
  const canceled = preview.canceledBy.length > 0
  const occupants = preview.cells.filter(cell => cell.pieceId)
  return <div className={`ability-preview${canceled ? ' ability-canceled' : ''}`} aria-live="polite">
    <p>{canceled
      ? <strong>The Shielder cancels the entire Fire Breath.</strong>
      : preview.cells.length ? 'Fire preview · 2 turns on ignition.' : 'The cone is outside the board.'}</p>
    {occupants.length > 0 && <ul className="fire-preview-list">{occupants.map(cell => {
      const piece = game.pieces[cell.pieceId!]
      const effect = cell.effect === 'shielder' ? 'cancels fire'
        : canceled ? 'unaffected'
        : cell.effect === 'ally' ? 'immune'
        : cell.effect === 'king' ? 'in check once ignited' : 'exposed to fire'
      return <li key={cell.pieceId}><span className="mono">{squareName(cell.square)}</span> · {colorNames[piece.color]} {nameOf(piece.type)} ({effect})</li>
    })}</ul>}
  </div>
}

interface PairedTurn {
  fullMoveNumber: number
  white?: { turn: TurnRecord; plyIndex: number }
  black?: { turn: TurnRecord; plyIndex: number }
}

interface MoveTag {
  text: string
  icon?: 'flame'
}

const promotionLetters = { queen: 'Q', rook: 'R', bishop: 'B', knight: 'N' } as const

function formatMoveRecord(game: GameState, turn: TurnRecord): { coord: string; tags: MoveTag[] } {
  const { action } = turn
  const coord = action.kind === 'resurrect'
    ? (turn.from ? `${squareName(turn.from)} · ${squareName(turn.to)}` : squareName(turn.to))
    : (turn.from ? `${squareName(turn.from)} → ${squareName(turn.to)}` : squareName(turn.to))

  const tags: MoveTag[] = []
  if (action.kind === 'castle') {
    tags.push({ text: action.side === 'kingSide' ? 'O-O' : 'O-O-O' })
  } else if (action.kind === 'resurrect') {
    tags.push({ text: `+ ${nameOf(game.pieces[action.revivedPieceId].baseType)}` })
  } else if (action.kind === 'move' && action.promotion) {
    tags.push({ text: `=${promotionLetters[action.promotion]}` })
  } else if (action.kind === 'dragon' && action.fireTiming !== 'none') {
    if (turn.fire.canceledBy.length > 0) tags.push({ icon: 'flame', text: 'warded' })
    else if (turn.fire.created.length > 0) tags.push({ icon: 'flame', text: action.fireTiming === 'before' ? 'pre' : 'post' })
    else tags.push({ icon: 'flame', text: '—' })
  }

  const normalCaptures = turn.capturedIds.filter(id => !turn.fire.captures.some(victim => victim.pieceId === id))
  for (const id of normalCaptures) {
    tags.push({ text: `× ${nameOf(game.pieces[id].type)}` })
  }
  if (turn.fire.captures.length > 0) {
    tags.push({
      icon: 'flame',
      text: `× ${turn.fire.captures.map(({ pieceId }) => nameOf(game.pieces[pieceId].type)).join(', ')}`,
    })
  }

  return { coord, tags }
}

const History = memo(function History({ game }: { game: GameState }) {
  const pairs = useMemo(() => {
    const grouped: PairedTurn[] = []
    game.moveHistory.forEach((turn, plyIndex) => {
      const last = grouped.at(-1)
      if (turn.color === 'white' || !last || last.fullMoveNumber !== turn.fullMoveNumber || last.black) {
        grouped.push({
          fullMoveNumber: turn.fullMoveNumber,
          [turn.color]: { turn, plyIndex },
        })
      } else {
        last.black = { turn, plyIndex }
      }
    })
    return grouped.reverse()
  }, [game.moveHistory])
  const latestPly = game.moveHistory.length - 1

  return <div className="history-body">
    {pairs.length
      ? <ol className="history-list" reversed aria-label="Move list">
        {pairs.map(pair => <li key={`${pair.fullMoveNumber}-${pair.white?.plyIndex ?? pair.black?.plyIndex}`} className="history-pair">
          <span className="history-num">{pair.fullMoveNumber}.</span>
          {[pair.white, pair.black].map((entry, idx) => {
            if (!entry) return <div key={`empty-${idx}`} className="history-ply is-empty" aria-hidden="true">—</div>
            const { coord, tags } = formatMoveRecord(game, entry.turn)
            return <div key={entry.plyIndex} className={`history-ply${entry.plyIndex === latestPly ? ' is-latest' : ''}`}>
              <span className="history-glyph"><PieceGlyph type={entry.turn.pieceType} color={entry.turn.color} /></span>
              <span className="history-move" title={entry.turn.description} aria-label={entry.turn.description}>
                <span className="history-coord">{coord}</span>
                {tags.length > 0 && <span className="history-meta">{tags.map((tag, tagIdx) => (
                  <span key={tagIdx} className="history-tag">
                    {tag.icon === 'flame' && <Icon name="flame" />}
                    <span>{tag.text}</span>
                  </span>
                ))}</span>}
              </span>
            </div>
          })}
        </li>)}
      </ol>
      : <p className="empty-state console-empty">No moves played yet.</p>}
  </div>
})

const spectatorStats = [
  ['Turns played', (side: SideStats) => side.plies],
  ['Movement captures', (side: SideStats) => side.normalCaptures],
  ['Dragon fire uses', (side: SideStats) => side.dragon.fireBefore + side.dragon.fireAfter],
  ['Pieces burned', (side: SideStats) => side.dragon.burnCaptures],
  ['Fire interceptions', (side: SideStats) => side.shielder.interceptedActivations],
  ['Resurrections', (side: SideStats) => side.resurrections],
] as const

const SpectatorStats = memo(function SpectatorStats({ session }: { session: Session }) {
  const stats = useMemo(() => {
    const totals = createMatchStats()
    session.past.forEach((before, index) => recordAction(totals, before, session.past[index + 1] ?? session.game))
    return totals
  }, [session])

  return <section className="console-subblock" aria-labelledby="match-stats-title">
    <h2 id="match-stats-title" className="subblock-heading">Match stats</h2>
    <table className="match-stats-table" aria-labelledby="match-stats-title">
      <thead><tr><th scope="col">Activity</th><th scope="col">White</th><th scope="col">Black</th></tr></thead>
      <tbody>{spectatorStats.map(([name, value]) =>
        <tr key={name}><th scope="row">{name}</th><td>{value(stats.white)}</td><td>{value(stats.black)}</td></tr>)}</tbody>
    </table>
  </section>
})

const EMPTY_AXIS: Square[] = []

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('chess12-theme') === 'light' ? 'light' : 'dark'
    } catch {
      return 'dark'
    }
  })
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    const meta = document.querySelector('meta[name="theme-color"]')
    meta?.setAttribute('content', theme === 'dark' ? '#121418' : '#f6f7f9')
    try {
      localStorage.setItem('chess12-theme', theme)
    } catch {
      // ignore storage errors
    }
  }, [theme])

  const [session, setSession] = useState(() => createSession())
  const [matchSeq, setMatchSeq] = useState(0)
  const [mode, setMode] = useState<MatchMode>('local')
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('moves')
  const [tabTouched, setTabTouched] = useState(false)
  const tabRefs = useRef<Record<ConsoleTab, HTMLButtonElement | null>>({
    moves: null,
    engine: null,
    graveyard: null,
  })
  const [whiteDifficulty, setWhiteDifficulty] = useState<BotDifficulty>('max')
  const [blackDifficulty, setBlackDifficulty] = useState<BotDifficulty>('max')
  const [botTime, setBotTime] = useState(BOT_TURN_MS)
  const [ponderEnabled, setPonderEnabled] = useState(true)
  const [showPvHint, setShowPvHint] = useState(true)
  const [selfPlayPaused, setSelfPlayPaused] = useState(false)
  const [selection, setSelection] = useState<string | null>(null)
  const [timing, setTiming] = useState<DragonFireTiming>('none')
  const [hover, setHover] = useState<Square | null>(null)
  const [pending, setPending] = useState<DragonAction>()
  const [promotion, setPromotion] = useState<MoveAction[]>([])
  const [dialog, setDialog] = useState<DialogKind | null>(null)
  const game = session.game
  const ready = game.status.kind === 'active'
  const selfPlay = mode === 'self-play'
  const human = mode === 'white' || mode === 'black' ? mode : null
  const botColor = human && opposite(human)
  const botTurn = ready && (selfPlay || game.currentPlayer === botColor)
  const playerTurn = ready && !botTurn
  const activeDifficulty = game.currentPlayer === 'white' ? whiteDifficulty : blackDifficulty
  const activeBotDifficulty = human ? (botColor === 'white' ? whiteDifficulty : blackDifficulty) : activeDifficulty
  const claims = game.status.kind === 'active' ? game.status.claimable : []
  const canUndo = rewindIndex(session, mode) >= 0

  const [telemetryStore] = useState(createBotTelemetryStore)
  const [hasTelemetry, setHasTelemetry] = useState(false)
  const [hintThinking, setHintThinking] = useState(false)
  const [hintSquares, setHintSquares] = useState<HintSquares | null>(null)
  const botActionsRef = useRef<BotHostActions | null>(null)
  const retryBot = useCallback(() => botActionsRef.current?.retry(), [])

  const onBotDecision = useCallback((position: GameState, decision: BotDecision) => {
    const next = decision.kind === 'play'
      ? applyAction(position, decision.action)
      : claimDraw(position, decision.reason)
    if (!next) return false
    // Make the accepted turn visible before another input can pause or undo it.
    flushSync(() => setSession(previous => previous.game === position ? updateSession(previous, next) : previous))
    return true
  }, [])

  const allActions = useMemo(() => playerTurn ? legalActions(game) : [], [game, playerTurn])
  const selected = playerTurn && selection ? game.pieces[selection] : undefined
  const options = useMemo(() => allActions.flatMap(action => {
    const landing = actionLanding(game, action)
    return landing?.pieceId === selection && (action.kind !== 'dragon' || action.fireTiming === timing)
      ? [{ action, ...landing, fireRisk: actionFireRisk(game, action) }] : []
  }), [allActions, game, selection, timing])
  const destinations = useMemo(
    () => new Map(options.map(({ square, captures, fireRisk }) => [squareName(square), { captures, fireRisk }])),
    [options],
  )
  const hovering = options.find(option => sameSquare(option.square, hover))?.action
  const previewAction = pending ?? (hovering?.kind === 'dragon' ? hovering : undefined)
  const preview = selected?.type === 'dragon' && timing !== 'none' && (timing === 'before' || previewAction)
    ? dragonPreview(game, selected, previewAction) : undefined
  const axis = useMemo(
    () => (selected?.type === 'shielder' ? shielderAxis(selected) : EMPTY_AXIS),
    [selected],
  )
  const trackHover = Boolean(selected?.type === 'dragon' && timing === 'after' && !pending)

  const hoverCtxRef = useRef({ destinations, hover })
  hoverCtxRef.current = { destinations, hover }
  const handleHover = useCallback((square: Square | null) => {
    const ctx = hoverCtxRef.current
    if (square === null) {
      if (ctx.hover !== null) setHover(null)
      return
    }
    if (ctx.destinations.has(squareName(square))) {
      setHover(prev => (sameSquare(prev, square) ? prev : square))
    } else if (ctx.hover !== null) {
      setHover(null)
    }
  }, [])

  function resetSelection() {
    setSelection(null)
    setTiming('none')
    setHover(null)
    setPending(undefined)
    setPromotion([])
  }

  function select(piece: Piece) {
    resetSelection()
    setSelection(piece.id)
    if (piece.type === 'dragon') {
      const first = allActions.find(action => action.kind === 'dragon' && action.pieceId === piece.id)
      if (first?.kind === 'dragon') setTiming(first.fireTiming)
    }
  }

  function openDialog(next: DialogKind) {
    botActionsRef.current?.pause()
    botActionsRef.current?.clearHint()
    setDialog(next)
  }

  function startMatch(nextMode = mode, { autoPlay = false } = {}) {
    botActionsRef.current?.reset()
    botActionsRef.current?.clearHint()
    setMatchSeq(prev => prev + 1)
    setMode(nextMode)
    if (!tabTouched) {
      setConsoleTab(nextMode === 'local' ? 'moves' : 'engine')
    }
    setSelfPlayPaused(nextMode === 'self-play' && !autoPlay)
    setSession(createSession())
    resetSelection()
    setDialog(null)
  }

  function changeMode(nextMode: MatchMode) {
    if (nextMode === mode) return
    if (game.moveHistory.length) openDialog({ mode: nextMode })
    else startMatch(nextMode, { autoPlay: true })
  }

  function toggleSelfPlay() {
    if (!selfPlayPaused) botActionsRef.current?.pause()
    setSelfPlayPaused(!selfPlayPaused)
  }

  function undoTurn() {
    if (!canUndo) return
    botActionsRef.current?.reset()
    botActionsRef.current?.clearHint()
    setMatchSeq(prev => prev + 1)
    if (selfPlay) setSelfPlayPaused(true)
    setSession(previous => {
      const index = rewindIndex(previous, mode)
      if (index < 0) return previous
      if (index === previous.past.length - 1) return undo(previous)
      return { game: previous.past[index], past: previous.past.slice(0, index) }
    })
    resetSelection()
  }

  function commit(next: GameState | null) {
    if (!playerTurn || !next) return
    setSession(previous => previous.game === game ? updateSession(previous, next) : previous)
    resetSelection()
    setDialog(null)
  }

  function completePlay(action: Action) {
    if (playerTurn) commit(applyAction(game, action))
  }

  function play(action: Action) {
    if (!playerTurn) return
    if (actionFireRisk(game, action)) {
      setPromotion([])
      openDialog({ risk: action })
    } else {
      completePlay(action)
    }
  }

  const clickCtxRef = useRef({ playerTurn, options, game, selection, play, select, resetSelection })
  clickCtxRef.current = { playerTurn, options, game, selection, play, select, resetSelection }
  const clickSquare = useCallback((square: Square) => {
    const ctx = clickCtxRef.current
    if (!ctx.playerTurn) return
    const choices = ctx.options.filter(option => sameSquare(option.square, square)).map(({ action }) => action)
    const action = choices[0]
    if (action) {
      if (action.kind === 'move' && action.promotion) {
        setPromotion(choices.filter((choice): choice is MoveAction => choice.kind === 'move'))
      } else if (action.kind === 'dragon' && action.fireTiming !== 'none') {
        setPending(action)
      } else {
        ctx.play(action)
      }
      return
    }
    const piece = pieceAt(ctx.game, square)
    if (piece?.color === ctx.game.currentPlayer && piece.id !== ctx.selection) ctx.select(piece)
    else ctx.resetSelection()
  }, [])

  function changeTiming(choice: DragonFireTiming) {
    setTiming(choice)
    setPending(undefined)
    setHover(null)
  }

  function selectTab(nextTab: ConsoleTab) {
    setTabTouched(true)
    setConsoleTab(nextTab)
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const currentIndex = consoleTabOrder.indexOf(consoleTab)
    let nextIndex = currentIndex
    switch (event.key) {
      case 'ArrowLeft':
        nextIndex = (currentIndex - 1 + consoleTabOrder.length) % consoleTabOrder.length
        break
      case 'ArrowRight':
        nextIndex = (currentIndex + 1) % consoleTabOrder.length
        break
      case 'Home':
        nextIndex = 0
        break
      case 'End':
        nextIndex = consoleTabOrder.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    const nextTab = consoleTabOrder[nextIndex]
    setTabTouched(true)
    setConsoleTab(nextTab)
    tabRefs.current[nextTab]?.focus()
  }

  const player = colorNames[game.currentPlayer]
  const active = (color: Color) => ready && game.currentPlayer === color
  const capturedTotal = game.graveyard.white.length + game.graveyard.black.length

  const seat = (color: Color) => {
    const diff = color === 'white' ? whiteDifficulty : blackDifficulty
    const roleLabel = selfPlay || human
      ? color === human
        ? 'You'
        : `Bot · ${BOT_PROFILES[diff].label.split(' · ')[0]}`
      : null
    const isTurn = active(color)
    const status = game.status

    let statusPill: ReactNode = null
    if (status.kind === 'checkmate') {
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

    return <div className={`board-seat seat-${color}${isTurn ? ' is-turn' : ''}`}>
      <div className="seat-identity">
        <span className={`seat-token token-${color}`} />
        <span className="seat-name">{colorNames[color]}</span>
        {roleLabel && <span className="seat-role">{roleLabel}</span>}
      </div>
      <div className="seat-status" aria-live={isTurn || status.kind !== 'active' ? 'polite' : undefined}>
        {statusPill}
      </div>
    </div>
  }

  return <>
    <PieceGlyphDefs />
    <BotEngineHost
      store={telemetryStore}
      game={game}
      resetKey={matchSeq}
      botPosition={botTurn ? game : null}
      paused={dialog !== null || (selfPlay && selfPlayPaused)}
      botTime={botTime}
      difficulty={activeBotDifficulty}
      useBook={BOT_PROFILES[activeBotDifficulty].useBook}
      ponderEnabled={ponderEnabled}
      showPvHint={showPvHint}
      human={human}
      ready={ready}
      botTurn={botTurn}
      dialogOpen={dialog !== null}
      onBotDecision={onBotDecision}
      onHasTelemetryChange={setHasTelemetry}
      onHintThinkingChange={setHintThinking}
      onHintSquaresChange={setHintSquares}
      actionsRef={botActionsRef}
    />
    <header className="topbar"><div className="topbar-inner">
      <div className="brand">
        <span className="brand-mark"><Icon name="brand" /></span>
        <h1>12×12 Chess</h1>
      </div>
      <div className="topbar-actions">
        <button type="button" className="control-button theme-button"
          onClick={() => setTheme(prev => prev === 'dark' ? 'light' : 'dark')}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
        <button type="button" className="control-button rules-button" onClick={() => openDialog('rules')}>
          <Icon name="book" /><span>How to play</span>
        </button>
      </div>
    </div></header>

    <main className="game-layout">
      <section className="board-stage" aria-label="Chessboard stage">
        <div className="board-area" aria-label="Game board" aria-disabled={!playerTurn || undefined}>
          {seat('black')}
          <Board game={game} selected={selected?.currentSquare} destinations={destinations}
            preview={preview} axis={axis} pending={pending?.destination} hintSquares={hintSquares}
            onSquare={clickSquare} onHover={trackHover ? handleHover : undefined} />
          {seat('white')}
        </div>

        <div className="board-dock" role="toolbar" aria-label="Match actions">
          <div className="dock-actions">
            <button type="button" className="control-button dock-btn" disabled={!canUndo} onClick={undoTurn}>
              <Icon name="undo" /><span>Undo</span>
            </button>
            <button type="button" className="control-button dock-btn" onClick={() => openDialog('restart')}>
              <Icon name="restart" /><span>Restart</span>
            </button>
            {playerTurn && <button type="button" className="control-button dock-btn dock-hint"
              onClick={() => {
                if (mode === 'local') setConsoleTab('engine')
                botActionsRef.current?.requestHint(game, Math.max(botTime, 1500), activeDifficulty)
              }}>
              <Icon name="spark" /><span>{hintThinking ? 'Analyzing…' : 'AI Hint'}</span>
            </button>}
            {selfPlay && ready && <button type="button" className="control-button dock-btn dock-pause" onClick={toggleSelfPlay}>
              <Icon name={selfPlayPaused ? 'play' : 'pause'} /><span>{selfPlayPaused ? 'Resume' : 'Pause'}</span>
            </button>}
          </div>
          {playerTurn && (!human || claims.length > 0) && <div className="dock-draws">
            {!human && <button type="button" className="text-button" onClick={() => openDialog('draw')}>Agree to draw</button>}
            {claims.map(reason =>
              <button key={reason} type="button" className="text-button claim-button" onClick={() => commit(claimDraw(game, reason))}>
                Claim draw · {drawNames[reason]}
              </button>)}
          </div>}
        </div>

        {game.fireState.effects.length > 0 && <p className="board-fire-legend">
          <strong>Fire markers:</strong> <span className="mono">W</span> / <span className="mono">B</span> owner · number = turns left · <span className="mono">!</span> danger
        </p>}
        <FireNotice game={game} />
      </section>

      <aside className="console-column" aria-label="Game console">
        <section className="console-section console-setup" aria-label="Match and AI settings">
          <div className="mode-segmented" role="group" aria-label="Match mode">
            {(Object.keys(modeNames) as MatchMode[]).map(value => (
              <button
                key={value}
                type="button"
                className="mode-segment"
                aria-label={modeNames[value]}
                aria-pressed={mode === value}
                onClick={() => changeMode(value)}
              >
                {modeShortLabels[value]}
              </button>
            ))}
          </div>

          {mode !== 'local' && <>
            <div className="ai-config-grid">
              {!selfPlay && <label className="field">
                <span className="field-label">Difficulty</span>
                <select value={botColor === 'white' ? whiteDifficulty : blackDifficulty} onChange={event => {
                  const nextDiff = event.currentTarget.value as BotDifficulty
                  if (botColor === 'white') setWhiteDifficulty(nextDiff)
                  else setBlackDifficulty(nextDiff)
                  setBotTime(BOT_PROFILES[nextDiff].defaultTimeMs)
                }}>
                  {UI_DIFFICULTIES.map(diff => <option key={diff} value={diff}>{BOT_PROFILES[diff].label}</option>)}
                </select>
              </label>}

              {selfPlay && <>
                <label className="field">
                  <span className="field-label">White AI</span>
                  <select value={whiteDifficulty} onChange={event => setWhiteDifficulty(event.currentTarget.value as BotDifficulty)}>
                    {UI_DIFFICULTIES.map(diff => <option key={diff} value={diff}>{BOT_PROFILES[diff].label}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Black AI</span>
                  <select value={blackDifficulty} onChange={event => setBlackDifficulty(event.currentTarget.value as BotDifficulty)}>
                    {UI_DIFFICULTIES.map(diff => <option key={diff} value={diff}>{BOT_PROFILES[diff].label}</option>)}
                  </select>
                </label>
              </>}

              <label className={`field${selfPlay ? ' field-span' : ''}`}>
                <span className="field-label">Move time</span>
                <select value={botTime} onChange={event => {
                  botActionsRef.current?.pause()
                  setBotTime(Number(event.currentTarget.value))
                }}>
                  {botTimeOptions.map(time => <option key={time} value={time}>{formatTimeOption(time)}</option>)}
                </select>
              </label>
            </div>

            <div className="bot-toggles">
              {human && <label className="bot-toggle">
                <input type="checkbox" checked={ponderEnabled} onChange={event => setPonderEnabled(event.currentTarget.checked)} />
                <span>Ponder on my turn</span>
              </label>}
              <label className="bot-toggle">
                <input type="checkbox" checked={showPvHint} onChange={event => setShowPvHint(event.currentTarget.checked)} />
                <span>Highlight AI hint</span>
              </label>
            </div>
          </>}
        </section>

        {!selfPlay && <section className="console-section console-inspector" aria-label="Piece actions">
          {selected ? <>
            <div className="selected-detail">
              <span className="action-glyph"><PieceGlyph type={selected.type} color={selected.color} /></span>
              <div>
                <h3>{nameOf(selected.type)} <span className="mono">{squareName(selected.currentSquare!)}</span></h3>
                <p>{descriptions[selected.type]}</p>
              </div>
            </div>
            {selected.type === 'dragon' && <>
              <div className="timing-controls" role="group" aria-label="Dragon fire timing">
                {(['none', 'before', 'after'] as const).map(choice => <button type="button" key={choice}
                  aria-pressed={timing === choice} onClick={() => changeTiming(choice)}
                  disabled={!allActions.some(action => action.kind === 'dragon' && action.pieceId === selection && action.fireTiming === choice)}>
                  {timingLabels[choice]}
                </button>)}
              </div>
              {preview ? <PreviewDetails game={game} preview={preview} />
                : timing === 'after' && <p className="ability-preview">Choose a destination square to preview the fire cone.</p>}
              {pending && <div className="fire-confirm">
                <p>Dragon destination: <strong className="mono">{squareName(pending.destination)}</strong></p>
                {actionFireRisk(game, pending) && <p className="fire-risk-warning">
                  The Dragon will be destroyed when active fire expires on this turn.
                </p>}
                <button type="button" className="primary-button" onClick={() => completePlay(pending)}>Confirm dragon turn</button>
                <button type="button" className="text-button" onClick={() => { setPending(undefined); setHover(null) }}>Cancel destination</button>
              </div>}
            </>}
            {selected.type === 'shielder' && <div className="ability-preview">
              <span className="legend-shield" /> Faces {selected.color === 'white' ? 'rank 12' : 'rank 1'}.
              The dashed line marks its frontal guard. A Shielder in any square of a new cone cancels the entire fire.
            </div>}
            {selected.type === 'necromancer' && <>
              <h3 className="ability-heading">Resurrect an ally</h3>
              {game.graveyard[game.currentPlayer].length ? <ul className="revive-list">
                {game.graveyard[game.currentPlayer].map(id => {
                  const piece = game.pieces[id]
                  const action = allActions.find(candidate => candidate.kind === 'resurrect' &&
                    candidate.necromancerId === selection && candidate.revivedPieceId === id)
                  const spawn = squareName(piece.spawnSquare)
                  const occupied = Boolean(pieceAt(game, piece.spawnSquare))
                  const remaining = remainingResurrections(game, piece.color, piece.baseType)
                  const block = resurrectionBlock(game, piece)
                  const hint = action ? actionFireRisk(game, action) ? 'Fire will destroy this piece on revival' : 'Ready to revive'
                    : block === 'quota' ? 'Quota exhausted'
                    : block === 'occupied' ? 'Spawn occupied'
                    : block === 'no-necromancer' ? 'No living Necromancer'
                    : block === 'ineligible' ? 'Ineligible' : 'King would be in check'
                  return <li key={id}><button type="button" disabled={!action} onClick={() => { if (action) play(action) }}>
                    <span className="revive-glyph"><PieceGlyph type={piece.baseType} color={piece.color} /></span>
                    <span>
                      <strong>{nameOf(piece.baseType)} · <span className="mono">{spawn}</span></strong>
                      <small>{occupied ? 'Occupied spawn' : 'Empty spawn'} · {remaining} quota left</small>
                      <small>{hint}</small>
                    </span>
                  </button></li>
                })}
              </ul> : <p className="empty-state">No allies in your graveyard.</p>}
            </>}
          </> : <p className="empty-state inspector-idle">{botTurn ? 'Bot is calculating its move…' : ready
            ? 'Select a piece to inspect moves or abilities.'
            : 'Match finished — restart to begin a new game.'}</p>}
        </section>}

        <div className="console-tablist" role="tablist" aria-label="Console views" onKeyDown={handleTabKeyDown}>
          <button
            ref={el => { tabRefs.current.moves = el }}
            type="button"
            role="tab"
            id="tab-moves"
            className="console-tab"
            aria-selected={consoleTab === 'moves'}
            aria-controls="panel-moves"
            tabIndex={consoleTab === 'moves' ? 0 : -1}
            onClick={() => selectTab('moves')}
          >
            <span>Moves</span>
            <span className="count">{game.moveHistory.length}</span>
          </button>
          <button
            ref={el => { tabRefs.current.engine = el }}
            type="button"
            role="tab"
            id="tab-engine"
            className="console-tab"
            aria-selected={consoleTab === 'engine'}
            aria-controls="panel-engine"
            tabIndex={consoleTab === 'engine' ? 0 : -1}
            onClick={() => selectTab('engine')}
          >
            <span>Engine</span>
            {hasTelemetry && <span className="tab-dot" aria-hidden="true" />}
          </button>
          <button
            ref={el => { tabRefs.current.graveyard = el }}
            type="button"
            role="tab"
            id="tab-graveyard"
            className="console-tab"
            aria-selected={consoleTab === 'graveyard'}
            aria-controls="panel-graveyard"
            tabIndex={consoleTab === 'graveyard' ? 0 : -1}
            onClick={() => selectTab('graveyard')}
          >
            <span>Graveyard</span>
            <span className="count">{capturedTotal}</span>
          </button>
        </div>

        <div
          className="console-tabpanel"
          role="tabpanel"
          id={`panel-${consoleTab}`}
          aria-labelledby={`tab-${consoleTab}`}
          tabIndex={0}
        >
          {consoleTab === 'moves' && <History game={game} />}
          {consoleTab === 'engine' && (
            <div className="engine-body">
              {selfPlay && <SpectatorStats session={session} />}
              {hasTelemetry
                ? <BotPanel key={matchSeq} store={telemetryStore} onRetry={retryBot} />
                : <p className="empty-state console-empty">AI telemetry appears once an AI move or AI Hint runs.</p>}
            </div>
          )}
          {consoleTab === 'graveyard' && (
            <div className="graveyard-body">
              <div className="graveyard-grid">
                <Graveyard game={game} color="white" highlightRevivable={selected?.type === 'necromancer' && game.currentPlayer === 'white'} />
                <Graveyard game={game} color="black" highlightRevivable={selected?.type === 'necromancer' && game.currentPlayer === 'black'} />
              </div>
              <Quotas game={game} />
            </div>
          )}
        </div>
      </aside>
    </main>

    {promotion.length > 0 && <Dialog title="Promote your Pawn" onClose={() => setPromotion([])}>
      <p>Choose the piece this Pawn will become.</p>
      <div className="promotion-options">{promotion.map(action => <button className="control-button" type="button"
        key={action.promotion} onClick={() => play(action)}>
        <span className="promotion-glyph"><PieceGlyph type={action.promotion!} color={game.currentPlayer} /></span>
        <span>{nameOf(action.promotion!)}</span>
      </button>)}</div>
    </Dialog>}
    {dialog === 'rules' && <Dialog title="Rules" wide onClose={() => setDialog(null)}><Rules /></Dialog>}
    {dialog === 'restart' && <Dialog title="Restart match?" onClose={() => setDialog(null)}>
      <p>The board and move history will return to the starting position.{selfPlay && ' Playback will be paused.'}</p>
      <div className="dialog-actions">
        <button type="button" className="control-button" onClick={() => setDialog(null)}>Keep playing</button>
        <button type="button" className="primary-button" onClick={() => startMatch()}>Restart match</button>
      </div>
    </Dialog>}
    {dialog && typeof dialog === 'object' && 'mode' in dialog && <Dialog title="Change match mode?" onClose={() => setDialog(null)}>
      <p>Switching to {modeNames[dialog.mode]} will start a new match.</p>
      <div className="dialog-actions">
        <button type="button" className="control-button" onClick={() => setDialog(null)}>Keep playing</button>
        <button type="button" className="primary-button" onClick={() => startMatch(dialog.mode, { autoPlay: true })}>Start new match</button>
      </div>
    </Dialog>}
    {dialog && typeof dialog === 'object' && 'risk' in dialog && <Dialog title="Confirm fire risk?" onClose={() => setDialog(null)}>
      <p>The piece will be destroyed when fire expires at the end of this turn. The action is legal. Choose Cancel to look for another move.</p>
      <div className="dialog-actions">
        <button type="button" className="control-button" onClick={() => setDialog(null)}>Cancel</button>
        <button type="button" className="primary-button" onClick={() => completePlay(dialog.risk)}>Confirm action</button>
      </div>
    </Dialog>}
    {dialog === 'draw' && <Dialog title="Agree to a draw?" onClose={() => setDialog(null)}>
      <p>{player} offers a draw. {colorNames[opposite(game.currentPlayer)]} can accept or keep playing.</p>
      <div className="dialog-actions">
        <button type="button" className="control-button" onClick={() => setDialog(null)}>Keep playing</button>
        <button type="button" className="primary-button" onClick={() => commit(agreeDraw(game))}>
          Accept as {colorNames[opposite(game.currentPlayer)]}
        </button>
      </div>
    </Dialog>}
  </>
}
