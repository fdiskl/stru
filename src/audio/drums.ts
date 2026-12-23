import { Biquad, decay, finish, make, noise } from './dsp.ts'

// Four drum machines from one set of recipes.
type Kit = {
  kick: { f: number; sweep: number; fast: number; body: number; click: number; drive: number }
  snare: { f: number; body: number; wires: number; tone: number; bright: number }
  hat: { decay: number; open: number; hp: number; metal: number }
  clap: { f: number; tail: number }
  tom: number
  dusty: number
}
const KITS: Record<string, Kit> = {
  club: {
    kick: { f: 49, sweep: 240, fast: 0.021, body: 0.17, click: 0.5, drive: 2 },
    snare: { f: 190, body: 0.07, wires: 0.11, tone: 0.55, bright: 1700 },
    hat: { decay: 0.032, open: 0.2, hp: 7800, metal: 0.55 }, clap: { f: 1250, tail: 0.1 }, tom: 0.16, dusty: 0,
  },
  trap: {
    kick: { f: 43, sweep: 150, fast: 0.03, body: 0.5, click: 0.3, drive: 1.6 },
    snare: { f: 215, body: 0.05, wires: 0.15, tone: 0.35, bright: 2400 },
    hat: { decay: 0.021, open: 0.24, hp: 9000, metal: 0.8 }, clap: { f: 1500, tail: 0.14 }, tom: 0.3, dusty: 0,
  },
  dust: {
    kick: { f: 56, sweep: 110, fast: 0.018, body: 0.13, click: 0.22, drive: 2.8 },
    snare: { f: 172, body: 0.08, wires: 0.13, tone: 0.8, bright: 900 },
    hat: { decay: 0.04, open: 0.17, hp: 5200, metal: 0.25 }, clap: { f: 950, tail: 0.08 }, tom: 0.13, dusty: 1,
  },
  chip: {
    kick: { f: 48, sweep: 420, fast: 0.028, body: 0.1, click: 0, drive: 1 },
    snare: { f: 220, body: 0.04, wires: 0.09, tone: 0.3, bright: 600 },
    hat: { decay: 0.02, open: 0.1, hp: 6000, metal: 0 }, clap: { f: 1100, tail: 0.07 }, tom: 0.1, dusty: 0,
  },
}

/** Six clashing square waves: the classic recipe for cymbal metal. */
function metal(sr: number, t: number, ratio = 1): number {
  let s = 0
  for (const f of [205.3, 304.4, 369.6, 522.7, 540, 800]) s += (t * f * ratio * 2) % 1 < 0.5 ? 1 : -1
  void sr
  return s / 6
}

