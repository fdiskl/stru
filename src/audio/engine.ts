// Plays Notes on a Web Audio context. The same engine runs live and offline,
// so an exported file is exactly what you heard.
import type { Bar, Moving, Note, Param } from '../lang/run.ts'
import { SOUNDS, type Sound } from '../lang/words.ts'
import { drawBreak, drawDrum, drawHall, drawPiano, drawString } from './drums.ts'

type Osc = [type: OscillatorType | 'pulse', semis: number, gain: number]
type Preset = {
  osc: Osc[]
  unison?: number
  detune?: number
  width?: number
  a: number; d: number; s: number; r: number
  /** Filter: resting cutoff in Hz, envelope in octaves, envelope time, resonance, 12 or 24 dB. */
  cut: number; env: number; fd: number; q: number; steep?: boolean
  vibrato?: number
  gain: number
  vowel?: string
  glide?: number
}

const PRESETS: Record<string, Preset> = {
  bass: { osc: [['sawtooth', 0, 0.6], ['square', -12, 0.4], ['sine', -12, 0.35]], a: 0.003, d: 0.3, s: 0.55, r: 0.09, cut: 380, env: 2.4, fd: 0.13, q: 2.5, steep: true, gain: 0.36 },
  sub: { osc: [['sine', 0, 1], ['triangle', 0, 0.22]], a: 0.006, d: 0.5, s: 0.9, r: 0.1, cut: 900, env: 0, fd: 0.1, q: 0.5, gain: 0.34 },
  acid: { osc: [['sawtooth', 0, 1]], a: 0.002, d: 0.35, s: 0.5, r: 0.05, cut: 320, env: 2.7, fd: 0.14, q: 13, steep: true, gain: 0.34 },
  reese: { osc: [['sawtooth', 0, 0.6], ['sine', -12, 0.5]], unison: 4, detune: 26, width: 0.5, a: 0.01, d: 0.4, s: 0.9, r: 0.12, cut: 620, env: 0.5, fd: 0.3, q: 1.2, steep: true, gain: 0.27 },
  lead: { osc: [['sawtooth', 0, 0.55], ['square', 0, 0.35]], unison: 2, detune: 9, width: 0.3, a: 0.008, d: 0.35, s: 0.65, r: 0.16, cut: 2300, env: 1.1, fd: 0.2, q: 1.8, vibrato: 9, gain: 0.26, glide: 0.018 },
  saw: { osc: [['sawtooth', 0, 1]], unison: 7, detune: 24, width: 0.9, a: 0.006, d: 0.5, s: 0.75, r: 0.18, cut: 5200, env: 0.6, fd: 0.2, q: 0.6, gain: 0.23 },
  square: { osc: [['square', 0, 1]], a: 0.004, d: 0.3, s: 0.7, r: 0.08, cut: 4200, env: 0.4, fd: 0.1, q: 0.7, gain: 0.17 },
  sine: { osc: [['sine', 0, 1]], a: 0.006, d: 0.4, s: 0.8, r: 0.12, cut: 16000, env: 0, fd: 0.1, q: 0.5, gain: 0.26 },
  chip: { osc: [['pulse', 0, 1]], a: 0.001, d: 0.12, s: 0.6, r: 0.02, cut: 14000, env: 0, fd: 0.1, q: 0.5, gain: 0.2, vibrato: 6 },
  pluck: { osc: [['sawtooth', 0, 0.6], ['triangle', 0, 0.6], ['square', 12, 0.12]], unison: 2, detune: 11, width: 0.5, a: 0.001, d: 0.22, s: 0, r: 0.2, cut: 700, env: 2.9, fd: 0.075, q: 1.4, gain: 0.42 },
  stab: { osc: [['sawtooth', 0, 0.8], ['square', 0, 0.3]], unison: 3, detune: 14, width: 0.7, a: 0.002, d: 0.26, s: 0.12, r: 0.16, cut: 850, env: 2.2, fd: 0.1, q: 1.5, gain: 0.32 },
  pad: { osc: [['sawtooth', 0, 0.8], ['triangle', -12, 0.5]], unison: 4, detune: 19, width: 1, a: 0.35, d: 1, s: 0.85, r: 0.9, cut: 1150, env: 0.8, fd: 0.9, q: 0.6, gain: 0.2 },
  strings: { osc: [['sawtooth', 0, 1]], unison: 5, detune: 15, width: 1, a: 0.13, d: 0.6, s: 0.85, r: 0.4, cut: 2700, env: 0.4, fd: 0.4, q: 0.5, vibrato: 7, gain: 0.18 },
  choir: { osc: [['sawtooth', 0, 0.9], ['triangle', 0, 0.3]], unison: 4, detune: 17, width: 0.8, a: 0.14, d: 0.5, s: 0.9, r: 0.4, cut: 6000, env: 0, fd: 0.4, q: 0.5, vibrato: 14, gain: 0.19, vowel: 'a' },
}

