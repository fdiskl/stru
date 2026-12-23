import type { Program } from '../lang/run.ts'
import { Engine, type Sample } from './engine.ts'

/** Render bars to stereo audio, faster than real time. */
export async function render(program: Program, bars: number, samples: Map<string, Sample> = new Map(), rate = 44100, progress?: (done: number) => void): Promise<AudioBuffer> {
  const tail = 3, starts = [0.02]
  for (let b = 0; b < bars; b++) starts.push(starts[b] + program.bar(b).seconds)
  const ctx = new OfflineAudioContext(2, Math.ceil((starts[bars] + tail) * rate), rate)
  const e = new Engine(ctx)
  e.sounds = program.sounds
  e.samples = samples
  const schedule = (b: number) => {
    const bar = program.bar(b)
    e.prepare(bar)
    for (const n of bar.notes.toSorted(byTime)) e.play(n, Math.max(0, starts[b] + (n.t - b) * bar.seconds), bar.seconds)
    for (let i = 0; i < 64; i++) e.setMix(bar.mix, b + i / 64, starts[b] + (i / 64) * bar.seconds)
  }
  // Building each bar just before it is needed keeps the graph small and fast.
  const stepwise = typeof ctx.suspend === 'function'
  for (let b = 0; b < bars; b++) {
    if (!stepwise || b < 2) schedule(b)
    else ctx.suspend(starts[b - 1]).then(() => { schedule(b); progress?.(b / bars); return ctx.resume() })
  }
  return ctx.startRendering()
}

/** Kicks go last at any instant, so tracks playing alongside them get ducked too. */
export const byTime = (a: { t: number; sound: string }, b: { t: number; sound: string }) =>
  Math.abs(a.t - b.t) > 1e-6 ? a.t - b.t : (a.sound === 'kick' ? 1 : 0) - (b.sound === 'kick' ? 1 : 0)

export function wav(a: AudioBuffer): Blob {
  const n = a.length, v = new DataView(new ArrayBuffer(44 + n * 4))
  const text = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  text(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); text(8, 'WAVEfmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true)
  v.setUint32(24, a.sampleRate, true); v.setUint32(28, a.sampleRate * 4, true)
  v.setUint16(32, 4, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, n * 4, true)
  const l = a.getChannelData(0), r = a.getChannelData(1)
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, l[i])) * 32767, true)
    v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, r[i])) * 32767, true)
  }
  return new Blob([v.buffer], { type: 'audio/wav' })
}