type Buf = Float32Array<ArrayBuffer>
export function drawDrum(name: string, kitName: string, sr: number): Buf | null {
  const kit = KITS[kitName] ?? KITS.club
  const chip = kitName === 'chip'
  const n = noise(name.length * 13 + name.charCodeAt(0) + kitName.length)
  // The console kit has one noise channel, clocked slowly.
  let held = 0
  const hiss = (i: number, rate = 3) => { if (!chip) return n(); if (i % rate === 0) held = n() > 0 ? 1 : -1; return held }
  let out: Buf

  switch (name) {
    case 'kick': {
      const k = kit.kick
      let ph = 0
      const lp = new Biquad(sr, 'lp', 3500)
      out = make(sr, k.body * 4 + 0.15, t => {
        ph += (k.f + k.sweep * decay(t, k.fast) + 700 * k.click * decay(t, 0.0028)) / sr
        const wave = chip ? 4 * Math.abs((ph % 1) - 0.5) - 1 : Math.sin(2 * Math.PI * ph)
        // Hold, then fall: a flat top gives the weight, the curve gives the tail.
        const env = t < 0.045 ? 1 : decay(t - 0.045, k.body)
        return Math.tanh(wave * env * k.drive) / Math.tanh(k.drive) + lp.run(n()) * decay(t, 0.0035) * k.click * 0.9
      })
      finish(out, 0.86, sr)
      break
    }
    case 'snare': {
      const s = kit.snare, hp = new Biquad(sr, 'hp', s.bright), pk = new Biquad(sr, 'bp', 4200, 0.6)
      out = make(sr, 0.5, (t, i) => {
        const drop = 1 + 0.5 * decay(t, 0.012)
        const body = Math.sin(2 * Math.PI * s.f * drop * t) * decay(t, s.body) + 0.6 * Math.sin(2 * Math.PI * s.f * 1.78 * drop * t) * decay(t, s.body * 0.6)
        const x = hiss(i)
        const wires = (hp.run(x) * 0.7 + pk.run(x) * 0.9) * (0.7 * decay(t, s.wires * 0.45) + 0.35 * decay(t, s.wires))
        return Math.tanh(1.7 * (body * s.tone + wires * 0.85))
      })
      finish(out, 0.72, sr)
      break
    }
    case 'clap': {
      const bp = new Biquad(sr, 'bp', kit.clap.f, 1.1), hp = new Biquad(sr, 'hp', 650)
      out = make(sr, 0.5, (t, i) => {
        let env = 0
        for (const [at, a] of [[0, 0.75], [0.0105, 0.85], [0.0215, 0.7]]) env += t >= at ? a * decay(t - at, 0.0038) : 0
        env += t >= 0.031 ? 0.95 * decay(t - 0.031, kit.clap.tail * 0.55) : 0
        const x = hiss(i)
        return Math.tanh(hp.run(bp.run(x) * 2.4 + x * 0.16) * env * 1.8)
      })
      finish(out, 0.66, sr)
      break
    }
    case 'hat': case 'openhat': case 'ride': case 'crash': {
      const h = kit.hat
      const tail = name === 'hat' ? h.decay : name === 'openhat' ? h.open : name === 'ride' ? 0.5 : 0.85
      const hp = new Biquad(sr, 'hp', name === 'crash' ? 3200 : name === 'ride' ? 4800 : h.hp), hp2 = new Biquad(sr, 'hp', name === 'crash' ? 2600 : h.hp * 0.7)
      const ping = new Biquad(sr, 'bp', 5600, 5)
      out = make(sr, tail * 5 + 0.05, (t, i) => {
        const m = metal(sr, t, name === 'crash' ? 1.37 : name === 'ride' ? 1.22 : 1.5)
        const x = m * h.metal * 1.5 + hiss(i, 2) * (1 - h.metal * 0.55)
        const env = decay(t, tail) * (name === 'crash' ? Math.min(1, t / 0.003) : 1) + (name === 'openhat' ? 0 : 0.5 * decay(t, tail * 0.2))
        const y = hp2.run(hp.run(x)) * env
        return name === 'ride' ? y * 0.6 + ping.run(m) * decay(t, 0.09) * 0.9 : y
      })
      finish(out, name === 'crash' ? 0.5 : name === 'ride' ? 0.38 : name === 'hat' ? 0.55 : 0.46, sr)
      break
    }
    case 'rim': {
      const bp = new Biquad(sr, 'bp', 1900, 2)
      out = make(sr, 0.12, (t, i) => Math.tanh(2 * (Math.sin(2 * Math.PI * 1720 * t) * decay(t, 0.006) + 0.7 * Math.sin(2 * Math.PI * 455 * t) * decay(t, 0.012) + bp.run(hiss(i)) * decay(t, 0.007))))
      finish(out, 0.5, sr)
      break
    }
    case 'shaker': {
      const bp = new Biquad(sr, 'bp', 7200, 0.9)
      out = make(sr, 0.16, (t, i) => bp.run(hiss(i, 2)) * Math.min(1, t / 0.018) * decay(Math.max(0, t - 0.018), 0.026))
      finish(out, 0.42, sr)
      break
    }
    case 'tom': case 'conga': {
      const conga = name === 'conga', f = conga ? 232 : 108, tail = conga ? 0.085 : kit.tom
      let ph = 0
      const lp = new Biquad(sr, 'lp', conga ? 2800 : 1400)
      out = make(sr, tail * 6 + 0.1, (t, i) => {
        ph += (f * (1 + (conga ? 0.18 : 0.75) * decay(t, conga ? 0.015 : 0.04))) / sr
        return Math.tanh(1.3 * (Math.sin(2 * Math.PI * ph) * decay(t, tail) + 0.28 * Math.sin(2 * Math.PI * ph * 1.51) * decay(t, tail * 0.4) + lp.run(hiss(i)) * decay(t, 0.006)))
      })
      finish(out, 0.68, sr)
      break
    }
    case 'cowbell': {
      const bp = new Biquad(sr, 'bp', 1000, 0.9), sq = (x: number) => (x % 1 < 0.5 ? 1 : -1)
      out = make(sr, 0.45, t => bp.run(sq(t * 562) + sq(t * 845)) * (0.6 * decay(t, 0.015) + 0.4 * decay(t, 0.1)))
      finish(out, 0.42, sr)
      break
    }
    case 'block': {
      out = make(sr, 0.15, t => Math.sin(2 * Math.PI * 830 * t * (1 + 0.08 * decay(t, 0.004))) * decay(t, 0.022) + 0.4 * Math.sin(2 * Math.PI * 2290 * t) * decay(t, 0.008))
      finish(out, 0.5, sr)
      break
    }
    case 'boom': {
      let ph = 0
      const lp = new Biquad(sr, 'lp', 260)
      out = make(sr, 3.2, t => {
        ph += (33 + 62 * decay(t, 0.2)) / sr
        return Math.tanh(1.8 * (Math.sin(2 * Math.PI * ph) * decay(t, 0.75) + lp.run(n()) * decay(t, 0.4) * 1.2))
      })
      finish(out, 0.7, sr)
      break
    }
    case 'noise': out = finish(make(sr, 4, () => n()), 0.3, sr); break
    case 'vinyl': {
      const lp = new Biquad(sr, 'lp', 1400), pop = new Biquad(sr, 'bp', 2600, 1.2)
      out = make(sr, 5, () => {
        const r = Math.abs(n())
        return lp.run(n()) * 0.16 + pop.run(r > 0.9997 ? n() * 14 : r > 0.9985 ? n() * 2.6 : 0)
      })
      finish(out, 0.6, sr)
      break
    }
    default: return null
  }
  if (kit.dusty && !['noise', 'vinyl', 'boom'].includes(name)) dust(out, sr)
  return out
}

