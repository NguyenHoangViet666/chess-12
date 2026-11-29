import { useEffect, useMemo, useState } from 'react'
import type { EvaluationTerms } from '../bot/evaluation'
import { BOT_MATE_SCORE, type BotAnalysis, type BotThinking } from '../bot/protocol'
import type { BotDisplay } from '../bot/useBot'
import type { GameState } from '../engine/model'
import { sameAction, simulateAction } from '../engine/rules'

const numberFormat = new Intl.NumberFormat('en')
const sideNames = { white: 'White', black: 'Black' }

const breakdownLabels: readonly [keyof EvaluationTerms, string][] = [
  ['material', 'Material'],
  ['placement', 'Position & Strategy'],
  ['dragonFire', 'Dragon Fire'],
  ['shield', 'Shielder Guard'],
  ['resurrection', 'Necro Reserve'],
  ['kingSafety', 'King Safety'],
]

function searchMoves(position: GameState, analysis: BotAnalysis) {
  let next = position
  const line = analysis.principalVariation.map(action => {
    const { position: after, turn } = simulateAction(next, action)
    next = after
    return turn.description
  })

  const { decision } = analysis
  const best = decision.kind === 'claim-draw'
    ? decision.reason === 'threefold' ? 'Claim threefold repetition' : 'Claim the 50-move draw'
    : line.length && sameAction(analysis.principalVariation[0], decision.action) ? line[0]
    : simulateAction(position, decision.action).turn.description

  return { best, line }
}

function formatScore(score: number) {
  const sign = score < 0 ? '−' : '+'
  if (Math.abs(score) >= BOT_MATE_SCORE - 512) {
    const plies = Math.max(0, BOT_MATE_SCORE - Math.abs(score))
    return plies > 0 ? `${sign}Mate in ${plies} ${plies === 1 ? 'ply' : 'plies'}` : `${sign}Mate`
  }
  return score === 0 ? '0.00' : sign + (Math.abs(score) / 100).toFixed(2)
}

function whiteWinPercent(score: number, currentPlayer: 'white' | 'black'): number {
  const whiteScore = currentPlayer === 'white' ? score : -score
  if (Math.abs(whiteScore) >= BOT_MATE_SCORE - 512) {
    return whiteScore > 0 ? 98 : 2
  }
  const pct = 100 / (1 + Math.exp(-whiteScore / 360))
  return Math.max(3, Math.min(97, Math.round(pct)))
}

interface BotPanelProps {
  display: BotDisplay | null
  ponder?: { position: GameState; thinking: BotThinking | null; analysis: BotAnalysis | null } | null
  hint?: {
    position: GameState
    status: 'thinking' | 'complete' | 'failed'
    thinking: BotThinking | null
    analysis: BotAnalysis | null
    error?: string
  } | null
  resetKey?: number
  onRetry: () => void
}

interface RetainedAnalysis {
  position: GameState
  analysis: BotAnalysis
  nodes: number
  elapsedMs: number
  nps: number
}

