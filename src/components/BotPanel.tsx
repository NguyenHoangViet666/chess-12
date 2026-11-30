import { memo, useMemo, useState, useSyncExternalStore } from 'react'
import type { EvaluationTerms } from '../bot/evaluation'
import { BOT_MATE_SCORE, type BotAnalysis } from '../bot/protocol'
import type { GameState } from '../engine/model'
import { sameAction, simulateAction } from '../engine/rules'
import type { BotTelemetryStore } from './botTelemetryStore'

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
  store: BotTelemetryStore
  onRetry: () => void
}

export const BotPanel = memo(function BotPanel({ store, onRetry }: BotPanelProps) {
  const [breakdownOpen, setBreakdownOpen] = useState(false)
  const { display, ponder, hint, retained } = useSyncExternalStore(store.subscribe, store.getSnapshot)

  const activeHint = hint && hint.status !== 'failed' ? hint : null
  const shownPosition = activeHint ? activeHint.position : (display?.position ?? retained?.position)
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
  const liveNps = liveAnalysis?.nps ?? thinking?.nps ?? (
    liveElapsed > 0 ? Math.round((liveNodes * 1000) / liveElapsed) : 0
  )

  const isPaused = !activeHint && display?.kind === 'paused'
  const analysis = liveAnalysis ?? retained?.analysis ?? null
  const analysisPosition = liveAnalysis ? shownPosition : (retained?.position ?? shownPosition)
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

  if (isPaused && !retained) {
    return <div className="bot-panel"><p className="bot-status" role="status">AI paused</p></div>
  }

  if (!shownPosition || (!activeHint && !display)) return null

  const depth = analysis?.depth ?? 0
  const selDepth = analysis?.selDepth ?? 0
  const hasLiveTelemetry = Boolean(liveAnalysis || (!isPaused && thinking))
  const nodes = hasLiveTelemetry ? liveNodes : (retained?.nodes ?? 0)
  const elapsed = hasLiveTelemetry ? liveElapsed : (retained?.elapsedMs ?? 0)
  const nps = hasLiveTelemetry ? liveNps : (retained?.nps ?? 0)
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
    ? `d${Math.max(currentSearchDepth, liveAnalysis?.depth ?? 0, depth)}${selDepth > depth ? `/${selDepth}` : ''}`
    : selDepth > depth
      ? `d${depth}/${selDepth}`
      : `${depth} ${depth === 1 ? 'ply' : 'plies'}`

  const telemetryParts: string[] = [
    depthValue,
    `${numberFormat.format(nodes)} nodes`,
    `${(elapsed / 1000).toFixed(2)}s`,
  ]
  if (nps > 0) telemetryParts.push(`${numberFormat.format(nps)}/s`)
  if (analysis?.ttHitRate !== undefined && analysis.ttHitRate > 0) {
    telemetryParts.push(`TT ${analysis.ttHitRate.toFixed(0)}%`)
  }

  return <div className="bot-panel">
    <div className="bot-status-row">
      <p className={`bot-status${isThinking ? ' is-live' : ''}`} role="status">{statusLabel}</p>
      {analysis?.bookMove && <span className="bot-badge">Book</span>}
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
        <span className="eval-score" title={`Evaluation (${sideNames[evalSideColor]} side)`}>{evalValue}</span>
        <span className="eval-side">B <strong>{100 - whitePct}%</strong></span>
      </div>
      <div className="eval-bar" aria-label={`Position balance: White ${whitePct}%, Black ${100 - whitePct}%`}>
        <div className="eval-bar-white" style={{ width: `${whitePct}%` }} />
      </div>
    </div>

    <div className="bot-telemetry-line mono" aria-label="Search telemetry">
      {telemetryParts.join(' · ')}
    </div>

    <div className="bot-best">
      <span className="bot-section-label">{analysis && depth === 0 ? 'Fallback move' : activeHint ? 'Suggested move' : 'Best move'}</span>
      <strong className="bot-best-move">{searched?.best ?? 'Preparing search'}</strong>
    </div>

    <div className="bot-prediction">
      <span className="bot-section-label">Principal variation</span>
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
})