/** As if sampled off a worn record at a low rate. */
function dust(x: Buf, sr: number) {
  const step = Math.round(sr / 19000), lp = new Biquad(sr, 'lp', 7600), peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  let hold = 0
  for (let i = 0; i < x.length; i++) {
    if (i % step === 0) hold = Math.round(Math.tanh(x[i] * 1.5) * 150) / 150
    x[i] = lp.run(hold)
  }
  finish(x, peak, sr)
}

/** One bar of a played-in break: ghost notes, a late snare and some room. */
export function drawBreak(sr: number, kit: string): Buf {
  const step = 0.105, len = Math.ceil(sr * step * 16), out = new Float32Array(len)
  const parts: Record<string, string> = {
    kick: 'x.x.......xx....', snare: '....x..o.o..x..o', ride: 'x.x.x.x.x.x.x.x.', openhat: '..............x.',
  }
  const wobble = noise(5)
  for (const [name, steps] of Object.entries(parts)) {
    const hit = drawDrum(name, kit === 'club' ? 'dust' : kit, sr)!
    ;[...steps].forEach((c, i) => {
      if (c === '.') return
      const at = Math.max(0, Math.round((i * step + wobble() * 0.004 + (i % 2 ? 0.009 : 0)) * sr))
      const g = (c === 'o' ? 0.28 : 0.85) * (1 + wobble() * 0.12) * (name === 'ride' ? 0.8 : 1)
      for (let j = 0; j < hit.length && at + j < len; j++) out[at + j] += hit[j] * g
    })
  }
  // Short early reflections glue the kit into one room.
  const dry = out.slice()
  for (const [ms, g] of [[11, 0.2], [17, 0.16], [27, 0.12], [41, 0.08]]) {
    const d = Math.round((ms / 1000) * sr)
    for (let i = d; i < len; i++) out[i] += dry[i - d] * g
  }
  for (let i = 0; i < len; i++) out[i] = Math.tanh(out[i] * 1.7)
  return finish(out, 0.72, sr)
}

