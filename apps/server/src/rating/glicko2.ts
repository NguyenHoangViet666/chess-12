export interface Glicko2Rating {
  elo: number
  rd: number
  volatility: number
}

const GLICKO_SCALE = 173.7178
const DEFAULT_TAU = 0.5
const MIN_RD = 30
const MAX_RD = 350
const CONVERGENCE_EPS = 0.000001

function g(phi: number): number {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI))
}

function expectedScore(mu: number, muOpp: number, phiOpp: number): number {
  return 1 / (1 + Math.exp(-g(phiOpp) * (mu - muOpp)))
}

export function isProvisional(rd: number, gamesPlayed: number): boolean {
  return rd > 110 || gamesPlayed < 10
}

export function updateGlicko2(
  player: Glicko2Rating,
  opponent: Glicko2Rating,
  score: 0 | 0.5 | 1,
  tau = DEFAULT_TAU,
): Glicko2Rating {
  const mu = (player.elo - 1500) / GLICKO_SCALE
  const phi = player.rd / GLICKO_SCALE
  const sigma = player.volatility

  const muOpp = (opponent.elo - 1500) / GLICKO_SCALE
  const phiOpp = opponent.rd / GLICKO_SCALE

  const gOpp = g(phiOpp)
  const E = expectedScore(mu, muOpp, phiOpp)
  const v = 1 / (gOpp * gOpp * E * (1 - E))
  const delta = v * gOpp * (score - E)

  const a = Math.log(sigma * sigma)
  const deltaSq = delta * delta
  const phiSq = phi * phi

  function f(x: number): number {
    const expX = Math.exp(x)
    const num1 = expX * (deltaSq - phiSq - v - expX)
    const den1 = 2 * Math.pow(phiSq + v + expX, 2)
    return num1 / den1 - (x - a) / (tau * tau)
  }

  let A = a
  let B: number
  if (deltaSq > phiSq + v) {
    B = Math.log(deltaSq - phiSq - v)
  } else {
    let k = 1
    while (f(a - k * tau) < 0 && k < 100) {
      k++
    }
    B = a - k * tau
  }

  let fA = f(A)
  let fB = f(B)

  let iter = 0
  while (Math.abs(B - A) > CONVERGENCE_EPS && iter < 100) {
    iter++
    const C = A + ((A - B) * fA) / (fB - fA)
    const fC = f(C)
    if (fC * fB <= 0) {
      A = B
      fA = fB
    } else {
      fA = fA / 2
    }
    B = C
    fB = fC
  }

  const nextSigma = Math.exp(A / 2)
  const phiStar = Math.sqrt(phiSq + nextSigma * nextSigma)
  const nextPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v)
  const nextMu = mu + nextPhi * nextPhi * gOpp * (score - E)

  const nextElo = Math.round(1500 + GLICKO_SCALE * nextMu)
  const nextRd = Number(Math.min(MAX_RD, Math.max(MIN_RD, GLICKO_SCALE * nextPhi)).toFixed(2))
  const clampedVol = Number(Math.min(0.2, Math.max(0.01, nextSigma)).toFixed(6))

  return {
    elo: nextElo,
    rd: nextRd,
    volatility: clampedVol,
  }
}

export function settleHeadToHeadGlicko2(
  white: Glicko2Rating,
  black: Glicko2Rating,
  result: 'white_win' | 'black_win' | 'draw',
): { white: Glicko2Rating; black: Glicko2Rating } {
  const whiteScore: 0 | 0.5 | 1 = result === 'white_win' ? 1 : result === 'black_win' ? 0 : 0.5
  const blackScore: 0 | 0.5 | 1 = (1 - whiteScore) as 0 | 0.5 | 1
  return {
    white: updateGlicko2(white, black, whiteScore),
    black: updateGlicko2(black, white, blackScore),
  }
}
