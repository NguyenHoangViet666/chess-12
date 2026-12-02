import type { Color, PieceType } from '@chess12/engine/model'
import { PIECE_GEOMETRY, PIECE_INK } from '@chess12/ui-core'
import Svg, { Circle, Defs, G, LinearGradient, Path, Stop } from 'react-native-svg'

export function PieceGlyphRN({
  type,
  color,
  size,
}: {
  type: PieceType
  color: Color
  size: number
}) {
  const ink = PIECE_INK[color]
  const primitives = PIECE_GEOMETRY[type]
  const bodyGradId = `body-${color}-${type}`
  const wingGradId = `wing-${color}-${type}`
  const gemGradId = `gem-${color}-${type}`

  const fillOf = (role: string) => {
    switch (role) {
      case 'body': return `url(#${bodyGradId})`
      case 'wing': return `url(#${wingGradId})`
      case 'gem': return `url(#${gemGradId})`
      case 'rim': return ink.rim
      default: return 'none'
    }
  }

  const strokeOf = (role: string) => {
    switch (role) {
      case 'rim': return ink.rim
      case 'detail': return ink.detail
      case 'gem': return ink.gem
      default: return 'none'
    }
  }

  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Defs>
        <LinearGradient id={bodyGradId} x1="0.15" y1="0.05" x2="0.85" y2="0.95">
          <Stop offset="0%" stopColor={ink.gradStart} />
          <Stop offset="55%" stopColor={ink.gradMid} />
          <Stop offset="100%" stopColor={ink.gradEnd} />
        </LinearGradient>
        <LinearGradient id={wingGradId} x1="0.1" y1="0.1" x2="0.9" y2="0.95">
          <Stop offset="0%" stopColor={ink.wingStart} />
          <Stop offset="100%" stopColor={ink.wingEnd} />
        </LinearGradient>
        <LinearGradient id={gemGradId} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor="#fff3d6" />
          <Stop offset="45%" stopColor={ink.gem} />
          <Stop offset="100%" stopColor={ink.eye} />
        </LinearGradient>
      </Defs>
      <G>
        {primitives.map((p, idx) =>
          p.shape === 'path' ? (
            <Path
              key={idx}
              d={p.d}
              fill={fillOf(p.fill)}
              stroke={strokeOf(p.stroke)}
              strokeWidth={p.strokeWidth ?? 1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : (
            <Circle
              key={idx}
              cx={p.cx}
              cy={p.cy}
              r={p.r}
              fill={fillOf(p.fill)}
              stroke={strokeOf(p.stroke)}
              strokeWidth={p.strokeWidth ?? 1.5}
            />
          ),
        )}
      </G>
    </Svg>
  )
}
