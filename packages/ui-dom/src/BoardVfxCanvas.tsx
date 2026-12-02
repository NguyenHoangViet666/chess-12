import { forwardRef, memo, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { fireCone, turnsRemaining, type FirePreview } from '@chess12/engine/fire'
import { BOARD_SIZE, type Color, type GameState, type Square } from '@chess12/engine/model'
import { toVisualCol, toVisualRow, type BoardOrientation, type VfxTier } from '@chess12/ui-core'

const BLEED = 20

const OUTER_WHITE_STOPS: readonly [string, string, string, string] = [
  'rgba(255, 248, 200, 0.72)',
  'rgba(255, 148, 18, 0.62)',
  'rgba(232, 42, 8, 0.36)',
  'rgba(120, 8, 0, 0)',
]

const OUTER_BLACK_STOPS: readonly [string, string, string, string] = [
  'rgba(255, 224, 195, 0.72)',
  'rgba(255, 52, 92, 0.62)',
  'rgba(170, 18, 130, 0.38)',
  'rgba(60, 0, 85, 0)',
]

const INNER_WHITE_STOPS: readonly [string, string, string, string] = [
  'rgba(255, 255, 240, 0.82)',
  'rgba(255, 225, 110, 0.55)',
  'rgba(255, 120, 40, 0.16)',
  'rgba(255, 80, 0, 0)',
]

const INNER_BLACK_STOPS: readonly [string, string, string, string] = [
  'rgba(255, 255, 240, 0.82)',
  'rgba(255, 165, 190, 0.55)',
  'rgba(255, 120, 40, 0.16)',
  'rgba(255, 80, 0, 0)',
]

const INNER_OVERLAP_STOPS: readonly [string, string, string, string] = [
  'rgba(255, 255, 240, 0.82)',
  'rgba(255, 210, 140, 0.55)',
  'rgba(255, 120, 40, 0.16)',
  'rgba(255, 80, 0, 0)',
]

const COLOR_SHIELD_STROKE = '#72efdd'
const COLOR_SHIELD_FILL = '#2ec4b6'
const COLOR_SUMMON_OUTER = '#a855f7'
const COLOR_SUMMON_CORE = '#52e5a5'
const COLOR_SIGIL_GREEN = '#5cebaf'
const COLOR_SIGIL_PURPLE = '#b46eff'
const COLOR_BURN_RING = '#ff8223'
const COLOR_CAPTURE_RING = '#ffe09b'

const COLOR_ASH_HOT = '#ff962d'
const COLOR_ASH_MID = '#b43714'
const COLOR_ASH_COOL = '#372a2e'

const COLOR_SHIELD_PT = '#72efdd'
const COLOR_ARCANE_PURPLE = '#b978ff'
const COLOR_ARCANE_GREEN = '#5aebaf'
const COLOR_IMPACT_PT = '#ffd782'
const COLOR_BLACK_CORE = '#ffe1c8'
const COLOR_BLACK_EMBER = '#ff3269'
const COLOR_WHITE_CORE = '#fff5c3'
const COLOR_WHITE_EMBER = '#ff7d14'

export interface BoardVfxHandle {
  clearPendingBursts: () => void
}

interface ActiveFireCell {
  file: number
  rank: number
  hasWhite: boolean
  hasBlack: boolean
  minRemaining: number
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  life: number
  maxLife: number
  kind: 'ember' | 'breath' | 'ash' | 'arcane' | 'shield' | 'impact'
  color: Color | 'neutral'
  seed: number
}

interface ShockRing {
  x: number
  y: number
  maxRadius: number
  life: number
  maxLife: number
  kind: 'shield' | 'summon' | 'burn' | 'capture'
  fromX?: number
  fromY?: number
}

interface PendingBurst {
  triggerAt: number
  run: (cw: number, ch: number) => void
}

interface VfxSpriteCache {
  key: string
  unitW: number
  unitH: number
  glowW: number
  glowH: number
  padW: number
  padH: number
  glowWhite: HTMLCanvasElement
  glowBlack: HTMLCanvasElement
  glowOverlap: HTMLCanvasElement
  outerWhite: HTMLCanvasElement
  outerBlack: HTMLCanvasElement
  innerWhite: HTMLCanvasElement
  innerBlack: HTMLCanvasElement
  innerOverlap: HTMLCanvasElement
  previewActive: HTMLCanvasElement
  previewCanceled: HTMLCanvasElement
}

interface Props {
  game: GameState
  preview?: FirePreview
  orientation?: BoardOrientation
  vfxTier?: VfxTier
}

function sqCenter(sq: Square, cw: number, ch: number, orientation: BoardOrientation) {
  return {
    x: BLEED + (toVisualCol(sq.file, orientation) + 0.5) * cw,
    y: BLEED + (toVisualRow(sq.rank, orientation) + 0.5) * ch,
  }
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, w)
  canvas.height = Math.max(1, h)
  return canvas
}