export function BotPanel({ display, ponder, hint, resetKey = 0, onRetry }: BotPanelProps) {
  const [breakdownOpen, setBreakdownOpen] = useState(false)
  const [prevResetKey, setPrevResetKey] = useState(resetKey)
  const [retained, setRetained] = useState<RetainedAnalysis | null>(null)

  let activeRetained = retained
  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey)
    setRetained(null)
    activeRetained = null
  }

  const activeHint = hint && hint.status !== 'failed' ? hint : null
  const shownPosition = activeHint ? activeHint.position : display?.position
  const liveAnalysis = activeHint
    ? activeHint.analysis
    : display && 'analysis' in display
      ? display.analysis
      : null
  const thinking = activeHint
    ? activeHint.thinking
    : display?.kind === 'thinking'
      ? display.thinking
      : null
  const liveNodes = Math.max(liveAnalysis?.nodes ?? 0, thinking?.nodes ?? 0)
  const liveElapsed = Math.max(liveAnalysis?.elapsedMs ?? 0, thinking?.elapsedMs ?? 0)
  const liveNps = liveAnalysis?.nps ?? thinking?.nps ?? (liveElapsed > 0 ? Math.round((liveNodes * 1000) / liveElapsed) : 0)

  useEffect(() => {
    if (liveAnalysis && shownPosition) {
      setRetained({
        position: shownPosition,
        analysis: liveAnalysis,
        nodes: liveNodes,
        elapsedMs: liveElapsed,
        nps: liveNps,
      })
    }
  }, [liveAnalysis, liveElapsed, liveNodes, liveNps, shownPosition])

  const isPaused = !activeHint && display?.kind === 'paused'
  const analysis = liveAnalysis ?? activeRetained?.analysis ?? null
  const analysisPosition = liveAnalysis ? shownPosition : (activeRetained?.position ?? shownPosition)
  const searched = useMemo(
    () => (analysis && analysisPosition ? searchMoves(analysisPosition, analysis) : null),
    [analysis, analysisPosition],
  )

  if (hint?.status === 'failed') {
    return <div className="bot-panel"><p className="bot-alert" role="alert">{hint.error}</p></div>
  }

  if (!activeHint && display?.kind === 'failed') {
    return <div className="bot-panel">
      <p className="bot-alert" role="alert">{display.message}</p>
      <button type="button" className="control-button bot-retry" onClick={onRetry}>Retry AI turn</button>
    </div>
  }

  if (isPaused && !activeRetained) {
    return <div className="bot-panel"><p className="bot-status" role="status">AI paused</p></div>
  }

  if (!shownPosition || (!activeHint && !display)) return null

  const depth = analysis?.depth ?? 0
  const selDepth = analysis?.selDepth ?? 0
  const hasLiveTelemetry = Boolean(liveAnalysis || (!isPaused && thinking))
  const nodes = hasLiveTelemetry ? liveNodes : (activeRetained?.nodes ?? 0)
  const elapsed = hasLiveTelemetry ? liveElapsed : (activeRetained?.elapsedMs ?? 0)
  const nps = hasLiveTelemetry ? liveNps : (activeRetained?.nps ?? 0)
  const isThinking = activeHint ? activeHint.status === 'thinking' : display?.kind === 'thinking'
  const evalSideColor = (analysisPosition ?? shownPosition).currentPlayer
  const whitePct = analysis && depth > 0 ? whiteWinPercent(analysis.score, evalSideColor) : 50

  const statusLabel = isPaused
    ? 'AI paused'
    : activeHint
      ? (isThinking ? 'Analyzing hint…' : 'AI Hint')
      : isThinking
        ? 'AI thinking…'
        : analysis?.bookMove
          ? 'Opening book move'
          : 'Last AI search'

  const evalValue = analysis && depth > 0
    ? (analysis.bookMove ? 'Book 0.00' : formatScore(analysis.score))
    : '—'
  const currentSearchDepth = thinking?.currentDepth ?? 0
  const depthValue = isThinking
    ? `d${Math.max(currentSearchDepth, liveAnalysis?.depth ?? 0, depth)}`
    : `${depth} ${depth === 1 ? 'ply' : 'plies'}`
  const depthMeta = isThinking
    ? (liveAnalysis ? `done d${liveAnalysis.depth}` : currentSearchDepth > 0 ? `searching d${currentSearchDepth}` : activeRetained ? `last d${activeRetained.analysis.depth}` : 'starting')
    : (selDepth > depth ? `sel d${selDepth}` : analysis?.bookMove ? 'Book line' : isPaused ? 'Paused' : 'Complete')

  return <div className="bot-panel">
    <div className="bot-status-row">
      <p className={`bot-status${isThinking ? ' is-live' : ''}`} role="status">{statusLabel}</p>
      <div className="bot-badges">
        {analysis?.bookMove && <span className="bot-badge">Book</span>}
        {analysis?.ttHitRate !== undefined && analysis.ttHitRate > 0 && (
          <span className="bot-badge bot-badge-muted">TT {analysis.ttHitRate.toFixed(0)}%</span>
        )}
      </div>
    </div>

    {ponder && !isThinking && !isPaused && !activeHint && (
      <p className="bot-ponder" role="status">
        Pondering reply{ponder.analysis?.depth ? ` · d${ponder.analysis.depth}` : ''}
        {ponder.thinking ? ` · ${numberFormat.format(ponder.thinking.nodes)} nodes` : ''}
      </p>
    )}

    <div className="eval-section">
      <div className="eval-header">
        <span className="eval-side">W <strong>{whitePct}%</strong></span>
        <span className="eval-score">{evalValue}</span>
        <span className="eval-side">B <strong>{100 - whitePct}%</strong></span>
      </div>
      <div className="eval-bar" aria-label={`Position balance: White ${whitePct}%, Black ${100 - whitePct}%`}>
        <div className="eval-bar-white" style={{ width: `${whitePct}%` }} />
      </div>
    </div>

    <div className="bot-kpi-grid" aria-label="Search telemetry">
      <div className="kpi-cell">
        <span className="kpi-label">Depth</span>
        <strong className="kpi-value">{depthValue}</strong>
        <span className="kpi-sub">{depthMeta}</span>
      </div>
      <div className="kpi-cell">
        <span className="kpi-label">Nodes</span>
        <strong className="kpi-value">{numberFormat.format(nodes)}</strong>
        <span className="kpi-sub">{nps > 0 ? `${numberFormat.format(nps)}/s` : '—'}</span>
      </div>
      <div className="kpi-cell">
        <span className="kpi-label">Time</span>
        <strong className="kpi-value">{(elapsed / 1000).toFixed(2)} s</strong>
        <span className="kpi-sub">{isThinking ? 'Elapsed' : 'Search time'}</span>
      </div>
      <div className="kpi-cell">
        <span className="kpi-label">Eval ({sideNames[evalSideColor]})</span>
        <strong className="kpi-value">{evalValue}</strong>
        <span className="kpi-sub">{analysis?.bookMove ? 'Opening book' : `${sideNames[evalSideColor]} side`}</span>
      </div>
    </div>

    <div className="bot-best">
      <span className="eyebrow">{analysis && depth === 0 ? 'Fallback move' : activeHint ? 'Suggested move' : 'Best move'}</span>
      <strong className="bot-best-move">{searched?.best ?? 'Preparing search'}</strong>
    </div>

    <div className="bot-prediction">
      <span className="eyebrow">Principal variation</span>
      {depth > 0 && searched?.line.length ? <ol aria-label="Predicted principal variation">
        {searched.line.map((description, index) => <li key={index}>{description}</li>)}
      </ol> : <p className="empty-state">Unavailable</p>}
    </div>

    {analysis?.evalBreakdown && <details
      className="bot-breakdown"
      open={breakdownOpen}
      onToggle={event => setBreakdownOpen(event.currentTarget.open)}
    >
      <summary>Evaluation breakdown</summary>
      <table className="match-stats-table" aria-label="Evaluation breakdown">
        <thead><tr><th scope="col">Factor</th><th scope="col">White</th><th scope="col">Black</th></tr></thead>
        <tbody>
          {breakdownLabels.map(([key, label]) => <tr key={key}>
            <th scope="row">{label}</th>
            <td>{analysis.evalBreakdown!.white[key]}</td>
            <td>{analysis.evalBreakdown!.black[key]}</td>
          </tr>)}
        </tbody>
      </table>
    </details>}
  </div>
}