/** A struck string made of slightly stretched partials, each fading at its own rate. */
export function drawPiano(sr: number, midi: number): Buf {
  const f = 440 * 2 ** ((midi - 69) / 12), secs = Math.min(5, 1.4 + 160 / f + 1.6), out = new Float32Array(Math.ceil(sr * secs))
  const stretch = 0.00016 * 2 ** ((midi - 60) / 14), r = noise(midi)
  for (let k = 1; k <= 26; k++) {
    const fk = f * k * Math.sqrt(1 + stretch * k * k)
    if (fk > sr * 0.42 || fk > 11000) break
    // The hammer sits an eighth of the way along, which hushes every 8th partial.
    const amp = (Math.abs(Math.sin((Math.PI * k) / 8.2)) + 0.06) / k ** 1.15 * Math.exp(-fk / 5200)
    const tau = (secs * 0.42) / (1 + k * 0.32)
    for (const [det, g] of [[0.9997, 0.5], [1.0004, 0.5]]) {
      // Recursive sine: cheap enough to draw a whole keyboard on demand.
      const w = (2 * Math.PI * fk * det) / sr, c = 2 * Math.cos(w), fall = Math.exp(-1 / (tau * sr))
      const ph = r() * 0.6
      let y1 = Math.sin(ph - w), y2 = Math.sin(ph - 2 * w), env = amp * g
      for (let i = 0; i < out.length; i++) {
        const y = c * y1 - y2
        y2 = y1; y1 = y
        out[i] += y * env
        env *= fall
      }
    }
  }
  const knock = new Biquad(sr, 'bp', 320, 0.8)
  for (let i = 0; i < out.length; i++) out[i] = out[i] * Math.min(1, i / (sr * 0.0012)) + knock.run(r()) * decay(i / sr, 0.012) * 0.22
  return finish(out, 0.55, sr)
}

/** Karplus–Strong: a burst of noise chasing its own tail round a loop. */
export function drawString(sr: number, midi: number): Buf {
  const f = 440 * 2 ** ((midi - 69) / 12), period = sr / f, size = Math.max(2, Math.floor(period - 0.5)), frac = period - 0.5 - size
  const r = noise(midi + 3), line = new Float32Array(size + 1), lp = new Biquad(sr, 'lp', 3800)
  for (let i = 0; i < size; i++) line[i] = lp.run(r())
  // Plucking near the bridge combs the spectrum.
  const pick = Math.floor(size * 0.17), shaped = line.slice()
  for (let i = 0; i < size; i++) shaped[i] = line[i] - 0.8 * line[(i - pick + size) % size]
  const loop = 0.5 ** (1 / (f * Math.min(1.1, 180 / f + 0.28)))
  const buf = new Float32Array(Math.ceil(sr * 3)), body = new Biquad(sr, 'bp', 210, 1.2)
  let apx = 0, apy = 0, last = 0
  const c = (1 - frac) / (1 + frac)
  for (let i = 0; i < buf.length; i++) {
    const x = i < size ? shaped[i] : buf[i - size]
    const avg = (x + last) * 0.5
    last = x
    const y = c * avg + apx - c * apy
    apx = avg; apy = y
    buf[i] = y * loop + (i < size ? shaped[i] * (1 - loop) : 0)
  }
  const out = make(sr, 3, (_, i) => buf[i] + body.run(buf[i]) * 0.7)
  return finish(out, 0.5, sr)
}

/** Stereo hall: a dense noise tail that darkens as it fades. */
export function drawHall(sr: number, secs = 2.8): [Buf, Buf] {
  return [1, 2].map(ch => {
    const r = noise(ch * 77), lp = new Biquad(sr, 'lp', 9000), hp = new Biquad(sr, 'hp', 180)
    const x = make(sr, secs, (t, i) => {
      if (i % 64 === 0) lp.set(700 + 8500 * decay(t, 0.45))
      return hp.run(lp.run(r())) * Math.min(1, Math.max(0, t - 0.012) / 0.02) * decay(t, secs / 6.5)
    })
    let e = 0
    for (const v of x) e += v * v
    const g = 1 / Math.sqrt(e)
    for (let i = 0; i < x.length; i++) x[i] *= g
    return x
  }) as [Buf, Buf]
}