function drawUprightFlameTongue(
  c: CanvasRenderingContext2D,
  bx: number,
  by: number,
  width: number,
  height: number,
  paletteStops: readonly [string, string, string, string],
) {
  const grad = c.createLinearGradient(bx, by, bx, by - height)
  grad.addColorStop(0, paletteStops[0])
  grad.addColorStop(0.32, paletteStops[1])
  grad.addColorStop(0.7, paletteStops[2])
  grad.addColorStop(1, paletteStops[3])

  c.fillStyle = grad
  c.beginPath()
  c.moveTo(bx - width * 0.5, by)
  c.bezierCurveTo(bx - width * 0.68, by - height * 0.34, bx - width * 0.24, by - height * 0.72, bx, by - height)
  c.bezierCurveTo(bx + width * 0.24, by - height * 0.68, bx + width * 0.68, by - height * 0.32, bx + width * 0.5, by)
  c.closePath()
  c.fill()
}

function bakeGlowSprite(
  cw: number,
  ch: number,
  dpr: number,
  glowW: number,
  glowH: number,
  stops: readonly [string, string, string],
): HTMLCanvasElement {
  const canvas = makeCanvas(Math.ceil(glowW * dpr), Math.ceil(glowH * dpr))
  const g = canvas.getContext('2d')
  if (!g) return canvas
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  const grad = g.createRadialGradient(cw * 0.65, ch * 0.91, cw * 0.05, cw * 0.65, ch * 0.87, cw * 0.68)
  grad.addColorStop(0, stops[0])
  grad.addColorStop(0.55, stops[1])
  grad.addColorStop(1, stops[2])
  g.fillStyle = grad
  g.fillRect(0, 0, glowW, glowH)
  return canvas
}

function bakeTongueSprite(
  unitW: number,
  unitH: number,
  dpr: number,
  padW: number,
  padH: number,
  stops: readonly [string, string, string, string],
): HTMLCanvasElement {
  const canvas = makeCanvas(Math.ceil(padW * dpr), Math.ceil(padH * dpr))
  const g = canvas.getContext('2d')
  if (!g) return canvas
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  drawUprightFlameTongue(g, padW * 0.5, padH, unitW, unitH, stops)
  return canvas
}

function bakePreviewSprite(cw: number, ch: number, dpr: number, canceled: boolean): HTMLCanvasElement {
  const canvas = makeCanvas(Math.ceil(cw * dpr), Math.ceil(ch * dpr))
  const g = canvas.getContext('2d')
  if (!g) return canvas
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  const cx = cw * 0.5
  const cy = ch * 0.5
  const grad = canceled
    ? g.createRadialGradient(cx, cy, 2, cx, cy, cw * 0.52)
    : g.createRadialGradient(cx, ch * 0.78, 2, cx, ch * 0.6, cw * 0.55)
  if (canceled) {
    grad.addColorStop(0, 'rgba(114, 239, 221, 0.24)')
    grad.addColorStop(1, 'rgba(46, 196, 182, 0)')
  } else {
    grad.addColorStop(0, 'rgba(255, 175, 65, 0.3)')
    grad.addColorStop(1, 'rgba(255, 60, 10, 0)')
  }
  g.fillStyle = grad
  g.fillRect(0, 0, cw, ch)
  return canvas
}

