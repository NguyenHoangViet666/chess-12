import { memo } from 'react'
import type { Color, PieceType } from '@chess12/engine/model'
import {
  PIECE_GEOMETRY, PIECE_INK, type PieceFillRole, type PieceInk, type PieceStrokeRole,
} from '@chess12/ui-core'

interface PieceGlyphProps {
  type: PieceType
  color: Color
  className?: string
}

function resolveFill(role: PieceFillRole, color: Color, ink: PieceInk): string {
  switch (role) {
    case 'body': return `url(#pg-${color})`
    case 'gem': return `url(#pgg-${color})`
    case 'wing': return `url(#pgw-${color})`
    case 'rim': return ink.rim
    case 'none': return 'none'
  }
}

function resolveStroke(role: PieceStrokeRole, ink: PieceInk): string | undefined {
  switch (role) {
    case 'rim': return ink.rim
    case 'detail': return ink.detail
    case 'gem': return ink.gem
    case 'none': return 'none'
  }
}

export const PieceGlyphDefs = memo(function PieceGlyphDefs() {
  return (
    <svg
      width="0"
      height="0"
      aria-hidden="true"
      focusable="false"
      style={{ position: 'absolute', pointerEvents: 'none' }}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        {(['white', 'black'] as const).map(color => {
          const ink = PIECE_INK[color]
          return (
            <g key={color}>
              <linearGradient id={`pg-${color}`} x1="15%" y1="5%" x2="85%" y2="95%">
                <stop offset="0%" stopColor={ink.gradStart} />
                <stop offset="55%" stopColor={ink.gradMid} />
                <stop offset="100%" stopColor={ink.gradEnd} />
              </linearGradient>
              <linearGradient id={`pgg-${color}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#fff3d6" />
                <stop offset="45%" stopColor={ink.gem} />
                <stop offset="100%" stopColor={ink.eye} />
              </linearGradient>
              <linearGradient id={`pgw-${color}`} x1="10%" y1="10%" x2="90%" y2="95%">
                <stop offset="0%" stopColor={ink.wingStart} />
                <stop offset="100%" stopColor={ink.wingEnd} />
              </linearGradient>
            </g>
          )
        })}
      </defs>
    </svg>
  )
})

export const PieceGlyph = memo(function PieceGlyph({ type, color, className }: PieceGlyphProps) {
  const ink = PIECE_INK[color]
  const primitives = PIECE_GEOMETRY[type]

  return (
    <svg
      aria-hidden="true"
      className={className ? `piece-glyph ${className}` : 'piece-glyph'}
      focusable="false"
      viewBox="0 0 48 48"
      width="100%"
      height="100%"
      fill={ink.rim}
      stroke={ink.rim}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      xmlns="http://www.w3.org/2000/svg"
    >
      {primitives.map((prim, idx) =>
        prim.shape === 'path' ? (
          <path
            key={idx}
            d={prim.d}
            fill={resolveFill(prim.fill, color, ink)}
            stroke={resolveStroke(prim.stroke, ink)}
            strokeWidth={prim.strokeWidth}
          />
        ) : (
          <circle
            key={idx}
            cx={prim.cx}
            cy={prim.cy}
            r={prim.r}
            fill={resolveFill(prim.fill, color, ink)}
            stroke={resolveStroke(prim.stroke, ink)}
            strokeWidth={prim.strokeWidth}
          />
        ),
      )}
    </svg>
  )
})
