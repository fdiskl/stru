// Effects you hold down while playing. They sit across the whole mix.
import type { Engine } from './engine.ts'

export type Hold = 'stutter' | 'roll' | 'tape' | 'backwards' | 'under' | 'thin' | 'throw' | 'crunch'
export const HOLDS: { id: Hold; label: string; about: string }[] = [
  { id: 'stutter', label: 'Stutter', about: 'Repeat the last 8th note' },
  { id: 'roll', label: 'Roll', about: 'Repeat the last 32nd note' },
  { id: 'tape', label: 'Tape stop', about: 'Grind to a halt' },
  { id: 'backwards', label: 'Rewind', about: 'Play backwards from here' },
  { id: 'under', label: 'Underwater', about: 'Close the filter' },
  { id: 'thin', label: 'Thin', about: 'Take all the low end out' },
  { id: 'throw', label: 'Throw', about: 'Mute it and leave the echoes' },
  { id: 'crunch', label: 'Crunch', about: 'Crush it to bits' },
]

// Remembers the last few seconds and can replay them at any speed.
const WORKLET = `
registerProcessor('stru-tape', class extends AudioWorkletProcessor {
  constructor() {
    super()
    this.n = Math.floor(sampleRate * 10)
    this.buf = [new Float32Array(this.n), new Float32Array(this.n)]
    this.w = 0; this.wet = 0; this.mode = ''; this.len = 1; this.from = 0; this.t = 0; this.rate = 1; this.read = 0
    this.port.onmessage = e => {
      const m = e.data
      if (m.mode) { this.mode = m.mode; this.len = Math.max(64, Math.floor(m.len * sampleRate)); this.from = this.w; this.t = 0; this.rate = 1; this.read = 0; this.on = true }
      else this.on = false
    }
  }
  process([input], [out]) {
    const L = input[0], R = input[1] || L, { n, buf } = this
    if (!out[0]) return true
    for (let i = 0; i < out[0].length; i++) {
      const l = L ? L[i] : 0, r = R ? R[i] : 0
      buf[0][this.w] = l; buf[1][this.w] = r
      this.wet += ((this.on ? 1 : 0) - this.wet) * 0.008
      if (this.wet < 0.0005 && !this.on) { out[0][i] = l; if (out[1]) out[1][i] = r }
      else {
        let at, g = 1
        if (this.mode === 'loop') {
          const p = this.t % this.len
          at = this.from - this.len + p
          g = Math.min(1, p / 60, (this.len - p) / 60)
        } else if (this.mode === 'tape') {
          this.rate = Math.max(0, this.rate - 1 / (sampleRate * 0.9))
          this.read += this.rate * this.rate
          at = this.from + this.read
          g = Math.min(1, this.rate * 5)
        } else at = this.from - Math.min(this.t, n * 0.8)
        const k = Math.floor(at), f = at - k, a = ((k % n) + n) % n, b = (a + 1) % n
        for (let c = 0; c < out.length; c++) {
          const dry = c ? r : l, wet = (buf[c][a] * (1 - f) + buf[c][b] * f) * g
          out[c][i] = dry * (1 - this.wet) + wet * this.wet
        }
      }
      this.t++
      this.w = (this.w + 1) % n
    }
    return true
  }
})`

export class Performer {
  held = new Set<Hold>()
  private tape: AudioWorkletNode | null = null
  private low: BiquadFilterNode
  private high: BiquadFilterNode
  private dry: GainNode
  private send: GainNode
  private crunch: GainNode
  private clean: GainNode
  private delay: DelayNode
  private ctx: AudioContext

  constructor(ctx: AudioContext, engine: Engine) {
    this.ctx = ctx
    const g = (v: number) => { const n = ctx.createGain(); n.gain.value = v; return n }
    this.low = ctx.createBiquadFilter(); this.low.type = 'lowpass'; this.low.frequency.value = 20000; this.low.Q.value = 3
    this.high = ctx.createBiquadFilter(); this.high.type = 'highpass'; this.high.frequency.value = 10; this.high.Q.value = 1
    this.dry = g(1); this.send = g(0); this.clean = g(1); this.crunch = g(0)
    this.delay = ctx.createDelay(2)
    const back = g(0.72), tone = ctx.createBiquadFilter()
    tone.type = 'bandpass'; tone.frequency.value = 1300; tone.Q.value = 0.4
    const steps = ctx.createWaveShaper(), c = new Float32Array(2049)
    for (let i = 0; i < c.length; i++) c[i] = Math.round(((i / 1024) - 1) * 5) / 5
    steps.curve = c

    engine.insertIn.disconnect()
    const enter = g(1)
    engine.insertIn.connect(enter)
    this.low.connect(this.high)
    this.high.connect(this.clean).connect(this.dry)
    this.high.connect(this.crunch).connect(steps).connect(g(0.7)).connect(this.dry)
    this.dry.connect(engine.insertOut)
    this.high.connect(this.send).connect(this.delay).connect(tone).connect(back).connect(this.delay)
    tone.connect(engine.insertOut)

    enter.connect(this.low)
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
    ctx.audioWorklet?.addModule(url).then(() => {
      this.tape = new AudioWorkletNode(ctx, 'stru-tape', { outputChannelCount: [2] })
      enter.disconnect()
      enter.connect(this.tape).connect(this.low)
    }).catch(() => { /* Some sandboxes block worklets; the other holds still work. */ })
  }

  set(id: Hold, on: boolean, barSec: number) {
    if (on === this.held.has(id)) return
    if (on) this.held.add(id); else this.held.delete(id)
    const t = this.ctx.currentTime
    const to = (p: AudioParam, v: number, s: number) => { p.cancelScheduledValues(t); p.setTargetAtTime(v, t, s) }
    switch (id) {
      case 'stutter': case 'roll': case 'tape': case 'backwards':
        this.tape?.port.postMessage(on ? { mode: id === 'tape' ? 'tape' : id === 'backwards' ? 'backwards' : 'loop', len: barSec / (id === 'roll' ? 32 : 8) } : { mode: '' })
        break
      case 'under': to(this.low.frequency, on ? 260 : 20000, on ? 0.18 : 0.06); break
      case 'thin': to(this.high.frequency, on ? 1600 : 10, on ? 0.15 : 0.03); break
      case 'throw':
        if (on) this.delay.delayTime.setValueAtTime(Math.min(1.9, barSec * 0.1875), t)
        to(this.send.gain, on ? 0.9 : 0, on ? 0.005 : 0.02)
        // Let one hit into the echoes, then cut the source.
        this.dry.gain.cancelScheduledValues(t)
        this.dry.gain.setTargetAtTime(on ? 0 : 1, on ? t + barSec / 16 : t, 0.01)
        if (on) this.send.gain.setTargetAtTime(0, t + barSec / 8, 0.02)
        break
      case 'crunch': to(this.crunch.gain, on ? 1.3 : 0, 0.005); to(this.clean.gain, on ? 0 : 1, 0.005); break
    }
  }
}