function buildSpriteCache(cw: number, ch: number, dpr: number, key: string): VfxSpriteCache {
  const unitW = cw
  const unitH = ch
  const glowW = cw * 1.3
  const glowH = ch * 1.3
  const padW = unitW * 1.4
  const padH = unitH * 1.05

  return {
    key,
    unitW,
    unitH,
    glowW,
    glowH,
    padW,
    padH,
    glowWhite: bakeGlowSprite(cw, ch, dpr, glowW, glowH, [
      'rgba(255, 210, 110, 0.38)',
      'rgba(255, 100, 15, 0.24)',
      'rgba(0, 0, 0, 0)',
    ]),
    glowBlack: bakeGlowSprite(cw, ch, dpr, glowW, glowH, [
      'rgba(255, 160, 180, 0.36)',
      'rgba(215, 25, 110, 0.24)',
      'rgba(0, 0, 0, 0)',
    ]),
    glowOverlap: bakeGlowSprite(cw, ch, dpr, glowW, glowH, [
      'rgba(255, 225, 160, 0.42)',
      'rgba(255, 70, 120, 0.28)',
      'rgba(0, 0, 0, 0)',
    ]),
    outerWhite: bakeTongueSprite(unitW, unitH, dpr, padW, padH, OUTER_WHITE_STOPS),
    outerBlack: bakeTongueSprite(unitW, unitH, dpr, padW, padH, OUTER_BLACK_STOPS),
    innerWhite: bakeTongueSprite(unitW, unitH, dpr, padW, padH, INNER_WHITE_STOPS),
    innerBlack: bakeTongueSprite(unitW, unitH, dpr, padW, padH, INNER_BLACK_STOPS),
    innerOverlap: bakeTongueSprite(unitW, unitH, dpr, padW, padH, INNER_OVERLAP_STOPS),
    previewActive: bakePreviewSprite(cw, ch, dpr, false),
    previewCanceled: bakePreviewSprite(cw, ch, dpr, true),
  }
}

