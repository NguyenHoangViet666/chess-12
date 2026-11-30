import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { BOT_PROFILES } from '../bot/profiles'
import type { BotAnalysis, BotDecision, BotDifficulty } from '../bot/protocol'
import { useBot, useBotHint } from '../bot/useBot'
import { applyAction } from '../engine/game'
import { sameSquare, type Color, type GameState, type Square } from '../engine/model'
import { simulateAction } from '../engine/rules'
import type { BotTelemetryStore, RetainedAnalysis } from './botTelemetryStore'

export interface BotHostActions {
  pause: () => void
  reset: () => void
  retry: () => void
  requestHint: (position: GameState, timeMs: number, difficulty: BotDifficulty) => void
  clearHint: () => void
}

export interface HintSquares {
  from: Square | null
  to: Square
}

interface BotEngineHostProps {
  store: BotTelemetryStore
  game: GameState
  resetKey: number
  botPosition: GameState | null
  paused: boolean
  botTime: number
  difficulty: BotDifficulty
  useBook: boolean
  ponderEnabled: boolean
  showPvHint: boolean
  human: Color | null
  ready: boolean
  botTurn: boolean
  dialogOpen: boolean
  onBotDecision: (position: GameState, decision: BotDecision) => boolean
  onHasTelemetryChange: (hasTelemetry: boolean) => void
  onHintThinkingChange: (thinking: boolean) => void
  onHintSquaresChange: (squares: HintSquares | null) => void
  actionsRef: RefObject<BotHostActions | null>
}

