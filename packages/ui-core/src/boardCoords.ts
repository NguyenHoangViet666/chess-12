import { BOARD_SIZE, FILES, type Color, type Square } from '@chess12/engine/model'

export type BoardOrientation = Color

export function toVisualRow(rank: number, orientation: BoardOrientation): number {
  return orientation === 'white' ? BOARD_SIZE - 1 - rank : rank
}

export function toVisualCol(file: number, orientation: BoardOrientation): number {
  return orientation === 'white' ? file : BOARD_SIZE - 1 - file
}

export function fromVisualCell(row: number, col: number, orientation: BoardOrientation): Square {
  return {
    file: orientation === 'white' ? col : BOARD_SIZE - 1 - col,
    rank: orientation === 'white' ? BOARD_SIZE - 1 - row : row,
  }
}

export function visualRanks(orientation: BoardOrientation): number[] {
  return Array.from({ length: BOARD_SIZE }, (_, idx) =>
    orientation === 'white' ? BOARD_SIZE - 1 - idx : idx,
  )
}

export function visualFiles(orientation: BoardOrientation): { index: number; label: string }[] {
  return Array.from({ length: BOARD_SIZE }, (_, idx) => {
    const fileIndex = orientation === 'white' ? idx : BOARD_SIZE - 1 - idx
    return { index: fileIndex, label: FILES[fileIndex] }
  })
}

export function stepSquareByKey(
  square: Square,
  key: string,
  orientation: BoardOrientation,
): Square | null {
  let { file, rank } = square
  const dir = orientation === 'white' ? 1 : -1
  switch (key) {
    case 'ArrowLeft': file -= dir; break
    case 'ArrowRight': file += dir; break
    case 'ArrowUp': rank += dir; break
    case 'ArrowDown': rank -= dir; break
    case 'Home': file = orientation === 'white' ? 0 : BOARD_SIZE - 1; break
    case 'End': file = orientation === 'white' ? BOARD_SIZE - 1 : 0; break
    default: return null
  }
  return {
    file: Math.max(0, Math.min(BOARD_SIZE - 1, file)),
    rank: Math.max(0, Math.min(BOARD_SIZE - 1, rank)),
  }
}