export const BoardVfxCanvas = memo(
  forwardRef<BoardVfxHandle, Props>(function BoardVfxCanvas(
    { game, preview, orientation = 'white', vfxTier = 'full' },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const sizeRef = useRef({ w: 600, h: 600, dpr: 1 })
    const spriteCacheRef = useRef<VfxSpriteCache | null>(null)
    const particlesRef = useRef<Particle[]>([])
    const ringsRef = useRef<ShockRing[]>([])
    const pendingRef = useRef<PendingBurst[]>([])
    const lastHistoryLenRef = useRef(game.moveHistory.length)
    const lastGameRef = useRef(game)
    const rafRef = useRef<number | null>(null)
    const lastTickRef = useRef<number>(0)

    const orientationRef = useRef(orientation)
    orientationRef.current = orientation
    const vfxTierRef = useRef(vfxTier)
    vfxTierRef.current = vfxTier

    const wakeLoopRef = useRef<() => void>(() => {})

    useImperativeHandle(ref, () => ({
      clearPendingBursts() {
        pendingRef.current.length = 0
        ringsRef.current.length = 0
        particlesRef.current.length = 0
        wakeLoopRef.current()
      },
    }), [])

    const activeFireCells = useMemo(() => {
      const map = new Map<number, ActiveFireCell>()
      const curTurn = game.fireState.currentTurnIndex
      for (const eff of game.fireState.effects) {
        const rem = turnsRemaining(eff, curTurn)
        if (rem <= 0) continue
        const key = eff.square.rank * BOARD_SIZE + eff.square.file
        const existing = map.get(key)
        if (!existing) {
          map.set(key, {
            file: eff.square.file,
            rank: eff.square.rank,
            hasWhite: eff.owner === 'white',
            hasBlack: eff.owner === 'black',
            minRemaining: rem,
          })
        } else {
          if (eff.owner === 'white') existing.hasWhite = true
          else existing.hasBlack = true
          if (rem < existing.minRemaining) existing.minRemaining = rem
        }
      }
      return [...map.values()]
    }, [game.fireState])

    const fireRef = useRef(activeFireCells)
    fireRef.current = activeFireCells

    const previewRef = useRef(preview)
    previewRef.current = preview

    useEffect(() => {
      const prevLen = lastHistoryLenRef.current
      const currLen = game.moveHistory.length
      const prevGame = lastGameRef.current
      lastHistoryLenRef.current = currLen
      lastGameRef.current = game

      const reducedMotion =
        vfxTier === 'minimal' ||
        (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      if (reducedMotion) return

      if (currLen !== prevLen + 1 || currLen === 0) return
      const turn = game.moveHistory[currLen - 1]
      const now = performance.now()
      const orient = orientationRef.current

      if (turn.action.kind === 'dragon' && turn.action.fireTiming !== 'none') {
        const delay = turn.action.fireTiming === 'after' ? 165 : 0
        const originSq = turn.action.fireTiming === 'after' ? turn.to : turn.from!
        const cone = fireCone(originSq, turn.color)

        pendingRef.current.push({
          triggerAt: now + delay,
          run: (cw, ch) => {
            const origin = sqCenter(originSq, cw, ch, orient)
            const count = vfxTierRef.current === 'reduced' ? 6 : 14
            for (const targetSq of cone) {
              const dst = sqCenter(targetSq, cw, ch, orient)
              const dx = dst.x - origin.x
              const dy = dst.y - origin.y
              for (let i = 0; i < count; i++) {
                const speed = 1.6 + Math.random() * 1.6
                const spread = (Math.random() - 0.5) * cw * 0.45
                particlesRef.current.push({
                  x: origin.x + (Math.random() - 0.5) * cw * 0.2,
                  y: origin.y + (Math.random() - 0.5) * ch * 0.2,
                  vx: (dx + spread) * speed * 1.4,
                  vy: (dy + spread) * speed * 1.4,
                  size: Math.max(3, cw * (0.09 + Math.random() * 0.1)),
                  life: 0,
                  maxLife: 0.28 + Math.random() * 0.18,
                  kind: 'breath',
                  color: turn.color,
                  seed: Math.random() * 100,
                })
              }
            }
          },
        })

        if (turn.fire.canceledBy.length > 0) {
          for (const shielderId of turn.fire.canceledBy) {
            const sSq = prevGame.pieces[shielderId]?.currentSquare ?? game.pieces[shielderId]?.currentSquare
            if (!sSq) continue
            pendingRef.current.push({
              triggerAt: now + delay + 80,
              run: (cw, ch) => {
                const c = sqCenter(sSq, cw, ch, orient)
                ringsRef.current.push({
                  x: c.x,
                  y: c.y,
                  maxRadius: cw * 1.65,
                  life: 0,
                  maxLife: 0.52,
                  kind: 'shield',
                })
                const count = vfxTierRef.current === 'reduced' ? 10 : 24
                for (let i = 0; i < count; i++) {
                  const ang = (Math.PI * 2 * i) / count + Math.random() * 0.2
                  const spd = cw * (1.8 + Math.random() * 1.9)
                  particlesRef.current.push({
                    x: c.x,
                    y: c.y,
                    vx: Math.cos(ang) * spd,
                    vy: Math.sin(ang) * spd,
                    size: Math.max(2, cw * 0.065),
                    life: 0,
                    maxLife: 0.36 + Math.random() * 0.16,
                    kind: 'shield',
                    color: 'neutral',
                    seed: Math.random() * 100,
                  })
                }
              },
            })
          }
        }
      }

      if (turn.action.kind === 'resurrect' && turn.from) {
        const fromSq = turn.from
        const toSq = turn.to
        pendingRef.current.push({
          triggerAt: now,
          run: (cw, ch) => {
            const from = sqCenter(fromSq, cw, ch, orient)
            const to = sqCenter(toSq, cw, ch, orient)
            ringsRef.current.push({
              x: to.x,
              y: to.y,
              fromX: from.x,
              fromY: from.y,
              maxRadius: cw * 0.85,
              life: 0,
              maxLife: 0.72,
              kind: 'summon',
            })
            const count = vfxTierRef.current === 'reduced' ? 12 : 28
            for (let i = 0; i < count; i++) {
              const ang = Math.random() * Math.PI * 2
              const r = Math.random() * cw * 0.35
              particlesRef.current.push({
                x: to.x + Math.cos(ang) * r,
                y: to.y + Math.sin(ang) * r + ch * 0.15,
                vx: (Math.random() - 0.5) * cw * 0.6,
                vy: -ch * (0.9 + Math.random() * 1.3),
                size: Math.max(2.2, cw * 0.065),
                life: 0,
                maxLife: 0.5 + Math.random() * 0.28,
                kind: 'arcane',
                color: 'neutral',
                seed: Math.random() * 100,
              })
            }
          },
        })
      }

      if (turn.fire.captures.length > 0) {
        for (const cap of turn.fire.captures) {
          pendingRef.current.push({
            triggerAt: now,
            run: (cw, ch) => {
              const c = sqCenter(cap.square, cw, ch, orient)
              ringsRef.current.push({
                x: c.x,
                y: c.y,
                maxRadius: cw * 1.05,
                life: 0,
                maxLife: 0.48,
                kind: 'burn',
              })
              const count = vfxTierRef.current === 'reduced' ? 14 : 34
              for (let i = 0; i < count; i++) {
                const ang = Math.random() * Math.PI * 2
                const spd = cw * (0.4 + Math.random() * 1.4)
                particlesRef.current.push({
                  x: c.x + (Math.random() - 0.5) * cw * 0.45,
                  y: c.y + (Math.random() - 0.5) * ch * 0.45,
                  vx: Math.cos(ang) * spd * 0.65,
                  vy: -ch * (0.9 + Math.random() * 1.8) + Math.sin(ang) * spd * 0.25,
                  size: Math.max(2, cw * (0.045 + Math.random() * 0.06)),
                  life: 0,
                  maxLife: 0.45 + Math.random() * 0.35,
                  kind: 'ash',
                  color: cap.owner,
                  seed: Math.random() * 100,
                })
              }
            },
          })
        }
      }

      const burnedIds = new Set(turn.fire.captures.map(c => c.pieceId))
      const directCaptures = turn.capturedIds.filter(id => !burnedIds.has(id))
      if (directCaptures.length > 0) {
        const capSq = turn.to
        pendingRef.current.push({
          triggerAt: now + 175,
          run: (cw, ch) => {
            const c = sqCenter(capSq, cw, ch, orient)
            ringsRef.current.push({
              x: c.x,
              y: c.y,
              maxRadius: cw * 0.72,
              life: 0,
              maxLife: 0.3,
              kind: 'capture',
            })
            const count = vfxTierRef.current === 'reduced' ? 8 : 16
            for (let i = 0; i < count; i++) {
              const ang = (Math.PI * 2 * i) / count + Math.random() * 0.25
              const spd = cw * (1.2 + Math.random() * 1.2)
              particlesRef.current.push({
                x: c.x,
                y: c.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                size: Math.max(2, cw * 0.055),
                life: 0,
                maxLife: 0.26 + Math.random() * 0.14,
                kind: 'impact',
                color: turn.color,
                seed: Math.random() * 100,
              })
            }
          },
        })
      }

      wakeLoopRef.current()
    }, [game, vfxTier])

    useEffect(() => {
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      function syncSize() {
        if (!canvas) return
        const rect = canvas.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return
        const dprCap = vfxTierRef.current === 'reduced' ? 1 : 2
        const dpr = Math.min(window.devicePixelRatio || 1, dprCap)
        sizeRef.current = { w: rect.width, h: rect.height, dpr }
        const targetW = Math.round(rect.width * dpr)
        const targetH = Math.round(rect.height * dpr)
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW
          canvas.height = targetH
        }
        const cw = (rect.width - 2 * BLEED) / BOARD_SIZE
        const ch = (rect.height - 2 * BLEED) / BOARD_SIZE
        if (cw > 0 && ch > 0) {
          const cacheKey = `${Math.round(cw * dpr)}x${Math.round(ch * dpr)}@${dpr}`
          if (!spriteCacheRef.current || spriteCacheRef.current.key !== cacheKey) {
            spriteCacheRef.current = buildSpriteCache(cw, ch, dpr, cacheKey)
          }
        }
      }

      const observer = new ResizeObserver(() => {
        syncSize()
        wakeLoop()
      })
      observer.observe(canvas)
      syncSize()

      function renderFrame(now: number) {
        if (!ctx) return
        if (typeof document !== 'undefined' && document.hidden) {
          rafRef.current = null
          return
        }

        const reducedMotion =
          vfxTierRef.current === 'minimal' ||
          (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

        const { w, h, dpr } = sizeRef.current
        const cw = (w - 2 * BLEED) / BOARD_SIZE
        const ch = (h - 2 * BLEED) / BOARD_SIZE
        const sprites = spriteCacheRef.current
        if (cw <= 0 || ch <= 0 || !sprites) {
          rafRef.current = null
          return
        }

        if (reducedMotion) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          ctx.clearRect(0, 0, w, h)
          rafRef.current = null
          return
        }

        const dt = lastTickRef.current ? Math.min(0.05, (now - lastTickRef.current) / 1000) : 0.016
        lastTickRef.current = now
        const t = now / 1000
        const orient = orientationRef.current

        const pending = pendingRef.current
        if (pending.length > 0) {
          let pWrite = 0
          for (let i = 0; i < pending.length; i++) {
            const b = pending[i]
            if (now >= b.triggerAt) b.run(cw, ch)
            else pending[pWrite++] = b
          }
          pending.length = pWrite
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.globalAlpha = 1
        ctx.globalCompositeOperation = 'source-over'
        ctx.clearRect(0, 0, w, h)

        const fires = fireRef.current
        const prev = previewRef.current

        const rings = ringsRef.current
        let hasCaptureRings = false
        if (rings.length > 0) {
          let rWrite = 0
          for (let i = 0; i < rings.length; i++) {
            const ring = rings[i]
            ring.life += dt
            if (ring.life >= ring.maxLife) continue
            if (ring.kind === 'capture') hasCaptureRings = true
            rings[rWrite++] = ring
          }
          rings.length = rWrite
        }

        const particles = particlesRef.current
        let hasSourceOverAsh = false
        if (particles.length > 0) {
          let ptWrite = 0
          for (let i = 0; i < particles.length; i++) {
            const pt = particles[i]
            pt.life += dt
            if (pt.life >= pt.maxLife) continue
            pt.x += pt.vx * dt + Math.sin(t * 9 + pt.seed) * dt * cw * 0.16
            pt.y += pt.vy * dt
            if (pt.kind === 'ash' && pt.life / pt.maxLife >= 0.45) {
              hasSourceOverAsh = true
            }
            particles[ptWrite++] = pt
          }
          particles.length = ptWrite
        }

        ctx.globalCompositeOperation = 'lighter'

        const { unitW, unitH, glowW, glowH, padW, padH } = sprites
        const outerCount = vfxTierRef.current === 'reduced' ? 2 : 6
        const innerCount = vfxTierRef.current === 'reduced' ? 1 : 3
        const maxParticles = vfxTierRef.current === 'reduced' ? 80 : 280

        for (let cIdx = 0; cIdx < fires.length; cIdx++) {
          const cell = fires[cIdx]
          const x = BLEED + toVisualCol(cell.file, orient) * cw
          const y = BLEED + toVisualRow(cell.rank, orient) * ch
          const baseY = y + ch * 0.94
          const imminent = cell.minRemaining === 1
          const overlap = cell.hasWhite && cell.hasBlack
          const seedBase = cell.file * 41 + cell.rank * 97
          const intensity = imminent ? 1.24 : 0.94
          const speed = imminent ? 10.5 : 7.2

          const glowPulse = 0.72 + 0.28 * Math.sin(t * speed + seedBase)
          const glowSprite = overlap ? sprites.glowOverlap : cell.hasWhite ? sprites.glowWhite : sprites.glowBlack
          ctx.globalAlpha = glowPulse
          ctx.drawImage(glowSprite, x - cw * 0.15, y - ch * 0.15, glowW, glowH)
          ctx.globalAlpha = 1

          for (let i = 0; i < outerCount; i++) {
            const norm = (i + 0.5) / outerCount
            const bell = 1 - Math.abs(norm - 0.5) * 1.55
            const s = seedBase + i * 67
            const flicker = 0.82 + 0.24 * Math.sin(t * speed + s) + 0.1 * Math.cos(t * 14.3 - s)
            const fH = ch * (0.48 + 0.48 * Math.max(0.25, bell)) * intensity * flicker
            const fW = cw * (0.28 + 0.12 * Math.max(0, bell))
            if (fH <= 0) continue
            const sway = cw * 0.15 * (Math.sin(t * 6.4 + s) + 0.45 * Math.cos(t * 11.8 + s * 0.7))
            const bx = x + cw * (0.14 + 0.72 * norm)
            const useWhitePalette = overlap ? i % 2 === 0 : cell.hasWhite
            const tongueSprite = useWhitePalette ? sprites.outerWhite : sprites.outerBlack

            const skew = sway / fH
            const sx = fW / unitW
            const sy = fH / unitH
            ctx.setTransform(dpr * sx, 0, dpr * (-skew * sy), dpr * sy, dpr * bx, dpr * baseY)
            ctx.drawImage(tongueSprite, -padW * 0.5, -padH, padW, padH)
          }

          const innerSprite = overlap ? sprites.innerOverlap : cell.hasWhite ? sprites.innerWhite : sprites.innerBlack
          for (let i = 0; i < innerCount; i++) {
            const s = seedBase + i * 113 + 9
            const flicker = 0.85 + 0.2 * Math.sin(t * (speed + 3) + s)
            const fH = ch * (0.28 + (i === 1 ? 0.14 : 0.04)) * intensity * flicker
            const fW = cw * 0.24
            if (fH <= 0) continue
            const sway = cw * 0.08 * Math.sin(t * 8.1 + s)
            const bx = x + cw * (0.28 + i * 0.22)

            const skew = sway / fH
            const sx = fW / unitW
            const sy = fH / unitH
            ctx.setTransform(dpr * sx, 0, dpr * (-skew * sy), dpr * sy, dpr * bx, dpr * (baseY + 1))
            ctx.drawImage(innerSprite, -padW * 0.5, -padH, padW, padH)
          }

          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

          if (particles.length < maxParticles) {
            const spawnChance = imminent ? 0.42 : 0.22
            if (Math.random() < spawnChance) {
              particles.push({
                x: x + cw * (0.18 + Math.random() * 0.64),
                y: baseY - Math.random() * ch * 0.25,
                vx: (Math.random() - 0.5) * cw * 0.4,
                vy: -ch * ((imminent ? 1.1 : 0.75) + Math.random() * 0.9),
                size: Math.max(1.4, cw * (0.032 + Math.random() * 0.035)),
                life: 0,
                maxLife: 0.45 + Math.random() * 0.45,
                kind: 'ember',
                color: overlap ? (Math.random() < 0.5 ? 'white' : 'black') : cell.hasWhite ? 'white' : 'black',
                seed: Math.random() * 100,
              })
            }
          }
        }

        if (prev && prev.cells.length > 0) {
          const previewSprite = prev.canceledBy.length > 0 ? sprites.previewCanceled : sprites.previewActive
          const pulse = 0.55 + 0.45 * Math.sin(t * 6.5)
          ctx.globalAlpha = pulse
          for (let i = 0; i < prev.cells.length; i++) {
            const sq = prev.cells[i].square
            const x = BLEED + toVisualCol(sq.file, orient) * cw
            const y = BLEED + toVisualRow(sq.rank, orient) * ch
            ctx.drawImage(previewSprite, x, y, cw, ch)
          }
        }

        for (let i = 0; i < rings.length; i++) {
          const ring = rings[i]
          if (ring.kind === 'capture') continue
          const p = ring.life / ring.maxLife
          const ease = 1 - Math.pow(1 - p, 3)

          if (ring.kind === 'shield') {
            ctx.globalAlpha = (1 - p) * 0.9
            ctx.strokeStyle = COLOR_SHIELD_STROKE
            ctx.lineWidth = Math.max(2, cw * 0.08 * (1 - p * 0.6))
            ctx.beginPath()
            ctx.arc(ring.x, ring.y, ring.maxRadius * ease, 0, Math.PI * 2)
            ctx.stroke()

            ctx.globalAlpha = (1 - p) * 0.2
            ctx.fillStyle = COLOR_SHIELD_FILL
            ctx.fill()
          } else if (ring.kind === 'summon') {
            const alpha = Math.sin(p * Math.PI)
            if (ring.fromX !== undefined && ring.fromY !== undefined && p < 0.65) {
              const arcP = p / 0.65
              const mx = (ring.fromX + ring.x) * 0.5
              const my = (ring.fromY + ring.y) * 0.5 - ch * 0.85
              ctx.beginPath()
              ctx.moveTo(ring.fromX, ring.fromY)
              ctx.quadraticCurveTo(mx, my, ring.x, ring.y)

              ctx.globalAlpha = 0.85 * (1 - arcP)
              ctx.strokeStyle = COLOR_SUMMON_OUTER
              ctx.lineWidth = Math.max(2, cw * 0.08)
              ctx.stroke()

              ctx.globalAlpha = 0.95 * (1 - arcP)
              ctx.strokeStyle = COLOR_SUMMON_CORE
              ctx.lineWidth = Math.max(1.2, cw * 0.04)
              ctx.stroke()
            }
            const rad = ring.maxRadius * (0.45 + 0.35 * ease)
            ctx.translate(ring.x, ring.y)
            ctx.rotate(t * 3.4)
            ctx.globalAlpha = alpha * 0.9
            ctx.strokeStyle = COLOR_SIGIL_GREEN
            ctx.lineWidth = 2.2
            ctx.beginPath()
            ctx.arc(0, 0, rad, 0, Math.PI * 2)
            ctx.stroke()

            ctx.globalAlpha = alpha * 0.85
            ctx.strokeStyle = COLOR_SIGIL_PURPLE
            ctx.beginPath()
            const diamond = rad * 0.85
            ctx.moveTo(diamond, 0)
            ctx.lineTo(0, diamond)
            ctx.lineTo(-diamond, 0)
            ctx.lineTo(0, -diamond)
            ctx.closePath()
            ctx.stroke()
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          } else {
            ctx.globalAlpha = (1 - p) * 0.95
            ctx.strokeStyle = COLOR_BURN_RING
            ctx.lineWidth = Math.max(2, cw * 0.09 * (1 - p))
            ctx.beginPath()
            ctx.arc(ring.x, ring.y, ring.maxRadius * ease, 0, Math.PI * 2)
            ctx.stroke()
          }
        }

        for (let i = 0; i < particles.length; i++) {
          const pt = particles[i]
          const p = pt.life / pt.maxLife
          const alpha = 1 - p * p

          if (pt.kind === 'ash') {
            if (p >= 0.45) continue
            ctx.globalAlpha = alpha
            ctx.fillStyle = p < 0.35 ? COLOR_ASH_HOT : COLOR_ASH_MID
            ctx.translate(pt.x, pt.y)
            ctx.rotate(pt.seed + t * 5)
            const s = pt.size * (1 - p * 0.4)
            ctx.fillRect(-s * 0.7, -s * 0.4, s * 1.4, s * 0.8)
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
            continue
          }

          if (pt.kind === 'shield') {
            ctx.globalAlpha = alpha * 0.9
            ctx.fillStyle = COLOR_SHIELD_PT
          } else if (pt.kind === 'arcane') {
            ctx.globalAlpha = alpha * 0.9
            ctx.fillStyle = pt.seed % 2 > 1 ? COLOR_ARCANE_PURPLE : COLOR_ARCANE_GREEN
          } else if (pt.kind === 'impact') {
            ctx.globalAlpha = alpha * 0.9
            ctx.fillStyle = COLOR_IMPACT_PT
          } else if (pt.color === 'black') {
            ctx.globalAlpha = p < 0.3 ? alpha : alpha * 0.88
            ctx.fillStyle = p < 0.3 ? COLOR_BLACK_CORE : COLOR_BLACK_EMBER
          } else {
            ctx.globalAlpha = p < 0.3 ? alpha : alpha * 0.88
            ctx.fillStyle = p < 0.3 ? COLOR_WHITE_CORE : COLOR_WHITE_EMBER
          }

          const radius = pt.size * (pt.kind === 'breath' ? 1 - p * 0.5 : 1 - p * 0.3)
          ctx.beginPath()
          ctx.arc(pt.x, pt.y, Math.max(0.8, radius), 0, Math.PI * 2)
          ctx.fill()
        }

        if (hasCaptureRings || hasSourceOverAsh) {
          ctx.globalCompositeOperation = 'source-over'
          if (hasCaptureRings) {
            for (let i = 0; i < rings.length; i++) {
              const ring = rings[i]
              if (ring.kind !== 'capture') continue
              const p = ring.life / ring.maxLife
              const ease = 1 - Math.pow(1 - p, 3)
              ctx.globalAlpha = (1 - p) * 0.85
              ctx.strokeStyle = COLOR_CAPTURE_RING
              ctx.lineWidth = 2.4 * (1 - p)
              ctx.beginPath()
              ctx.arc(ring.x, ring.y, ring.maxRadius * ease, 0, Math.PI * 2)
              ctx.stroke()
            }
          }
          if (hasSourceOverAsh) {
            for (let i = 0; i < particles.length; i++) {
              const pt = particles[i]
              if (pt.kind !== 'ash') continue
              const p = pt.life / pt.maxLife
              if (p < 0.45) continue
              const alpha = 1 - p * p
              ctx.globalAlpha = p < 0.7 ? alpha : alpha * 0.85
              ctx.fillStyle = p < 0.7 ? COLOR_ASH_MID : COLOR_ASH_COOL
              ctx.translate(pt.x, pt.y)
              ctx.rotate(pt.seed + t * 5)
              const s = pt.size * (1 - p * 0.4)
              ctx.fillRect(-s * 0.7, -s * 0.4, s * 1.4, s * 0.8)
              ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
            }
          }
        }

        ctx.globalAlpha = 1
        ctx.globalCompositeOperation = 'source-over'

        const stillActive =
          fires.length > 0 ||
          Boolean(prev?.cells.length) ||
          particles.length > 0 ||
          rings.length > 0 ||
          pending.length > 0

        if (stillActive) {
          rafRef.current = requestAnimationFrame(renderFrame)
        } else {
          rafRef.current = null
          lastTickRef.current = 0
        }
      }

      function wakeLoop() {
        if (typeof document !== 'undefined' && document.hidden) return
        if (rafRef.current !== null) return
        const hasWork =
          fireRef.current.length > 0 ||
          Boolean(previewRef.current?.cells.length) ||
          particlesRef.current.length > 0 ||
          ringsRef.current.length > 0 ||
          pendingRef.current.length > 0
        if (!hasWork) {
          const { w, h, dpr } = sizeRef.current
          ctx?.setTransform(dpr, 0, 0, dpr, 0, 0)
          ctx?.clearRect(0, 0, w, h)
          return
        }
        lastTickRef.current = performance.now()
        rafRef.current = requestAnimationFrame(renderFrame)
      }

      function onVisibilityChange() {
        if (!document.hidden) wakeLoop()
      }

      wakeLoopRef.current = wakeLoop
      wakeLoop()
      document.addEventListener('visibilitychange', onVisibilityChange)

      return () => {
        observer.disconnect()
        document.removeEventListener('visibilitychange', onVisibilityChange)
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }, [])

    useEffect(() => {
      wakeLoopRef.current()
    }, [activeFireCells, preview, orientation, vfxTier])

    return <canvas ref={canvasRef} className="board-vfx-canvas" aria-hidden="true" />
  }),
)
