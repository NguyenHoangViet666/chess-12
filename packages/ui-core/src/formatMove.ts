import {
  squareName,
  type DragonFireTiming, type DrawReason, type GameState, type PieceType, type TurnRecord,
} from '@chess12/engine/model'
import type { MatchTermination } from '@chess12/protocol'

export const colorNames = { white: 'White', black: 'Black' } as const

export const drawNames: Record<DrawReason, string> = {
  threefold: 'Threefold repetition',
  fivefold: 'Fivefold repetition',
  'fifty-move': '50-move rule',
  'seventy-five-move': '75-move rule',
  'bare-kings': 'Only the kings remain',
  stalemate: 'Stalemate',
  agreement: 'Mutual agreement',
}

export const timingLabels: Record<DragonFireTiming, string> = {
  none: 'Move only',
  before: 'Fire first',
  after: 'Fire after',
}

export const pieceDescriptions: Record<PieceType, string> = {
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

export const nameOf = (value: string) => value[0].toUpperCase() + value.slice(1)

export interface PairedTurn {
  fullMoveNumber: number
  white?: { turn: TurnRecord; plyIndex: number }
  black?: { turn: TurnRecord; plyIndex: number }
}

export interface MoveTag {
  text: string
  icon?: 'flame'
}

const promotionLetters = { queen: 'Q', rook: 'R', bishop: 'B', knight: 'N' } as const

export function formatMoveRecord(game: GameState, turn: TurnRecord): { coord: string; tags: MoveTag[] } {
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

export function groupPairedTurns(moveHistory: readonly TurnRecord[]): PairedTurn[] {
  const grouped: PairedTurn[] = []
  moveHistory.forEach((turn, plyIndex) => {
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
}

export function formatClockMs(ms: number): string {
  const clamped = Math.max(0, ms)
  if (clamped < 10_000) {
    const secs = Math.floor(clamped / 1000)
    const tenths = Math.floor((clamped % 1000) / 100)
    return `0:0${secs}.${tenths}`
  }
  const totalSec = Math.ceil(clamped / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

export function formatTerminationLabel(term: MatchTermination): string {
  switch (term.kind) {
    case 'checkmate':
      return `${colorNames[term.winner]} wins by checkmate`
    case 'resignation':
      return `${colorNames[term.winner]} wins by resignation`
    case 'timeout':
      return `${colorNames[term.winner]} wins on time`
    case 'abandoned':
      return `${colorNames[term.winner]} wins by abandonment`
    case 'draw':
      return `Draw · ${drawNames[term.reason]}`
    case 'aborted':
      return term.reason === 'first_move_timeout' ? 'Match aborted · first move timeout' : 'Match aborted'
  }
}