export const BotEngineHost = memo(function BotEngineHost({
  store,
  game,
  resetKey,
  botPosition,
  paused,
  botTime,
  difficulty,
  useBook,
  ponderEnabled,
  showPvHint,
  human,
  ready,
  botTurn,
  dialogOpen,
  onBotDecision,
  onHasTelemetryChange,
  onHintThinkingChange,
  onHintSquaresChange,
  actionsRef,
}: BotEngineHostProps) {
  const { hint, requestHint, clearHint } = useBotHint()
  const [lastComplete, setLastComplete] = useState<{
    resetKey: number
    position: GameState
    analysis: BotAnalysis
  } | null>(null)

  useEffect(() => {
    if (hint && hint.position !== game) {
      clearHint()
    }
  }, [clearHint, game, hint])

  const currentHint = hint?.position === game ? hint : null
  const activeLastComplete = lastComplete?.resetKey === resetKey ? lastComplete : null

  const ponderPosition = useMemo(() => {
    if (!human || !ready || botTurn || dialogOpen || !activeLastComplete) return null
    if (
      activeLastComplete.position === game ||
      activeLastComplete.position.moveHistory.length + 1 !== game.moveHistory.length ||
      activeLastComplete.analysis.principalVariation.length < 2
    ) {
      return null
    }
    return applyAction(game, activeLastComplete.analysis.principalVariation[1])
  }, [activeLastComplete, botTurn, dialogOpen, game, human, ready])

  const ponderActive = Boolean(
    human && ponderEnabled && BOT_PROFILES[difficulty].ponder && !currentHint,
  )

  const bot = useBot(
    botPosition,
    paused,
    botTime,
    onBotDecision,
    undefined,
    {
      difficulty,
      smartTime: true,
      useBook,
      ponderEnabled: ponderActive,
      ponderPosition,
    },
  )

  useEffect(() => {
    if (
      bot.display?.kind === 'complete' &&
      bot.display.analysis.principalVariation.length >= 2 &&
      lastComplete?.analysis !== bot.display.analysis
    ) {
      setLastComplete({
        resetKey,
        position: bot.display.position,
        analysis: bot.display.analysis,
      })
    }
  }, [bot.display, lastComplete?.analysis, resetKey])

  useLayoutEffect(() => {
    actionsRef.current = {
      pause: bot.pause,
      reset: bot.reset,
      retry: bot.retry,
      requestHint,
      clearHint,
    }
  }, [actionsRef, bot.pause, bot.reset, bot.retry, clearHint, requestHint])

  const hasTelemetry = Boolean(bot.display || currentHint)
  const prevHasTelemetryRef = useRef(hasTelemetry)
  useEffect(() => {
    if (prevHasTelemetryRef.current !== hasTelemetry) {
      prevHasTelemetryRef.current = hasTelemetry
      onHasTelemetryChange(hasTelemetry)
    }
  }, [hasTelemetry, onHasTelemetryChange])

  const hintThinking = Boolean(currentHint && currentHint.status === 'thinking')
  const prevHintThinkingRef = useRef(hintThinking)
  useEffect(() => {
    if (prevHintThinkingRef.current !== hintThinking) {
      prevHintThinkingRef.current = hintThinking
      onHintThinkingChange(hintThinking)
    }
  }, [hintThinking, onHintThinkingChange])

  const activeAnalysis = !showPvHint
    ? null
    : currentHint
      ? currentHint.analysis
      : bot.display && 'analysis' in bot.display && bot.display.position === game
        ? bot.display.analysis
        : null

  const computedHintSquares = useMemo<HintSquares | null>(() => {
    if (!activeAnalysis) return null
    const act = activeAnalysis.decision.kind === 'play'
      ? activeAnalysis.decision.action
      : activeAnalysis.principalVariation[0]
    if (!act) return null
    const sim = simulateAction(game, act)
    return { from: sim.turn.from, to: sim.turn.to }
  }, [activeAnalysis, game])

  const prevHintSquaresRef = useRef<HintSquares | null>(null)
  useEffect(() => {
    const prev = prevHintSquaresRef.current
    const unchanged =
      (prev === null && computedHintSquares === null) ||
      (prev !== null &&
        computedHintSquares !== null &&
        sameSquare(prev.from, computedHintSquares.from) &&
        sameSquare(prev.to, computedHintSquares.to))
    if (!unchanged) {
      prevHintSquaresRef.current = computedHintSquares
      onHintSquaresChange(computedHintSquares)
    }
  }, [computedHintSquares, onHintSquaresChange])

  const prevResetKeyRef = useRef(resetKey)
  const retainedRef = useRef<RetainedAnalysis | null>(null)

  useLayoutEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey
      retainedRef.current = null
    }

    const activeHint = currentHint && currentHint.status !== 'failed' ? currentHint : null
    const shownPosition = activeHint ? activeHint.position : bot.display?.position
    const liveAnalysis = activeHint
      ? activeHint.analysis
      : bot.display && 'analysis' in bot.display
        ? bot.display.analysis
        : null
    const thinking = activeHint
      ? activeHint.thinking
      : bot.display?.kind === 'thinking'
        ? bot.display.thinking
        : null
    const liveNodes = Math.max(liveAnalysis?.nodes ?? 0, thinking?.nodes ?? 0)
    const liveElapsed = Math.max(liveAnalysis?.elapsedMs ?? 0, thinking?.elapsedMs ?? 0)
    const liveNps = liveAnalysis?.nps ?? thinking?.nps ?? (
      liveElapsed > 0 ? Math.round((liveNodes * 1000) / liveElapsed) : 0
    )

    if (liveAnalysis && shownPosition) {
      const prev = retainedRef.current
      if (
        !prev ||
        prev.position !== shownPosition ||
        prev.analysis !== liveAnalysis ||
        prev.nodes !== liveNodes ||
        prev.elapsedMs !== liveElapsed
      ) {
        retainedRef.current = {
          position: shownPosition,
          analysis: liveAnalysis,
          nodes: liveNodes,
          elapsedMs: liveElapsed,
          nps: liveNps,
        }
      }
    }

    store.publish({
      display: bot.display,
      ponder: bot.ponderDisplay,
      hint: currentHint,
      retained: retainedRef.current,
      resetKey,
    })
  }, [bot.display, bot.ponderDisplay, currentHint, resetKey, store])

  return null
})
