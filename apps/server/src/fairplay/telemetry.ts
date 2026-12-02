export interface MoveTelemetrySample {
  userId: number
  ply: number
  thinkTimeMs: number
  clockRemainingMs: number
}

export interface TimingAnomalyAssessment {
  suspicious: boolean
  suspicionScore: number
  meanMs: number
  stdDevMs: number
  sampleCount: number
}

export class FairPlayTelemetryTracker {
  private readonly samplesByMatchUser = new Map<string, MoveTelemetrySample[]>()

  record(matchId: string, sample: MoveTelemetrySample): void {
    const key = `${matchId}:${sample.userId}`
    const arr = this.samplesByMatchUser.get(key)
    if (arr) {
      arr.push(sample)
    } else {
      this.samplesByMatchUser.set(key, [sample])
    }
  }

  evaluate(matchId: string, userId: number): TimingAnomalyAssessment {
    const arr = this.samplesByMatchUser.get(`${matchId}:${userId}`) ?? []
    if (arr.length < 12) {
      return { suspicious: false, suspicionScore: 0, meanMs: 0, stdDevMs: 0, sampleCount: arr.length }
    }
    const times = arr.map(s => s.thinkTimeMs)
    const meanMs = times.reduce((a, b) => a + b, 0) / times.length
    const variance = times.reduce((acc, t) => acc + (t - meanMs) ** 2, 0) / times.length
    const stdDevMs = Math.sqrt(variance)

    // Flag robotic near-constant non-trivial cadence (stdDev < 65ms across 12+ moves with mean >= 800ms)
    const roboticPacing = meanMs >= 800 && stdDevMs < 65
    const score = roboticPacing ? Number(Math.min(99, 60 + (65 - stdDevMs)).toFixed(2)) : 0
    return {
      suspicious: roboticPacing,
      suspicionScore: score,
      meanMs: Math.round(meanMs),
      stdDevMs: Math.round(stdDevMs),
      sampleCount: arr.length,
    }
  }

  clearMatch(matchId: string): void {
    for (const key of this.samplesByMatchUser.keys()) {
      if (key.startsWith(`${matchId}:`)) {
        this.samplesByMatchUser.delete(key)
      }
    }
  }
}