/** Carrier : modulator ratio, brightness, and how fast each fades. */
type FM = { ratio: number; index: number; mod: number; amp: number; r: number; sustain?: number; tine?: [ratio: number, gain: number, decay: number]; gain: number }
const FMS: Record<string, FM> = {
  keys: { ratio: 1, index: 1.5, mod: 0.5, amp: 1.5, r: 0.22, tine: [14, 0.11, 0.06], gain: 0.27 },
  bell: { ratio: 3.51, index: 3.2, mod: 0.7, amp: 1.3, r: 1.1, tine: [2.76, 0.3, 0.5], gain: 0.2 },
  marimba: { ratio: 4, index: 0.9, mod: 0.035, amp: 0.26, r: 0.25, tine: [9.2, 0.09, 0.02], gain: 0.4 },
}

const FORMANTS: Record<string, [number, number, number][]> = {
  a: [[730, 1, 7], [1150, 0.55, 9], [2600, 0.22, 11]],
  e: [[440, 1, 7], [1850, 0.45, 11], [2550, 0.25, 12]],
  i: [[290, 1, 6], [2100, 0.35, 13], [2950, 0.22, 13]],
  o: [[460, 1, 7], [820, 0.55, 9], [2600, 0.12, 11]],
  u: [[330, 1, 6], [650, 0.35, 8], [2500, 0.07, 11]],
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

type Channel = {
  key: string
  input: GainNode
  out: GainNode
  duck: GainNode
  depth: number
  drive?: { pre: GainNode; post: GainNode }
  crush?: WaveShaperNode
  bits?: number
  chorus?: GainNode
  echo?: { send: GainNode; delays: DelayNode[]; loop: GainNode }
  reverb?: GainNode
  lastHz: number
  probe?: AnalyserNode
  nodes: AudioNode[]
}

/** `bars`: stretch it (tape style) to last this long, whatever the tempo. */
export type Sample = { buffer: AudioBuffer; root: number; bars?: number }

export class Engine {
  ctx: BaseAudioContext
  sounds: Record<string, Sound> = SOUNDS
  /** Shared by every engine, so sounds loaded before the first click are there after it. */
  static samples = new Map<string, Sample>()
  samples = Engine.samples
  /** Where channels meet; then whole-mix filters; then `insert` for performance effects. */
  mix: GainNode
  low: BiquadFilterNode
  high: BiquadFilterNode
  level: GainNode
  insertIn: GainNode
  insertOut: GainNode
  hall: ConvolverNode
  meter: AnalyserNode
  private channels = new Map<string, Channel>()
  private buffers = new Map<string, AudioBuffer>()
  private live = new Set<AudioScheduledSourceNode>()
  private openHats: { t: number; g: GainNode }[] = []
  private pulse: PeriodicWave
  private organ: PeriodicWave

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n }
    this.mix = g()
    this.low = ctx.createBiquadFilter()
    this.low.type = 'lowpass'; this.low.frequency.value = 20000; this.low.Q.value = 0.8
    this.high = ctx.createBiquadFilter()
    this.high.type = 'highpass'; this.high.frequency.value = 10; this.high.Q.value = 0.5
    this.level = g()
    this.insertIn = g()
    this.insertOut = g(0.62)
    const glue = ctx.createDynamicsCompressor()
    glue.threshold.value = -16; glue.ratio.value = 2.2; glue.attack.value = 0.012; glue.release.value = 0.16; glue.knee.value = 8
    const limit = ctx.createDynamicsCompressor()
    limit.threshold.value = -4; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.08; limit.knee.value = 0
    const clip = ctx.createWaveShaper()
    clip.curve = curve(x => { const a = Math.abs(x); return Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18)) })
    this.meter = ctx.createAnalyser()
    this.meter.fftSize = 1024
    this.mix.connect(this.low).connect(this.high).connect(this.level).connect(this.insertIn).connect(this.insertOut)
    // Browsers add make-up gain to their compressors; take it back out again.
    const warm = ctx.createBiquadFilter(), air = ctx.createBiquadFilter()
    warm.type = 'lowshelf'; warm.frequency.value = 130; warm.gain.value = -3
    air.type = 'highshelf'; air.frequency.value = 4500; air.gain.value = 2.5
    this.insertOut.connect(warm).connect(air).connect(glue).connect(g(0.62)).connect(limit).connect(g(0.8)).connect(clip).connect(ctx.destination)
    clip.connect(this.meter)

    this.hall = ctx.createConvolver()
    this.hall.normalize = false
    const ir = drawHall(ctx.sampleRate), b = ctx.createBuffer(2, ir[0].length, ctx.sampleRate)
    ir.forEach((d, i) => b.copyToChannel(d, i))
    this.hall.buffer = b
    this.hall.connect(this.mix)

    const n = 48, real = new Float32Array(n), imag = new Float32Array(n)
    for (let k = 1; k < n; k++) real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * 0.25)
    this.pulse = ctx.createPeriodicWave(real, imag)
    const bars = new Float32Array(17)
    for (const [k, v] of [[1, 0.8], [2, 1], [3, 0.65], [4, 0.45], [6, 0.18], [8, 0.3], [12, 0.06], [16, 0.12]]) bars[k] = v
    this.organ = ctx.createPeriodicWave(new Float32Array(17), bars)
  }

  // ───────── channels ─────────

  private channel(id: string, uses: Set<string>): Channel {
    const key = [...uses].filter(u => ['drive', 'crush', 'chorus', 'echo', 'reverb'].includes(u)).sort().join()
    const old = this.channels.get(id)
    if (old?.key === key) return old
    if (old) this.retire(old)
    const { ctx } = this, nodes: AudioNode[] = []
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; nodes.push(n); return n }
    const ch: Channel = { key, input: g(), out: g(), duck: g(), depth: 0, lastHz: 0, nodes }
    let at: AudioNode = ch.input
    const then = (n: AudioNode) => { at.connect(n); at = n; nodes.push(n) }
    if (uses.has('drive')) {
      const pre = g(), post = g(), shape = ctx.createWaveShaper()
      shape.curve = curve(x => Math.tanh(x * 8))
      shape.oversample = '2x'
      ch.drive = { pre, post }
      then(pre); then(shape); then(post)
    }
    if (uses.has('crush')) {
      const pre = g(2.2), post = g(1 / 2.2)
      ch.crush = ctx.createWaveShaper()
      then(pre); then(ch.crush); then(post)
    }
    if (uses.has('chorus')) {
      const wet = g(0), sum = g(), join = ctx.createChannelMerger(2)
      nodes.push(join)
      for (const [i, base, rate] of [[0, 0.013, 0.55], [1, 0.019, 0.71]]) {
        const d = ctx.createDelay(0.06), lfo = ctx.createOscillator(), depth = g(0.0032)
        d.delayTime.value = base
        lfo.frequency.value = rate
        lfo.connect(depth).connect(d.delayTime)
        lfo.start()
        at.connect(d).connect(join, 0, i)
        nodes.push(d, lfo)
      }
      join.connect(wet).connect(sum)
      ch.chorus = wet
      then(sum)
    }
    then(ch.duck)
    then(ch.out)
    ch.out.connect(this.mix)
    if (uses.has('reverb')) {
      ch.reverb = g(0)
      ch.out.connect(ch.reverb).connect(this.hall)
    }
    if (uses.has('echo')) {
      const send = g(0), loop = g(0.5), l = ctx.createDelay(8), r = ctx.createDelay(8), join = ctx.createChannelMerger(2)
      const mono = g(), dark = ctx.createBiquadFilter(), thin = ctx.createBiquadFilter()
      mono.channelCount = 1; mono.channelCountMode = 'explicit'
      dark.type = 'lowpass'; dark.frequency.value = 3800; dark.Q.value = 0.3
      thin.type = 'highpass'; thin.frequency.value = 220; thin.Q.value = 0.3
      // Ping-pong: left feeds right feeds left, losing a little top each time.
      ch.out.connect(send).connect(mono).connect(l)
      l.connect(r)
      r.connect(dark).connect(thin).connect(loop).connect(l)
      l.connect(join, 0, 0)
      const quieter = g(0.75)
      r.connect(quieter).connect(join, 0, 1)
      join.connect(this.mix)
      if (ch.reverb) join.connect(ch.reverb)
      nodes.push(l, r, join, dark, thin)
      ch.echo = { send, delays: [l, r], loop }
    }
    this.channels.set(id, ch)
    return ch
  }

  private retire(ch: Channel) {
    // Let tails ring out before disconnecting.
    const kill = () => { for (const n of ch.nodes) { if (n instanceof OscillatorNode) n.stop(); n.disconnect() } }
    if (typeof OfflineAudioContext !== 'undefined' && this.ctx instanceof OfflineAudioContext) return
    setTimeout(kill, 6000)
  }

  /** Forget channels for tracks that no longer exist. */
  prune(ids: Set<string>) {
    for (const [id, ch] of this.channels) if (!ids.has(id) && !id.startsWith('~')) { this.retire(ch); this.channels.delete(id) }
  }

  // ───────── notes ─────────

  /** Get channels ready for what a bar needs. */
  prepare(bar: Bar) { for (const t of bar.tracks) if (!t.muted) this.channel(t.id, t.uses) }

  /** One bad note must never stop the rest of the music. */
  play(n: Note, time: number, barSec: number) {
    if (n.midi !== null) {
      if (!Number.isFinite(n.midi)) return
      n = { ...n, midi: clamp(n.midi, 0, 127) }
    }
    try { this.sound(n, time, barSec) } catch (e) { console.warn('Could not play a note', n, e) }
  }

  private sound(n: Note, time: number, barSec: number) {
    const ch = this.channels.get(n.track) ?? this.channel(n.track, new Set(Object.keys(n.p)))
    // A pluck starts at once: a sound that swells in would be gone before it got loud.
    if (n.p.decay !== undefined && n.p.attack === undefined) n = { ...n, p: { ...n.p, attack: 0.004 } }
    const p = n.p
    const now = (v: Param | undefined, d: number) => { const x = typeof v === 'number' ? v : typeof v === 'function' ? v(n.t) : d; return Number.isFinite(x) ? x : d }
    time = Math.max(time, this.ctx.currentTime) + now(p.strumAt, 0)
    const dur = Math.max(0.012, n.d * barSec)
    const meta = this.sounds[n.sound]

    ch.depth = clamp(now(p.duck, 0), 0, 1)
    if (ch.drive) {
      const a = clamp(now(p.drive, 0), 0, 1), k = 1 + a * a * 45
      ch.drive.pre.gain.setValueAtTime(k / 8, time)
      ch.drive.post.gain.setValueAtTime((0.36 / Math.tanh(0.36 * k)) * (1 + a * 0.15), time)
    }
    if (ch.crush) {
      const bits = clamp(now(p.crush, 16), 1, 16)
      if (bits !== ch.bits) {
        const q = 2 ** (bits - 1)
        ch.crush.curve = curve(x => Math.round(x * q) / q)
        ch.bits = bits
      }
    }
    ch.chorus?.gain.setTargetAtTime(clamp(now(p.chorus, 0), 0, 1) * 0.9, time, 0.01)
    ch.reverb?.gain.setTargetAtTime(clamp(now(p.reverb, 0), 0, 1) ** 1.3 * 0.9, time, 0.005)
    if (ch.echo) {
      ch.echo.send.gain.setTargetAtTime(clamp(now(p.echo, 0), 0, 1) * 0.8, time, 0.003)
      ch.echo.loop.gain.setTargetAtTime(clamp(now(p.feedback, 0.5), 0, 0.95) ** 2 * 1, time, 0.01)
      const step = clamp(now(p.echotime, 0.1875) * barSec, 0.005, 7.9)
      for (const d of ch.echo.delays) if (Math.abs(d.delayTime.value - step) > 1e-4) d.delayTime.setValueAtTime(step, time)
    }

    // Per-note output: volume and pan can keep moving while the note sounds.
    const amp = this.ctx.createGain()
    const move = (param: AudioParam, v: Param | undefined, d: number, map: (x: number) => number = x => x) => {
      if (typeof v === 'function') {
        const pts = clamp(Math.ceil(dur * 90), 2, 1200), c = new Float32Array(pts)
        for (let i = 0; i < pts; i++) c[i] = map((v as Moving)(n.t + (n.d * i) / (pts - 1) * 0.9999))
        param.setValueCurveAtTime(c, time, dur)
      } else param.setValueAtTime(map(typeof v === 'number' ? v : d), time)
    }
    move(amp.gain, p.vol, 1, x => clamp(x, 0, 2) * n.vel)
    if (p.pan !== undefined) {
      const pan = this.ctx.createStereoPanner()
      move(pan.pan, p.pan, 0, x => clamp(x, -1, 1))
      amp.connect(pan).connect(ch.input)
    } else amp.connect(ch.input)
    let into: AudioNode = amp

    const filter = (type: BiquadFilterType, v: Param | undefined, d: number, q: number) => {
      const f = this.ctx.createBiquadFilter()
      f.type = type
      f.Q.value = q
      move(f.frequency, v, d, x => clamp(x, 20, 20000))
      return f
    }
    if (p.decay !== undefined) {
      const fade = this.ctx.createGain(), from = time + clamp(now(p.attack, 0), 0, 4), end = from + clamp(now(p.decay, 0.2), 0.01, 6)
      fade.gain.setValueAtTime(1, from)
      fade.gain.exponentialRampToValueAtTime(0.001, end)
      fade.gain.setValueAtTime(0, end)
      fade.connect(into); into = fade
    }
    const res = p.res === undefined ? null : clamp(now(p.res, 0.5), 0, 1)
    if (p.highpass !== undefined) {
      const f = filter('highpass', p.highpass, 400, (res ?? 0) * 12)
      f.connect(into); into = f
    }
    const preset = PRESETS[n.sound]
    const vowel = (p.vowel as string | undefined) ?? preset?.vowel
    if (vowel && FORMANTS[vowel]) {
      const mouth = this.ctx.createGain()
      for (const [f, g, q] of FORMANTS[vowel]) {
        const b = this.ctx.createBiquadFilter(), a = this.ctx.createGain()
        b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q
        a.gain.value = g * 3.4
        mouth.connect(b).connect(a).connect(into)
      }
      into = mouth
    }

    if (n.sound === 'kick') this.pump(time, barSec)
    if (n.sound === 'hat') this.choke(time)

    if (preset && n.midi !== null) {
      const cut: Param = p.lowpass ?? preset.cut * (0.75 + 0.25 * n.vel) * 2 ** ((n.midi - meta.centre) / 30)
      this.subtractive(preset, n, ch, time, dur, into, filter, cut, res, now)
      return
    }
    if (p.lowpass !== undefined) {
      const f = filter('lowpass', p.lowpass, 800, (res ?? 0.05) * 16)
      f.connect(into); into = f
    }
    if (n.midi !== null && FMS[n.sound]) return this.fm(FMS[n.sound], n, time, dur, into, now)
    if (n.midi !== null && n.sound === 'organ') return this.drawbars(n, time, dur, into, now)
    if (n.sound === 'riser') return this.riser(time, dur, into)
    this.buffer(n, meta, time, dur, into, barSec, now)
  }

  private track(s: AudioScheduledSourceNode, start: number, stop: number) {
    s.start(start)
    s.stop(stop)
    this.live.add(s)
    s.onended = () => { this.live.delete(s); s.disconnect() }
  }

  private envelope(g: AudioParam, time: number, dur: number, a: number, d: number, s: number, r: number, peak: number): number {
    const end = time + dur
    g.setValueAtTime(0, time)
    if (a >= dur) g.linearRampToValueAtTime((peak * dur) / a, end)
    else {
      g.linearRampToValueAtTime(peak, time + a)
      if (s < 1) g.setTargetAtTime(peak * s, time + a, d / 2.5)
    }
    // Plucked shapes ring past the end of a short step instead of being chopped.
    const off = s === 0 ? Math.max(end, time + a + d) : end
    g.setTargetAtTime(0, off, r / 4)
    return off + r * 1.8
  }

  private subtractive(q: Preset, n: Note, ch: Channel, time: number, dur: number, into: AudioNode, filter: (t: BiquadFilterType, v: Param | undefined, d: number, q: number) => BiquadFilterNode, cut: Param, res: number | null, now: (v: Param | undefined, d: number) => number) {
    const { ctx } = this
    const f = hz(n.midi!)
    const env = ctx.createGain()
    env.connect(into)
    const accent = n.vel > 1.2 ? 1 : 0
    const stop = this.envelope(env.gain, time, dur, now(n.p.attack, q.a), q.d, q.s, now(n.p.release, q.r), q.gain)
    const Q = res === null ? q.q : 0.5 + res * 19
    const filters = [filter('lowpass', cut, 0, q.steep ? Q * 0.75 : Q)]
    if (q.steep) filters.push(filter('lowpass', cut, 0, 0.5))
    let head: AudioNode = env
    for (const b of filters) {
      if (q.env) {
        const top = (q.env + accent * 0.7) * 1200 * (n.p.lowpass === undefined ? 1 : 0.5)
        b.detune.setValueAtTime(q.a > 0.05 ? 0 : top, time)
        if (q.a > 0.05) b.detune.linearRampToValueAtTime(top, time + now(n.p.attack, q.a))
        b.detune.setTargetAtTime(0, time + (q.a > 0.05 ? now(n.p.attack, q.a) : 0.004), q.fd * (accent ? 0.75 : 1))
      }
      b.connect(head)
      head = b
    }
    const voices = q.unison ?? 1
    const glide = now(n.p.glide, q.glide ?? 0)
    const from = glide && ch.lastHz ? ch.lastHz : f
    ch.lastHz = f
    let vib: GainNode | null = null
    if (q.vibrato && dur > 0.25) {
      const lfo = ctx.createOscillator()
      vib = ctx.createGain()
      lfo.frequency.value = 5.3
      vib.gain.setValueAtTime(0, time + 0.18)
      vib.gain.linearRampToValueAtTime(q.vibrato, time + 0.55)
      lfo.connect(vib)
      this.track(lfo, time, stop)
    }
    // Voices share two sides instead of a panner each: far cheaper, still wide.
    const sides = q.width && voices > 1 ? [-1, 1].map(x => {
      const p = ctx.createStereoPanner()
      p.pan.value = x * q.width! * 0.75
      p.connect(head)
      return p
    }) : [head]
    for (const [type, semis, gain] of q.osc) {
      const k = 2 ** (semis / 12), pure = type === 'sine'
      const buses = (pure ? [head] : sides).map(side => {
        const g = ctx.createGain()
        g.gain.value = pure ? gain : gain / Math.sqrt(voices)
        g.connect(side)
        return g
      })
      // One low sine is plenty: detuned subs only cancel each other.
      for (let v = 0; v < (pure ? 1 : voices); v++) {
        const o = ctx.createOscillator()
        if (type === 'pulse') o.setPeriodicWave(this.pulse); else o.type = type
        if (from !== f) {
          o.frequency.setValueAtTime(from * k, time)
          o.frequency.exponentialRampToValueAtTime(f * k, time + Math.min(glide, dur))
        } else o.frequency.setValueAtTime(f * k, time)
        o.detune.value = pure || voices === 1 ? 0 : ((v / (voices - 1)) * 2 - 1) * (q.detune ?? 0)
        vib?.connect(o.detune)
        o.connect(buses[v % buses.length])
        // Unison voices start at different moments so they don't click in phase.
        this.track(o, time + (voices > 2 ? ((v * 7919) % 13) / 13 / f : 0), stop)
      }
    }
  }

  private fm(q: FM, n: Note, time: number, dur: number, into: AudioNode, now: (v: Param | undefined, d: number) => number) {
    const { ctx } = this, f = hz(n.midi!), end = time + dur, r = now(n.p.release, q.r)
    const env = ctx.createGain(), a = now(n.p.attack, 0.002)
    const ring = q.amp * 2 ** ((69 - n.midi!) / 36)
    env.gain.setValueAtTime(0, time)
    env.gain.linearRampToValueAtTime(q.gain, time + Math.min(a, dur))
    env.gain.setTargetAtTime(0, time + Math.min(a, dur), ring / 2)
    const off = n.sound === 'keys' ? end : Math.max(end, time + 0.3)
    env.gain.setTargetAtTime(0, off, r / 4)
    env.connect(into)
    const stop = off + r * 1.8
    const car = ctx.createOscillator(), m = ctx.createOscillator(), depth = ctx.createGain()
    car.frequency.value = f
    m.frequency.value = f * q.ratio
    m.detune.value = 3
    const bright = q.index * f * q.ratio * (0.35 + 0.65 * n.vel) * 2 ** ((62 - n.midi!) / 30)
    depth.gain.setValueAtTime(bright, time)
    depth.gain.setTargetAtTime(bright * 0.12, time, q.mod / 2)
    m.connect(depth).connect(car.frequency)
    car.connect(env)
    this.track(car, time, stop)
    this.track(m, time, stop)
    if (q.tine) {
      const [ratio, gain, fall] = q.tine, t = ctx.createOscillator(), g = ctx.createGain()
      t.frequency.value = Math.min(f * ratio, 12000)
      g.gain.setValueAtTime(gain * n.vel, time)
      g.gain.setTargetAtTime(0, time, fall)
      t.connect(g).connect(env)
      this.track(t, time, Math.min(stop, time + fall * 8))
    }
  }

  private drawbars(n: Note, time: number, dur: number, into: AudioNode, now: (v: Param | undefined, d: number) => number) {
    const { ctx } = this, o = ctx.createOscillator(), env = ctx.createGain(), lfo = ctx.createOscillator(), trem = ctx.createGain(), depth = ctx.createGain(), wob = ctx.createGain()
    const stop = this.envelope(env.gain, time, dur, now(n.p.attack, 0.004), 0.1, 0.92, now(n.p.release, 0.07), 0.22)
    o.setPeriodicWave(this.organ)
    o.frequency.value = hz(n.midi!) / 2
    lfo.frequency.value = 6.4
    depth.gain.value = 0.13; wob.gain.value = 7
    lfo.connect(depth).connect(trem.gain)
    lfo.connect(wob).connect(o.detune)
    o.connect(env).connect(trem).connect(into)
    this.track(o, time, stop)
    this.track(lfo, time, stop)
  }

  private riser(time: number, dur: number, into: AudioNode) {
    const { ctx } = this, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain()
    s.buffer = this.drum('noise', 'club')
    s.loop = true
    f.type = 'bandpass'; f.Q.value = 2.2
    f.frequency.setValueAtTime(260, time)
    f.frequency.exponentialRampToValueAtTime(8500, time + dur)
    g.gain.setValueAtTime(0.001, time)
    g.gain.exponentialRampToValueAtTime(3, time + dur)
    g.gain.setTargetAtTime(0, time + dur, 0.012)
    s.connect(f).connect(g).connect(into)
    this.track(s, time, time + dur + 0.1)
  }

  private buffer(n: Note, meta: Sound, time: number, dur: number, into: AudioNode, barSec: number, now: (v: Param | undefined, d: number) => number) {
    const { ctx } = this
    const s = ctx.createBufferSource(), g = ctx.createGain()
    const own = this.samples.get(n.sound)
    const kit = String(n.p.kit ?? 'club')
    let offset = 0, len: number, rate = 1, fade = now(n.p.release, 0.03)
    let buf: AudioBuffer
    // One piece of a recording. It ends where the next piece begins.
    const piece = () => { offset = n.cut![0] * buf.duration; len = Math.min(len, ((n.cut![1] - n.cut![0]) * buf.duration) / rate); fade = Math.min(fade, 0.012) }
    if (own || meta.kind === 'slice') {
      buf = own?.buffer ?? this.cached(`break/${kit}`, () => [drawBreak(ctx.sampleRate, kit)])
      if (meta.kind === 'slice') {
        // The built-in break plays at whatever speed fits the bar, like an old sampler.
        if (!own) rate = buf.duration / barSec
        else if (own.bars) rate = buf.duration / (own.bars * barSec)
        rate *= 2 ** ((now(n.p.up, 0) + 12 * now(n.p.oct, 0)) / 12)
        offset = n.slice > 0 ? (((n.slice - 1) % 8) / 8) * buf.duration : 0
        const whole = n.slice > 0 ? buf.duration / 8 : buf.duration
        len = Math.min(dur, n.cut ? ((n.cut[1] - n.cut[0]) * whole) / rate : (buf.duration - offset) / rate)
        if (n.cut) offset += n.cut[0] * whole
        fade = Math.min(fade, 0.012)
      } else {
        rate = 2 ** (((n.midi ?? own!.root) - own!.root) / 12) * (own!.bars ? buf.duration / (own!.bars * barSec) : 1)
        len = Math.min(n.p.length === undefined ? 1e9 : dur, buf.duration / rate)
        if (n.cut) piece()
      }
    } else if (n.sound === 'piano') {
      buf = this.cached(`piano/${n.midi}`, () => [drawPiano(ctx.sampleRate, n.midi!)])
      len = dur; fade = now(n.p.release, 0.22)
    } else if (n.sound === 'guitar') {
      buf = this.cached(`guitar/${n.midi}`, () => [drawString(ctx.sampleRate, n.midi!)])
      len = Math.max(dur, 0.25); fade = now(n.p.release, 0.3)
    } else {
      // A sound of your own that hasn't loaded (or was deleted) is just quiet.
      if (!SOUNDS[n.sound]) return
      buf = this.drum(n.sound, kit)
      rate = n.midi === null ? 1 : 2 ** ((n.midi - 60) / 12)
      const sustained = n.sound === 'noise' || n.sound === 'vinyl'
      // Drums ring out unless you ask for them to be shorter.
      len = sustained || n.p.length !== undefined ? dur : buf.duration / rate
      if (n.cut && !sustained) piece()
      if (n.sound === 'openhat') this.openHats = [...this.openHats.filter(h => h.t > time - 4), { t: time, g }]
    }
    s.buffer = buf
    s.playbackRate.value = rate
    const a = now(n.p.attack, 0)
    const level = n.sound === 'piano' ? 0.75 : 1
    g.gain.setValueAtTime(a ? 0 : level, time)
    if (a) g.gain.linearRampToValueAtTime(level, time + Math.min(a, len))
    const end = time + len
    g.gain.setTargetAtTime(0, end, fade / 4)
    s.connect(g).connect(into)
    s.start(time, offset)
    s.stop(end + fade * 1.6)
    this.live.add(s)
    s.onended = () => { this.live.delete(s); s.disconnect() }
  }

  private cached(key: string, draw: () => Float32Array<ArrayBuffer>[]): AudioBuffer {
    let b = this.buffers.get(key)
    if (!b) {
      const chans = draw()
      b = this.ctx.createBuffer(chans.length, chans[0].length, this.ctx.sampleRate)
      chans.forEach((c, i) => b!.copyToChannel(c, i))
      this.buffers.set(key, b)
    }
    return b
  }
  drum(name: string, kit: string) { return this.cached(`${name}/${kit}`, () => [drawDrum(name, kit, this.ctx.sampleRate)!]) }

  /** Draw a note's buffer before it is due, so nothing glitches the first time. */
  warm(n: Note) {
    if (n.midi !== null) n = { ...n, midi: clamp(n.midi, 0, 127) }
    const kit = String(n.p.kit ?? 'club')
    if (n.sound === 'piano' && n.midi !== null) this.cached(`piano/${n.midi}`, () => [drawPiano(this.ctx.sampleRate, n.midi!)])
    else if (n.sound === 'guitar' && n.midi !== null) this.cached(`guitar/${n.midi}`, () => [drawString(this.ctx.sampleRate, n.midi!)])
    else if (n.sound === 'break') this.cached(`break/${kit}`, () => [drawBreak(this.ctx.sampleRate, kit)])
    else if (this.sounds[n.sound]?.kind === 'drum' && n.sound !== 'riser' && !this.samples.has(n.sound) && SOUNDS[n.sound]) this.drum(n.sound, kit)
  }

  private pump(time: number, barSec: number) {
    for (const ch of this.channels.values()) {
      if (!ch.depth) continue
      ch.duck.gain.setTargetAtTime(1 - ch.depth, time, 0.006)
      ch.duck.gain.setTargetAtTime(1, time + 0.045, clamp(barSec * 0.05, 0.05, 0.16))
    }
  }

  private choke(time: number) {
    for (const h of this.openHats) if (time > h.t + 0.01) h.g.gain.setTargetAtTime(0, time, 0.008)
    this.openHats = this.openHats.filter(h => h.t >= time)
  }

  /** Whole-mix settings at one moment. t is in bars, time in seconds. */
  setMix(m: Record<string, number | Moving>, t: number, time: number) {
    const get = (k: string, d: number) => { const v = m[k]; return v === undefined ? d : typeof v === 'function' ? v(t) : v }
    this.low.frequency.setTargetAtTime(clamp(get('lowpass', 20000), 40, 20000), time, 0.012)
    this.high.frequency.setTargetAtTime(clamp(get('highpass', 10), 10, 15000), time, 0.012)
    this.level.gain.setTargetAtTime(clamp(get('vol', 1), 0, 2), time, 0.012)
  }

  /** The analyser for one track, made on first use. */
  probe(id: string): AnalyserNode | null {
    const ch = this.channels.get(id)
    if (!ch) return null
    if (!ch.probe) {
      ch.probe = this.ctx.createAnalyser()
      ch.probe.fftSize = 2048
      ch.probe.smoothingTimeConstant = 0.7
      ch.out.connect(ch.probe)
      ch.nodes.push(ch.probe)
    }
    return ch.probe
  }

  /** Silence everything that is sounding or scheduled. */
  hush() {
    const t = this.ctx.currentTime
    for (const s of this.live) { try { s.stop(t + 0.05) } catch { /* already stopped */ } }
    this.live.clear()
    for (const ch of this.channels.values()) {
      ch.out.gain.setTargetAtTime(0, t, 0.012)
      this.retire(ch)
    }
    this.channels.clear()
    this.openHats = []
  }
}

function curve(f: (x: number) => number): Float32Array<ArrayBuffer> {
  const n = 4097, c = new Float32Array(n)
  for (let i = 0; i < n; i++) c[i] = f((i / (n - 1)) * 2 - 1)
  return c
}
