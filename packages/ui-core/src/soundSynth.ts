import { usePreferencesStore } from './stores.js'

interface AudioContextLike {
  currentTime: number
  destination: unknown
  state?: string
  resume?: () => Promise<void>
  createOscillator: () => {
    type: string
    frequency: { setValueAtTime: (val: number, time: number) => void; exponentialRampToValueAtTime: (val: number, time: number) => void }
    connect: (node: unknown) => void
    start: (when?: number) => void
    stop: (when?: number) => void
  }
  createGain: () => {
    gain: { setValueAtTime: (val: number, time: number) => void; exponentialRampToValueAtTime: (val: number, time: number) => void }
    connect: (node: unknown) => void
  }
}

class SoundSynthesizer {
  private ctx: AudioContextLike | null = null

  private ensureContext(): AudioContextLike | null {
    if (!usePreferencesStore.getState().soundEnabled) return null
    const g = globalThis as unknown as {
      AudioContext?: new () => AudioContextLike
      webkitAudioContext?: new () => AudioContextLike
    }
    const Ctor = g.AudioContext ?? g.webkitAudioContext
    if (!Ctor) return null
    if (!this.ctx) {
      try {
        this.ctx = new Ctor()
      } catch {
        return null
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume?.().catch(() => undefined)
    }
    return this.ctx
  }

  private tone(freqStart: number, freqEnd: number, durationSec: number, gainPeak = 0.08, type = 'triangle') {
    const ctx = this.ensureContext()
    if (!ctx) return
    try {
      const now = ctx.currentTime
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(freqStart, now)
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec)
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + durationSec + 0.02)
    } catch {
      // ignore WebAudio autoplay blocks before first gesture
    }
  }

  playMove(): void {
    this.tone(240, 175, 0.075, 0.07, 'triangle')
  }

  playCapture(): void {
    this.tone(330, 110, 0.11, 0.11, 'sawtooth')
  }

  playFire(): void {
    this.tone(180, 95, 0.22, 0.12, 'sawtooth')
    this.tone(420, 210, 0.16, 0.06, 'sine')
  }

  playCheck(): void {
    this.tone(620, 520, 0.14, 0.1, 'sine')
  }

  playCastle(): void {
    this.tone(280, 350, 0.1, 0.08, 'triangle')
  }

  playResurrect(): void {
    this.tone(260, 520, 0.2, 0.09, 'sine')
  }

  playStart(): void {
    this.tone(440, 587, 0.15, 0.08, 'triangle')
  }

  playEnd(): void {
    this.tone(523, 392, 0.28, 0.09, 'triangle')
  }

  playLowTime(): void {
    this.tone(880, 880, 0.06, 0.05, 'sine')
  }
}

export const soundSynth = new SoundSynthesizer()
