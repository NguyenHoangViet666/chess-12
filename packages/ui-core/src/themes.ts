export type ThemeMode = 'dark' | 'light'
export type BoardThemeId = 'slate' | 'walnut' | 'obsidian' | 'jade'
export type VfxTier = 'full' | 'reduced' | 'minimal'

export interface UiPalette {
  bg: string
  surface: string
  surfaceAlt: string
  surfaceHover: string
  ink: string
  muted: string
  line: string
  controlBorder: string
  accent: string
  accentHover: string
  accentInk: string
  accentSoft: string
  dangerInk: string
  arcaneInk: string
  evalTrack: string
  evalWhite: string
}

export const UI_PALETTES: Record<ThemeMode, UiPalette> = {
  dark: {
    bg: '#121418',
    surface: '#181b21',
    surfaceAlt: '#1f232b',
    surfaceHover: '#272c36',
    ink: '#e8ecf2',
    muted: '#969fae',
    line: '#2a303b',
    controlBorder: '#3a4250',
    accent: '#4c8bf5',
    accentHover: '#3b7ae4',
    accentInk: '#7ab0ff',
    accentSoft: 'rgba(76, 139, 245, 0.16)',
    dangerInk: '#f87171',
    arcaneInk: '#34d399',
    evalTrack: '#272c36',
    evalWhite: '#e8ecf2',
  },
  light: {
    bg: '#f6f7f9',
    surface: '#ffffff',
    surfaceAlt: '#eef0f4',
    surfaceHover: '#e4e7ed',
    ink: '#171a21',
    muted: '#5c6575',
    line: '#dcdfe6',
    controlBorder: '#c5cbd6',
    accent: '#2563eb',
    accentHover: '#1d4ed8',
    accentInk: '#1d4ed8',
    accentSoft: 'rgba(37, 99, 235, 0.12)',
    dangerInk: '#dc2626',
    arcaneInk: '#059669',
    evalTrack: '#d0d5df',
    evalWhite: '#ffffff',
  },
}

export interface BoardPalette {
  id: BoardThemeId
  label: string
  boardFrame: string
  sqLight: string
  sqDark: string
  labelInk: string
}

export const BOARD_PALETTES: Record<BoardThemeId, BoardPalette> = {
  slate: {
    id: 'slate',
    label: 'Slate Tactical',
    boardFrame: '#20242c',
    sqLight: '#d8d4ca',
    sqDark: '#6c7785',
    labelInk: '#8b95a5',
  },
  walnut: {
    id: 'walnut',
    label: 'Classic Walnut',
    boardFrame: '#2d2118',
    sqLight: '#ecd9bd',
    sqDark: '#9c6e4b',
    labelInk: '#b29b87',
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian Ember',
    boardFrame: '#1f161b',
    sqLight: '#cfc7c2',
    sqDark: '#5b3a44',
    labelInk: '#9c8b91',
  },
  jade: {
    id: 'jade',
    label: 'Arcane Jade',
    boardFrame: '#162522',
    sqLight: '#dce6df',
    sqDark: '#4f7a6f',
    labelInk: '#86a69d',
  },
}
