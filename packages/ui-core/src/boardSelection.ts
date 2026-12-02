import { shielderAxis, type FirePreview } from '@chess12/engine/fire'
import { legalActions } from '@chess12/engine/game'
import {
  BOARD_SIZE, pieceAt, sameSquare, squareName,
  type Action, type Color, type DragonAction, type DragonFireTiming,
  type GameState, type MoveAction, type Piece, type Square,
} from '@chess12/engine/model'
import { moveDestinations } from '@chess12/engine/movement'
import { actionFireRisk, actionLanding, dragonPreview } from '@chess12/engine/rules'

export interface DestinationOption {
  action: Action
  pieceId: string
  square: Square
  captures: boolean
  fireRisk: boolean
}

export interface BoardSelectionState {
  selectedId: string | null
  timing: DragonFireTiming
  hover: Square | null
  pending: DragonAction | null
  promotion: MoveAction[]
  riskAction: Action | null
}

export const INITIAL_SELECTION_STATE: BoardSelectionState = {
  selectedId: null,
  timing: 'none',
  hover: null,
  pending: null,
  promotion: [],
  riskAction: null,
}

export const EMPTY_AXIS: Square[] = []

function buildPremoveAction(piece: Piece, destination: Square, timing: DragonFireTiming): Action {
  if (piece.type === 'dragon') {
    return { kind: 'dragon', pieceId: piece.id, destination, fireTiming: timing }
  }
  const promotionRank = piece.color === 'white' ? BOARD_SIZE - 1 : 0
  if (piece.type === 'pawn' && destination.rank === promotionRank) {
    return { kind: 'move', pieceId: piece.id, destination, promotion: 'queen' }
  }
  return { kind: 'move', pieceId: piece.id, destination }
}

export function computeSelectionContext(
  game: GameState,
  state: BoardSelectionState,
  canAct: boolean,
  actingColor?: Color,
  allowPremove = false,
) {
  const effectiveCanAct =
    canAct &&
    game.status.kind === 'active' &&
    (!actingColor || game.currentPlayer === actingColor)

  const canSelectPremove =
    !effectiveCanAct &&
    allowPremove &&
    Boolean(actingColor) &&
    game.status.kind === 'active'

  const allActions = effectiveCanAct ? legalActions(game) : []
  const rawSelected = state.selectedId ? game.pieces[state.selectedId] : undefined
  const selected: Piece | undefined =
    effectiveCanAct
      ? rawSelected
      : canSelectPremove && rawSelected && rawSelected.color === actingColor
        ? rawSelected
        : undefined

  let options: DestinationOption[] = []
  if (effectiveCanAct && selected) {
    options = allActions.flatMap(action => {
      const landing = actionLanding(game, action)
      if (!landing || landing.pieceId !== selected.id) return []
      if (action.kind === 'dragon' && action.fireTiming !== state.timing) return []
      return [{ action, ...landing, fireRisk: actionFireRisk(game, action) }]
    })
  } else if (canSelectPremove && selected && actingColor) {
    const hypotheticalGame: GameState = { ...game, currentPlayer: actingColor }
    options = moveDestinations(hypotheticalGame, selected).map(destination => ({
      action: buildPremoveAction(selected, destination, state.timing),
      pieceId: selected.id,
      square: destination,
      captures: Boolean(pieceAt(game, destination)),
      fireRisk: false,
    }))
  }

  const destinations = new Map(
    options.map(({ square, captures, fireRisk }) => [squareName(square), { captures, fireRisk }]),
  )

  const hovering = state.hover
    ? options.find(opt => sameSquare(opt.square, state.hover))?.action
    : undefined

  const previewAction = state.pending ?? (hovering?.kind === 'dragon' ? hovering : undefined)
  const preview: FirePreview | undefined =
    effectiveCanAct &&
    selected?.type === 'dragon' &&
    state.timing !== 'none' &&
    (state.timing === 'before' || previewAction)
      ? dragonPreview(game, selected, previewAction)
      : undefined

  const axis = selected?.type === 'shielder' ? shielderAxis(selected) : EMPTY_AXIS
  const trackHover = Boolean(effectiveCanAct && selected?.type === 'dragon' && state.timing === 'after' && !state.pending)

  return {
    canAct: effectiveCanAct,
    canPremove: canSelectPremove,
    allActions,
    selected,
    options,
    destinations,
    preview,
    axis,
    trackHover,
  }
}

export function selectPieceState(
  piece: Piece,
  allActions: readonly Action[],
): BoardSelectionState {
  let timing: DragonFireTiming = 'none'
  if (piece.type === 'dragon') {
    const first = allActions.find(a => a.kind === 'dragon' && a.pieceId === piece.id)
    if (first?.kind === 'dragon') timing = first.fireTiming
  }
  return {
    selectedId: piece.id,
    timing,
    hover: null,
    pending: null,
    promotion: [],
    riskAction: null,
  }
}

export function resolveSquareTap(
  game: GameState,
  state: BoardSelectionState,
  square: Square,
  canAct: boolean,
  actingColor: Color | undefined,
  onCommitAction: (action: Action) => void,
  allowPremove = false,
  onSelectPremove?: (action: Action) => void,
): BoardSelectionState {
  if (game.status.kind !== 'active') return state

  if (canAct && (!actingColor || game.currentPlayer === actingColor)) {
    const ctx = computeSelectionContext(game, state, canAct, actingColor)
    const choices = ctx.options
      .filter(option => sameSquare(option.square, square))
      .map(({ action }) => action)
    const action = choices[0]

    if (action) {
      if (action.kind === 'move' && action.promotion) {
        return {
          ...state,
          promotion: choices.filter((choice): choice is MoveAction => choice.kind === 'move'),
        }
      }
      if (action.kind === 'dragon' && action.fireTiming !== 'none') {
        return { ...state, pending: action, hover: null }
      }
      if (actionFireRisk(game, action)) {
        return { ...state, promotion: [], riskAction: action }
      }
      onCommitAction(action)
      return INITIAL_SELECTION_STATE
    }

    const piece = pieceAt(game, square)
    if (piece?.color === game.currentPlayer && piece.id !== state.selectedId) {
      return selectPieceState(piece, ctx.allActions)
    }
    return INITIAL_SELECTION_STATE
  }

  if (allowPremove && actingColor && onSelectPremove) {
    const ctx = computeSelectionContext(game, state, false, actingColor, true)
    const targetOption = ctx.options.find(option => sameSquare(option.square, square))
    if (targetOption) {
      onSelectPremove(targetOption.action)
      return INITIAL_SELECTION_STATE
    }
    const piece = pieceAt(game, square)
    if (piece?.color === actingColor && piece.id !== state.selectedId) {
      return selectPieceState(piece, [])
    }
    return INITIAL_SELECTION_STATE
  }

  return state
}
