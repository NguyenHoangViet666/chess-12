import { shielderAxis, type FirePreview } from '@chess12/engine/fire'
import { legalActions } from '@chess12/engine/game'
import {
  pieceAt, sameSquare, squareName,
  type Action, type Color, type DragonAction, type DragonFireTiming,
  type GameState, type MoveAction, type Piece, type Square,
} from '@chess12/engine/model'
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

export function computeSelectionContext(
  game: GameState,
  state: BoardSelectionState,
  canAct: boolean,
  actingColor?: Color,
) {
  const effectiveCanAct =
    canAct &&
    game.status.kind === 'active' &&
    (!actingColor || game.currentPlayer === actingColor)

  const allActions = effectiveCanAct ? legalActions(game) : []
  const selected: Piece | undefined =
    effectiveCanAct && state.selectedId ? game.pieces[state.selectedId] : undefined

  const options: DestinationOption[] = selected
    ? allActions.flatMap(action => {
        const landing = actionLanding(game, action)
        if (!landing || landing.pieceId !== selected.id) return []
        if (action.kind === 'dragon' && action.fireTiming !== state.timing) return []
        return [{ action, ...landing, fireRisk: actionFireRisk(game, action) }]
      })
    : []

  const destinations = new Map(
    options.map(({ square, captures, fireRisk }) => [squareName(square), { captures, fireRisk }]),
  )

  const hovering = state.hover
    ? options.find(opt => sameSquare(opt.square, state.hover))?.action
    : undefined

  const previewAction = state.pending ?? (hovering?.kind === 'dragon' ? hovering : undefined)
  const preview: FirePreview | undefined =
    selected?.type === 'dragon' &&
    state.timing !== 'none' &&
    (state.timing === 'before' || previewAction)
      ? dragonPreview(game, selected, previewAction)
      : undefined

  const axis = selected?.type === 'shielder' ? shielderAxis(selected) : EMPTY_AXIS
  const trackHover = Boolean(selected?.type === 'dragon' && state.timing === 'after' && !state.pending)

  return {
    canAct: effectiveCanAct,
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
): BoardSelectionState {
  if (!canAct || game.status.kind !== 'active') return state
  if (actingColor && game.currentPlayer !== actingColor) return state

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
