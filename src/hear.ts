// What a Strudel program plays. The importer translates the text; this works out
// the actual notes, so the translation can be checked and, where there is no
// tidy way to say something, written out note by note.
//
// A pattern is a function from a stretch of time to the events in it. An event
// keeps its whole length and the part of it that was asked for, so slicing a
// pattern never invents a new start.
import { mod, noteName, parseChord, SCALES } from './lang/theory.ts'
import { constant, operate, type JS, type Mini } from './strudel.ts'

export type V = {
  /** A plain value, before note(), n() or s() says what it means. */
  x?: number | string
  /** Which eighth of a drum break, from 1. */
  slice?: number
  /** The part of the recording that plays, from 0 to 1. */
  cut?: [number, number]
  /** Pieces put back together: how to take them apart again. */
  chop?: string
  /** The recording is sped up or slowed down to last this many bars. */
  bars?: number
  note?: number; n?: number; s?: string; chord?: string; up?: number
  /** The note was written as a bare number, which a later .scale(…) counts as a step. */
  bare?: string
  gain?: number; vel?: number; clip?: number; chance?: number
  /** It stays loud after the first moment, so .decay(…) doesn't silence it. */
  held?: boolean
  scale?: { root: number; steps: number[] }
  /** Comes from smooth noise, so a small amount added to a pitch is only a wobble. */
  soft?: true
  /** One of several in “a | b”, where only one plays. */
  pick?: true
  /** Which layers of the original it came through. */
  from?: string
  fx: Record<string, string>
}
type Hap = { b: number; e: number; pb: number; pe: number; v: V; loose?: true }
export type Heard = { t: number; d: number; v: V }

const E = 1e-7
const fl = (x: number) => Math.floor(x + E)
const plain = (x: number | string): V => ({ x, fx: {} })
const BUDGET = 1.5e6
let work = 0
export class TooBig extends Error {}

export class Pat {
  q: (b: number, e: number) => Hap[]
  constructor(q: (b: number, e: number) => Hap[]) {
    this.q = (b, e) => {
      if (e - b > 20000) throw new TooBig()
      const out = b < e - E || b === e ? q(b, e) : []
      if ((work += 1 + out.length) > BUDGET) throw new TooBig()
      return out
    }
  }
  map(f: (v: V, h: Hap) => V) { return new Pat((b, e) => this.q(b, e).map(h => ({ ...h, v: f(h.v, h) }))) }
  filter(f: (h: Hap) => boolean) { return new Pat((b, e) => this.q(b, e).filter(f)) }
}

// ───────── building blocks ─────────

const silence = new Pat(() => [])
const cycles = (f: (c: number, b: number, e: number) => Hap[]) => new Pat((b, e) => {
  const out: Hap[] = []
  for (let c = fl(b); c < e - E || (b === e && c === fl(b)); c++) {
    const got = f(c, Math.max(b, c), Math.min(e, c + 1))
    if ((work += 1 + got.length) > BUDGET) throw new TooBig()
    for (const h of got) out.push(h)
  }
  return out
})
const pure = (v: V) => cycles((c, pb, pe) => [{ b: c, e: c + 1, pb, pe, v }])
const signal = (f: (t: number) => number, soft?: true) => new Pat((b, e) => [{ b, e, pb: b, pe: e, v: soft ? { ...plain(f(b)), soft } : plain(f(b)), loose: true }])
const retime = (p: Pat, to: (t: number) => number, back: (t: number) => number) =>
  new Pat((b, e) => p.q(to(b), to(e)).map(h => ({ ...h, b: back(h.b), e: back(h.e), pb: back(h.pb), pe: back(h.pe) })))
const fast = (p: Pat, n: number): Pat => (n === 1 ? p : n > 0 ? retime(p, t => t * n, t => t / n) : n < 0 ? rev(fast(p, -n)) : silence)
const late = (p: Pat, x: number) => (x === 0 ? p : retime(p, t => t - x, t => t + x))
const via = (v: V, from: string | undefined): V => (from ? { ...v, from: (v.from ?? '') + from } : v)
const stack = (ps: Pat[]) => (ps.length === 1 ? ps[0] : new Pat((b, e) => ps.flatMap((p, i) => p.q(b, e).map(h => ({ ...h, v: via(h.v, `${i}.`) })))))
/** A different pattern each cycle, all sharing one clock. */
const byCycle = (f: (c: number) => Pat) => cycles((c, b, e) => f(c).q(b, e))
const slowcat = (ps: Pat[]) => (ps.length === 1 ? ps[0] : ps.length ? byCycle(c => late(ps[mod(c, ps.length)], c - Math.floor(c / ps.length))) : silence)
function timecat(parts: [number, Pat][]): Pat {
  const total = parts.reduce((n, p) => n + p[0], 0)
  let at = 0
  const spans = parts.map(([w, p]) => { const a = at / total; at += w; return { a, w: w / total, p } })
  return cycles((c, qb, qe) => spans.flatMap(({ a, w, p }) => {
    const b = Math.max(qb, c + a), e = Math.min(qe, c + a + w)
    if (e - b < E) return []
    const to = (t: number) => c + (t - c - a) / w, back = (t: number) => c + a + (t - c) * w
    return p.q(to(b), to(e)).map(h => ({ ...h, b: back(h.b), e: back(h.e), pb: back(h.pb), pe: back(h.pe) }))
  }))
}
const fastcat = (ps: Pat[]) => (ps.length === 1 ? ps[0] : timecat(ps.map(p => [1, p])))
const overlap = (a: Hap, b: Hap): { pb: number; pe: number } | null => {
  const pb = Math.max(a.pb, b.pb), pe = Math.min(a.pe, b.pe)
  return pe - pb > E ? { pb, pe } : null
}
/** Combine two patterns, keeping the timing of the first. */
const both = (a: Pat, b: Pat, f: (x: V, y: V) => V | null) => new Pat((qb, qe) => a.q(qb, qe).flatMap(h =>
  b.q(h.b, h.e).flatMap(r => { const at = r.loose ? { pb: h.pb, pe: h.pe } : overlap(h, r), v = at && f(h.v, r.v); return v ? [{ ...h, ...at, v: h.v.from || r.v.from ? via({ ...v, from: h.v.from }, r.v.from) : v }] : [] })))
/** Let one pattern choose, from moment to moment, which other pattern is heard. */
const join = (by: Pat, f: (v: V) => Pat) => new Pat((qb, qe) => by.q(qb, qe).flatMap(o => { const got = f(o.v).q(o.pb, o.pe); return o.v.from ? got.map(h => ({ ...h, v: via(h.v, o.v.from) })) : got }))

const yes = (v: V) => !(v.x === 0 || v.x === 'false' || v.x === 'f' || v.x === '~' || v.x === '-')
const struct = (p: Pat, m: Pat) => new Pat((qb, qe) => m.q(qb, qe).filter(h => yes(h.v)).flatMap(h =>
  p.q(h.b, h.e).flatMap(r => { const at = r.loose ? { pb: h.pb, pe: h.pe } : overlap(h, r); return at ? [{ b: h.b, e: h.e, ...at, v: r.v }] : [] })))
const rev = (p: Pat): Pat => cycles((c, b, e) => { const f = (t: number) => 2 * c + 1 - t; return p.q(f(e), f(b)).map(h => ({ ...h, b: f(h.e), e: f(h.b), pb: f(h.pe), pe: f(h.pb) })) })
const split = (p: Pat, n: number, f: (v: V, i: number) => V = v => v) => new Pat((qb, qe) => p.q(qb, qe).flatMap(h => {
  const w = (h.e - h.b) / n
  return Array.from({ length: n }, (_, i) => ({ ...h, v: f(h.v, i), b: h.b + i * w, e: h.b + (i + 1) * w })).flatMap(x => { const pb = Math.max(x.b, h.pb), pe = Math.min(x.e, h.pe); return pe - pb > E ? [{ ...x, pb, pe }] : [] })
}))
const piece = (v: V, i: number, n: number): V => { const [a, b] = v.cut ?? [0, 1]; return { ...v, cut: [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n] } }
const hits = (h: number, n: number, r: number) => { const b = bjorklund(h, n); return b.map((_, i) => b[mod(i - r, n)]) }
const X = pure(plain('x'))
const euclid = (h: number, n: number, r: number): Pat => (n < 0 ? legato(h, -n, r) : n < 1 || n > 256 ? silence : fastcat(hits(Math.abs(h), n, r).map(on => (on === h > 0 ? X : silence))))
function legato(h: number, n: number, r: number): Pat {
  const on = hits(h, n, r), at = on.flatMap((x, i) => (x ? [i] : []))
  return at.length ? late(timecat(at.map((a, i) => [(at[i + 1] ?? at[0] + n) - a, X])), at[0] / n) : silence
}
export function bjorklund(k: number, n: number): boolean[] {
  if (k <= 0) return Array(n).fill(false)
  let a: boolean[][] = Array.from({ length: Math.min(k, n) }, () => [true]), b: boolean[][] = Array.from({ length: Math.max(0, n - k) }, () => [false])
  while (b.length > 1) {
    const m = Math.min(a.length, b.length), next = Array.from({ length: m }, (_, i) => [...a[i], ...b[i]])
    b = a.length > m ? a.slice(m) : b.slice(m)
    a = next
  }
  return [...a, ...b].flat()
}
const unlikely = (p: Pat, keep: number) => p.map(v => ({ ...v, chance: (v.chance ?? 1) * keep }))
const roll = (t: number) => { const x = Math.sin(t * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x) }

// ───────── values ─────────

export function midi(x: number | string | undefined): number | null {
  if (typeof x === 'number') return x
  const m = /^([a-gA-G])([#bsf]*)(-?\d)?$/.exec(x ?? '')
  if (!m) return null
  return 12 * (Number(m[3] ?? 3) + 1) + { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase() as 'c']! + [...m[2]].reduce((n, a) => n + (a === '#' || a === 's' ? 1 : -1), 0)
}
const isPlain = (v: V) => v.x !== undefined
const amount = (v: V) => (typeof v.x === 'number' ? v.x : midi(v.x) ?? 0)
export const allScales: Record<string, number[]> = {
  ...SCALES, aeolian: SCALES.minor, ionian: SCALES.major, 'minor pentatonic': SCALES.pentatonic, 'major pentatonic': [0, 2, 4, 7, 9], pentatonic: [0, 2, 4, 7, 9],
  'harmonic minor': SCALES.harmonic, 'melodic minor': SCALES.melodic, 'minor blues': SCALES.blues, blues: SCALES.blues, 'major blues': [0, 2, 3, 4, 7, 9], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  'bebop major': [0, 2, 4, 5, 7, 8, 9, 11], bebop: [0, 2, 4, 5, 7, 9, 10, 11], 'whole tone': [0, 2, 4, 6, 8, 10], hirajoshi: [0, 2, 3, 7, 8], iwato: [0, 1, 5, 6, 10], egyptian: [0, 2, 5, 7, 10], altered: [0, 1, 3, 4, 6, 8, 10],
  'phrygian dominant': SCALES.spanish, 'lydian dominant': [0, 2, 4, 6, 7, 9, 10], diminished: [0, 2, 3, 5, 6, 8, 9, 11], augmented: [0, 3, 4, 7, 8, 11], 'hungarian minor': [0, 2, 3, 6, 7, 8, 11], 'double harmonic major': [0, 1, 4, 5, 7, 8, 11], 'in-sen': [0, 1, 5, 7, 10], prometheus: [0, 2, 4, 6, 9, 10], ritusen: [0, 2, 5, 7, 9],
}
export function parseScale(s: string): V['scale'] | null {
  const m = /^([A-Ga-g])([#b]*)(-?\d)?[\s:]+(.+)$/.exec(s.trim())
  const steps = m && allScales[m[4].replace(/[:_]/g, ' ').toLowerCase()]
  return m && steps ? { root: midi(m[1] + m[2] + (m[3] ?? '3'))!, steps } : null
}
/** How far the #s and bs after a step move it. */
const sharps = (s: string) => [...s].reduce((n, c) => n + (c === '#' || c === 's' ? 1 : c === 'b' || c === 'f' ? -1 : 0), 0)
const inScale = (s: NonNullable<V['scale']>, i: number) => s.root + s.steps[mod(i, s.steps.length)] + 12 * Math.floor(i / s.steps.length)
/** Strudel writes C^7 and C-7; here it is Cmaj7 and Cm7. */
export function chordName(s: string): { name: string; exact: boolean } | null {
  const name = s.replace(/\^/g, 'maj').replace(/^([A-G][b#]?)-/, '$1m').replace(/h7?$/, 'm7b5').replace(/o7?$/, 'dim7').replace(/^([A-G][b#]?)\+$/, '$1aug').replace(/maj$/, 'maj7')
  for (let n = name; n; n = n.slice(0, -1)) if (parseChord(n)) return { name: n, exact: n === name }
  return null
}
function chordTone(chord: string, i: number): number | null {
  const c = parseChord(chordName(chord)?.name ?? '')
  if (!c) return null
  const root = 48 + mod(c.root - 0, 12), tones = [...new Set(c.tones.map(t => mod(t, 12)))].sort((a, b) => a - b)
  return root + tones[mod(i, tones.length)] + 12 * Math.floor(i / tones.length)
}

// ───────── running the JavaScript ─────────

type Fn = (...a: Val[]) => Val
type Val = Pat | number | string | Fn | Val[] | Table | null
type Table = { [name: string]: Val }

export type Helper = {
  warn: (s: string) => void
  mini: (s: string) => Mini
  vars: Map<string, JS>
  /** A recording that can be cut up and stretched. */
  loose: (sound: string) => boolean
  /** The tempo of the whole program, in cycles a second. */
  cps: () => number
  /** What an effect is called here, as text, or null if there's nothing like it. */
  effect: (name: string, args: JS[]) => string[] | null
}

const OPS: Record<string, (a: number, b: number) => number> = { add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b }
const SIGNALS: Record<string, (t: number) => number> = {
  sine: t => (Math.sin(2 * Math.PI * t) + 1) / 2, cosine: t => (Math.cos(2 * Math.PI * t) + 1) / 2, saw: t => t - Math.floor(t), isaw: t => 1 - (t - Math.floor(t)),
  tri: t => 1 - Math.abs(2 * (t - Math.floor(t)) - 1), square: t => (t - Math.floor(t) < 0.5 ? 0 : 1), rand: roll, perlin: () => 0.5,
}
const INTERVALS: Record<string, number> = { '1P': 0, '2m': 1, '2M': 2, '3m': 3, '3M': 4, '4P': 5, '5P': 7, '6m': 8, '6M': 9, '7m': 10, '7M': 11, '8P': 12 }
const interval = (s: string): number | undefined => (s.startsWith('-') && INTERVALS[s.slice(1)] !== undefined ? -INTERVALS[s.slice(1)] : INTERVALS[s])
/** The ways Strudel has of letting one pattern choose between others. */
const PICKS = /^(pick|pickmod|pickOut|pickmodOut|pickRestart|pickmodRestart|pickReset|pickmodReset|inhabit|pickSqueeze|inhabitmod|squeeze)$/
/** These change nothing we can hear, or nothing we can copy but don't need to. */
const NOTHING = /^(orbit|o|color|_?pianoroll|_?punchcard|spiral|analyze|fft|markcss|tag|log|p|theme|fontFamily|compressor|dict|anchor|mode|voicings?|offset|cut|out|i|release|colour|setVoicingRange|q\d*|d\d+)$/

export class Hearing {
  h: Helper
  /** Something in it was rolled, so it never repeats. */
  random = false
  constructor(h: Helper) { this.h = h }

  mini(m: Mini, arg = false): Pat {
    const go = (x: Mini) => this.mini(x, arg)
    switch (m.k) {
      case 'leaf': return pure(plain(/^-?(\d+\.?\d*|\.\d+)$/.test(m.s) ? Number(m.s) : m.s))
      case 'rest': return silence
      case 'long': return go(m.of)
      case 'seq': return m.items.length ? timecat(m.items.map(i => (i.k === 'long' ? [i.n, go(i.of)] : [1, go(i)]))) : silence
      // <a@3 b> holds a for three bars; it doesn't play it three times.
      case 'turn': if (m.held) { const total = m.held.reduce((n, i) => n + (i.k === 'long' ? i.n : 1), 0); return fast(go({ k: 'seq', items: m.held }), 1 / total) } return slowcat(m.items.map(go))
      case 'stack': return stack(m.items.map(go))
      case 'pick': return arg ? go(m.items[0]) : stack(m.items.map(i => unlikely(go(i), 1 / m.items.length).map(v => ({ ...v, pick: true }))))
      case 'maybe': return unlikely(go(m.of), m.p)
      case 'rep': return m.by ? join(this.mini(m.by, true), v => fast(go(m.of), m.over ? 1 / amount(v) : amount(v))) : fast(go(m.of), m.n)
      case 'euclid': {
        const one = (h: number, n: number, r: number) => struct(go(m.of), euclid(h, n, r))
        if (!m.by) return one(m.h, m.n, m.r)
        const [h, n, r] = m.by.map(x => this.mini(x, true))
        return join(h, a => join(n, b => (r ? join(r, c => one(amount(a), amount(b), amount(c))) : one(amount(a), amount(b), 0))))
      }
    }
  }
  pat(v: Val, arg = true): Pat {
    if (v instanceof Pat) return v
    if (typeof v === 'number') return pure(plain(v))
    if (typeof v === 'string') return pure(plain(v))
    if (Array.isArray(v)) return fastcat(v.map(x => this.pat(x, arg)))
    // mul(gain(.5)): gain(.5) is a function, and what it does to nothing is the value.
    if (typeof v === 'function') return this.pat(v(pure({ fx: {} })), arg)
    throw new Error('not a pattern')
  }

  run(e: JS, env: Map<string, Val> = new Map(), arg = false): Val {
    const go = (x: JS) => this.run(x, env, arg)
    if (++this.depth > 200) throw new TooBig()
    try { return this.eval(e, env, arg, go) } finally { this.depth-- }
  }
  private depth = 0
  private eval(e: JS, env: Map<string, Val>, arg: boolean, go: (x: JS) => Val): Val {
    switch (e.k) {
      case 'num': return e.x
      case 'str': return e.raw ? e.s : this.mini(this.h.mini(e.s), arg)
      case 'arr': return e.items.map(go)
      case 'fn': return (...a) => this.run(e.body, new Map([...env, ...e.params.map((p, i): [string, Val] => [p, a[i] ?? null])]), arg)
      case 'bin': {
        const a = go(e.a), b = go(e.b)
        const value = (x: Val) => (typeof x === 'number' || typeof x === 'string' ? x : null), x = value(a) ?? value(this.fixed(e.a, env)), y = value(b) ?? value(this.fixed(e.b, env))
        if (e.op === '||') return x || x === 0 ? (x ? a : b) : a
        if (e.op === '&&') return x ? b : a
        if (x !== null && y !== null) return operate(e.op, x, y)
        throw new Error('arithmetic on patterns')
      }
      case 'cond': {
        const c = this.fixed(e.c, env)
        if (c === null) this.h.warn('an if I couldn’t answer (took the first branch)')
        return go(c === null || c ? e.a : e.b)
      }
      case 'id': {
        if (env.has(e.name)) return env.get(e.name) ?? null
        if (e.name === 'true' || e.name === 'false') return +(e.name === 'true')
        const v = this.h.vars.get(e.name)
        if (v) return this.run(v, new Map(), arg)
        if (e.name === 'silence' || e.name === 'undefined') return silence
        if (SIGNALS[e.name]) { if (e.name === 'rand') this.random = true; if (/rand|perlin/.test(e.name)) this.h.warn('random values (one fixed roll of them)'); return signal(SIGNALS[e.name], e.name === 'perlin' || undefined) }
        if (e.name === 'r') return silence
        if (/^[a-g][bs]?\d$/.test(e.name)) return pure(plain(e.name))
        return (...a) => { const p = a.at(-1); if (!(p instanceof Pat)) throw new Error(e.name); return this.method(p, e.name, a.slice(0, -1), []) }
      }
      case 'none': return null
      case 'obj': return Object.fromEntries(e.items.map(([k, v]) => [k, go(v)]))
      case 'dot': if (e.name[0] === '#') { const list = go(e.on); return Array.isArray(list) ? list[Number(e.name.slice(1))] ?? null : null } if (e.on.k === 'id' && e.on.name === 'Math') { const f = (Math as unknown as Record<string, unknown>)[e.name]; return typeof f === 'function' ? (...a) => (f as (...n: unknown[]) => number)(...a) : (f as number) } return go({ k: 'call', f: e, args: [] })
      case 'call': break
    }
    const { f, args } = e
    if (f.k === 'dot') {
      if (f.on.k === 'id' && f.on.name === 'Math') return (go(f) as Fn)(...args.map(go))
      // a.add.out(b) takes its timing from b.
      if (f.on.k === 'dot' && /^(in|out|mix)$/.test(f.name) && OPS[f.on.name]) {
        const a = this.pat(go(f.on.on)), b = this.pat(this.run(args[0], env, true)), op = OPS[f.on.name]
        return f.name === 'out' ? both(b, a, (y, x) => combine(x, y, op)) : both(a, b, (x, y) => combine(x, y, op))
      }
      const on = go(f.on)
      if (PICKS.test(f.name) && on instanceof Pat) return this.choose(f.name, on, this.run(args[0], env))
      if (typeof on === 'function') return (...a) => { const p = (on as Fn)(...a); return this.method(this.pat(p), f.name, this.args(f.name, args, env), args) }
      return this.method(this.pat(on), f.name, this.args(f.name, args, env), args)
    }
    if (f.k === 'id' && !env.has(f.name) && !this.h.vars.has(f.name)) {
      const made = this.call(f.name, /^(s|sound|note|n|chord|freq|stack|cat|slowcat|seq|sequence|fastcat|layer|polyrhythm|pr|timeCat|timecat|stepcat|arrange|pick|run|irand|mini|m|reify|pure|polymeter|pm|chooseCycles|randcat|s_polymeter|polymeterSteps)$/.test(f.name) ? args.map(go) : [])
      if (made !== undefined) return made
      // fast(2) on its own is a function waiting for a pattern.
      return p => { if (!(p instanceof Pat)) throw new Error(f.name); return this.method(p, f.name, this.args(f.name, args, env), args) }
    }
    const g = go(f)
    if (typeof g !== 'function') throw new Error('not a function')
    return g(...args.map(go))
  }
  /** The plain value of an expression, if it has one: a number, a name. */
  private fixed(e: JS, env: Map<string, Val>): number | string | null {
    const known = new Map(this.h.vars)
    for (const [k, v] of env) if (typeof v === 'number' || typeof v === 'string') known.set(k, typeof v === 'number' ? { k: 'num', x: v } : { k: 'str', s: v })
    return constant(e, known)
  }
  private args(name: string, args: JS[], env: Map<string, Val>): Val[] {
    if (/^(set|stack|layer|pick\w*|inhabit|squeeze|superimpose|apply|off|jux|juxBy|echoWith|stutWith|every|firstOf|lastOf|when|sometimes\w*|some\w*|often|rarely|always|never|almost\w+|within|inside|outside|chunk\w*)$/.test(name)) return args.map(a => this.run(a, env, a.k === 'str' && name !== 'stack'))
    return args.map(a => { try { return this.run(a, env, true) } catch { return null } })
  }

  call(name: string, a: Val[]): Val | undefined {
    const ps = () => a.map(x => this.pat(x))
    switch (name) {
      case 's': case 'sound': case 'note': case 'n': case 'chord': case 'freq': return a.length ? as(a.length > 1 ? fastcat(ps()) : this.pat(a[0]), name) : undefined
      case 'stack': case 'polyrhythm': case 'pr': case 'polymeter': case 'pm': return stack(ps())
      case 's_polymeter': case 'polymeterSteps': this.h.warn('polymeter by steps (each part keeps its own speed)'); return stack(ps())
      case 'cat': case 'slowcat': return slowcat(ps())
      case 'seq': case 'sequence': case 'fastcat': return fastcat(ps())
      case 'chooseCycles': case 'randcat': this.h.warn('a random choice (they take turns)'); return slowcat(ps())
      case 'mini': case 'm': case 'reify': case 'pure': return this.pat(a[0])
      case 'timeCat': case 'timecat': case 'stepcat': if (!a.every(x => Array.isArray(x) && typeof x[0] === 'number')) return undefined; return timecat(a.map(x => { const [w, p] = x as Val[]; return [w as number, this.pat(p)] }))
      case 'arrange': {
        const parts = a.map(x => { const [n, p] = x as Val[]; return { n: Number(n), p: this.pat(p) } }), total = parts.reduce((n, x) => n + x.n, 0)
        return byCycle(c => { let at = mod(c, total), from = 0; for (const x of parts) { if (at < x.n) return late(x.p, c - at); at -= x.n; from += x.n } return silence })
      }
      case 'run': return join(this.pat(a[0]), v => fastcat(Array.from({ length: Math.min(64, amount(v)) }, (_, i) => pure(plain(i)))))
      case 'irand': this.random = true; this.h.warn('random values (one fixed roll of them)'); return signal(t => Math.floor(roll(t) * Number(a[0])))
      case 'pick': case 'pickmod': case 'pickOut': case 'pickRestart': case 'pickReset': case 'pickmodRestart': case 'pickmodOut': case 'inhabit': case 'squeeze': {
        // pick(list, by) and pick(by, list) both work.
        const table = (x: Val) => x !== null && typeof x === 'object' && !(x instanceof Pat)
        const [by, list] = table(a[0]) ? [a[1], a[0]] : [a[0], a[1]]
        return this.choose(name, this.pat(by), list)
      }
    }
    return undefined
  }

  /**
   * The pattern “by” says which of a list (or table) is heard. They differ in
   * whose rhythm is kept and whether the chosen one starts over.
   */
  private choose(name: string, by: Pat, list: Val): Pat {
    if (list === null || typeof list !== 'object' || list instanceof Pat) throw new Error(name)
    const many = Object.keys(list).length, made = new Map<string, Pat | null>()
    const find = (v: V): Pat | null => {
      let key = String(v.x)
      if (Array.isArray(list)) { const i = Math.round(amount(v)); key = String(/mod/.test(name) ? mod(i, many) : Math.min(many - 1, Math.max(0, i))) }
      if (!made.has(key)) { const x = (list as Table)[key]; made.set(key, x === undefined || x === null ? null : this.pat(x, false)) }
      return made.get(key)!
    }
    const squeeze = /squeeze|inhabit/i.test(name), own = /Out$/.test(name), again = /Restart$|Reset$/.test(name)
    return new Pat((qb, qe) => by.q(qb, qe).flatMap(o => {
      const got = find(o.v)
      if (!got) return []
      const moved = squeeze ? retime(got, t => (t - o.b) / (o.e - o.b) + fl(o.b), t => o.b + (t - fl(o.b)) * (o.e - o.b)) : /Restart$/.test(name) ? late(got, o.b) : /Reset$/.test(name) ? late(got, o.b - fl(o.b)) : got
      // pickOut keeps the chooser's rhythm; the others keep the chosen pattern's.
      const out = own ? moved.q(o.b, o.e).flatMap(h => { const at = overlap(o, h); return at ? [{ ...o, ...at, v: h.v }] : [] }) : moved.q(o.pb, o.pe)
      // A restarted pattern is a new one each time, so its notes start where it does.
      return (again && !o.loose ? out.filter(h => h.b >= o.b - E) : out).map(h => ({ ...h, v: o.v.from ? via(h.v, o.v.from) : h.v }))
    }))
  }

  /** p.name(args). Anything unknown is noted and skipped. */
  method(p: Pat, name: string, a: Val[], js: JS[]): Pat {
    const f = (i: number): ((p: Pat) => Pat) => { const g = a[i]; if (typeof g !== 'function') throw new Error(name); return x => this.pat(g(x)) }
    const by = (i: number, d?: number) => (a[i] === undefined || a[i] === null ? pure(plain(d ?? 1)) : this.pat(a[i]))
    /** A number, or a pattern of them. */
    const each = (i: number, g: (x: number) => Pat, d?: number) => { const x = a[i]; return typeof x === 'number' ? g(x) : x == null && d !== undefined ? g(d) : join(by(i, d), v => g(amount(v))) }
    const when = (test: (c: number) => boolean, g: Pat) => byCycle(c => (test(c) ? g : p))
    const copies = (n: number, dt: number, g: (x: Pat, i: number) => Pat) => stack(Array.from({ length: Math.min(32, n) }, (_, i) => g(late(p, i * dt), i)))
    const fade = (x: Pat, g: number) => x.map(v => ({ ...v, vel: (v.vel ?? 1) * g }))
    const maybe = (chance: number, g: (p: Pat) => Pat) => {
      if (chance >= 1) return g(p)
      if (chance <= 0) return p
      this.h.warn('.sometimes(…) and friends (both versions roll their own dice)')
      return stack([unlikely(p, 1 - chance), unlikely(g(p), chance)])
    }

    switch (name) {
      // "a1".s("saw") is still an a1, waiting to be called one.
      case 's': case 'sound': case 'note': case 'n': case 'chord': case 'freq': return a.length && a[0] !== null ? both(p, as(this.pat(a[0]), name), (x, y) => { const { x: _, fx, ...rest } = y; const { x: value, ...old } = x; return { ...old, ...(/^(s|sound)$/.test(name) && value !== undefined ? { x: value } : {}), ...rest, fx: { ...x.fx, ...fx } } }) : as(p, name)
      // One part's own tempo, against the tempo of the whole.
      case 'cpm': return each(0, x => { const by = x / 60 / this.h.cps(); return stretch(fast(p, by), by) })
      // Everyone's tempo, not this part's: the translator writes it at the top.
      case 'cps': return p
      case 'ribbon': case 'rib': return each(0, from => each(1, span => span <= 0 ? p : new Pat((qb, qe) => {
        const out: Hap[] = []
        for (let s = fl(qb / span) * span; s < qe - E; s += span) {
          const by = s - from
          out.push(...p.q(Math.max(qb, s) - by, Math.min(qe, s + span) - by).map(h => ({ ...h, b: h.b + by, e: h.e + by, pb: h.pb + by, pe: h.pe + by })))
        }
        return out
      }), 1))
      case 'set': return both(p, by(0), (x, y) => { const { x: _, fx, from: _f, ...rest } = y; return { ...x, ...rest, fx: { ...x.fx, ...fx } } })
      // register('split', (defaults, f, pattern) => …): “name:0.6” is taken apart and handed to f.
      case 'split': {
        if (typeof a[1] !== 'function' || !Array.isArray(a[0])) break
        const parts = (a[0] as Val[]).map((d, i) => p.map(v => { const bits = String(v.x ?? '').split(':'), x = bits[i] ?? d; return { ...v, x: isNaN(Number(x)) ? String(x) : Number(x) } }))
        return this.pat((a[1] as Fn)(parts))
      }
      case 'fast': case 'density': return each(0, x => stretch(fast(p, x), x))
      case 'slow': case 'sparsity': return each(0, x => stretch(fast(p, 1 / x), 1 / x))
      case 'hurry': return each(0, x => fast(p, x))
      case 'late': return each(0, x => late(p, x))
      case 'early': return each(0, x => late(p, -x))
      case 'rev': return rev(p)
      case 'palindrome': return when(c => mod(c, 2) === 1, rev(p))
      case 'iter': return each(0, n => byCycle(c => late(p, -mod(c, n) / n)))
      case 'iterBack': case 'iterback': return each(0, n => byCycle(c => late(p, mod(c, n) / n)))
      case 'ply': return each(0, n => split(p, Math.min(64, Math.max(1, Math.round(n)))))
      case 'every': case 'firstOf': return each(0, n => when(c => mod(c, n) === 0, f(1)(p)))
      case 'lastOf': return each(0, n => when(c => mod(c, n) === n - 1, f(1)(p)))
      case 'when': return join(by(0), v => (yes(v) ? f(1)(p) : p))
      case 'struct': return struct(p, a.length > 1 ? fastcat(a.map(x => this.pat(x))) : by(0))
      case 'mask': return both(p, by(0), (x, y) => (yes(y) ? x : null))
      case 'reset': return new Pat((b, e) => by(0).q(b, e).filter(h => yes(h.v)).flatMap(h => late(p, h.b - fl(h.b)).q(h.pb, h.pe)))
      // .beat("0,7", 16): the pattern, squeezed into step 0 and step 7 of 16.
      case 'beat': return each(1, n => n < 1 ? silence : join(by(0), v => {
        const at = mod(amount(v), n) / n, w = 1 / n
        return cycles((c, b, e) => { const lo = Math.max(b, c + at), hi = Math.min(e, c + at + w), to = (t: number) => c + (t - c - at) / w, back = (t: number) => c + at + (t - c) * w; return hi - lo < E ? [] : p.q(to(lo), to(hi)).map(h => ({ ...h, b: back(h.b), e: back(h.e), pb: back(h.pb), pe: back(h.pe) })) })
      }), 16)
      case 'filterWhen': { const fn = a[0] as Fn; if (typeof fn !== 'function') break; return new Pat((b, e) => p.q(b, e).filter(h => { const got = fn(h.b); return got !== 0 && got !== null })) }
      case 'restart': return new Pat((b, e) => by(0).q(b, e).filter(h => yes(h.v)).flatMap(h => late(p, h.b).q(h.pb, h.pe)))
      case 'euclid': return each(0, h => each(1, n => struct(p, euclid(h, n, 0))))
      case 'euclidRot': case 'euclidrot': return each(0, h => each(1, n => each(2, r => struct(p, euclid(h, n, r)), 0)))
      case 'euclidLegato': return each(0, h => each(1, n => struct(p, legato(h, n, 0))))
      case 'euclidLegatoRot': return each(0, h => each(1, n => each(2, r => struct(p, legato(h, n, r)), 0)))
      case 'segment': case 'seg': return each(0, n => struct(p, fast(X, n)))
      case 'off': return stack([p, f(1)(each(0, x => late(p, x)))])
      case 'superimpose': return stack([p, ...a.map((_, i) => f(i)(p))])
      case 'layer': return stack(a.map((_, i) => f(i)(p)))
      case 'apply': return f(0)(p)
      case 'stack': return stack([p, ...a.map(x => this.pat(x, false))])
      case 'jux': case 'juxBy': { const g = f(name === 'jux' ? 0 : 1), side = (x: Pat, n: string) => x.map(v => ({ ...v, fx: { ...v.fx, pan: `.pan(${n})` } })); return stack([side(p, '-0.8'), side(g(p), '0.8')]) }
      case 'echo': return copies(Number(a[0]), Number(a[1]), (x, i) => fade(x, Number(a[2] ?? 1) ** i))
      case 'stut': return copies(Number(a[0]), Number(a[2]), (x, i) => fade(x, Number(a[1]) ** i))
      case 'echoWith': case 'stutWith': { const g = a[2] as Fn; return copies(Number(a[0]), Number(a[1]), (x, i) => this.pat(g(x, i))) }
      case 'chunk': case 'chunkBack': return each(0, n => { const g = f(1)(p); return byCycle(c => { const i = name === 'chunk' ? mod(c, n) : n - 1 - mod(c, n), here = (h: Hap) => fl(mod(h.b + E, 1) * n) === i; return stack([g.filter(here), p.filter(h => !here(h))]) }) })
      case 'within': { const lo = Number(a[0]), hi = Number(a[1]), here = (h: Hap) => { const t = mod(h.b + E, 1); return t >= lo && t < hi }; return stack([f(2)(p.filter(here)), p.filter(h => !here(h))]) }
      case 'inside': return each(0, n => fast(f(1)(fast(p, 1 / n)), n))
      case 'outside': return each(0, n => fast(f(1)(fast(p, n)), 1 / n))
      case 'linger': return each(0, t => t < 1 / 64 ? p : cycles((c, b, e) => {
        const out: Hap[] = []
        for (let s = c + fl((b - c) / t) * t; s < e - E; s += t) {
          const by = s - c
          out.push(...p.q(Math.max(b, s) - by, Math.min(e, s + t) - by).map(h => ({ ...h, b: h.b + by, e: h.e + by, pb: h.pb + by, pe: h.pe + by })))
        }
        return out
      }))
      case 'press': case 'pressBy': { const r = name === 'press' ? 0.5 : Number(a[0]); return new Pat((b, e) => p.q(fl(b), Math.ceil(e - E)).flatMap(h => { const nb = h.b + (h.e - h.b) * r, pb = Math.max(b, nb), pe = Math.min(e, h.e); return pe - pb > E ? [{ ...h, b: nb, pb, pe }] : [] })) }
      case 'brak': return when(c => mod(c, 2) === 1, late(timecat([[1, p], [1, silence]]), 0.25))
      case 'swing': case 'swingBy': { const amt = name === 'swing' ? 1 / 3 : Number(a[0]), n = Number(a.at(-1)); return new Pat((b, e) => p.q(b - 1, e).flatMap(h => { const slot = mod(h.b + E, 1) * n, by = slot % 1 >= 0.5 ? amt / 2 / n : 0, pb = Math.max(b, h.pb + by), pe = Math.min(e, h.pe + by); return pe - pb > E ? [{ ...h, b: h.b + by, e: h.e + by, pb, pe }] : [] })) }
      case 'add': case 'sub': case 'mul': case 'div': return a.reduce((x: Pat, y) => both(x, this.pat(y), (l, r) => combine(l, r, OPS[name])), p)
      case 'range': case 'rangex': case 'range2': return each(0, lo => each(1, hi => p.map(v => (isPlain(v) ? { ...v, x: lo + amount(v) * (hi - lo) } : v))))
      case 'round': case 'floor': case 'ceil': return p.map(v => (typeof v.x === 'number' ? { ...v, x: Math[name as 'round'](v.x) } : v))
      case 'scale': return join(by(0), v => {
        const s = parseScale(String(v.x));
        if (!s) { this.h.warn(`the scale “${v.x}”`); return p }
        return p.map(v => {
          const step = (x: number | string) => { const m = /^(-?\d+(?:\.\d+)?)([#sbf]*)$/.exec(String(x)); return m ? inScale(s, Math.ceil(Number(m[1]) - 1e-6)) + sharps(m[2]) : null }
          if (isPlain(v)) { const n = v.scale ? null : step(v.x!); return { ...v, x: n ?? midi(v.x) ?? v.x, scale: s } }
          if (v.n !== undefined) { const { n, bare, ...rest } = v; return { ...rest, note: (bare !== undefined ? midi(bare) : null) ?? inScale(s, Math.ceil(n - 1e-6)) + (bare ? sharps(bare) : 0), scale: s } }
          if (v.bare && !v.scale) { const { bare, ...rest } = v; return { ...rest, note: step(bare)!, scale: s } }
          return { ...v, scale: s }
        })
      })
      case 'scaleTranspose': case 'scaleTrans': case 'strans': return both(p, by(0), (v, k) => {
        const at = v.note ?? midi(v.x)
        if (!v.scale || at === null) return v
        const { root, steps } = v.scale, o = Math.floor((at - root) / 12), i = steps.findIndex(s => s >= mod(at - root, 12) - 0.5)
        const x = inScale(v.scale, (i < 0 ? steps.length : i) + o * steps.length + Math.round(amount(k)))
        return isPlain(v) ? { ...v, x } : { ...v, note: x }
      })
      case 'transpose': case 'trans': return both(p, by(0), (v, k) => { const by = interval(String(k.x)) ?? amount(k); return isPlain(v) ? { ...v, x: (midi(v.x) ?? 0) + by } : v.chord ? { ...v, up: (v.up ?? 0) + by } : { ...v, note: (v.note ?? 36) + by } })
      case 'octave': return each(0, o => p.map(v => (v.note === undefined ? v : { ...v, note: mod(v.note, 12) + 12 * (o + 1) })))
      case 'rootNotes': return each(0, o => p.map(v => { const c = parseChord(chordName(String(v.chord ?? v.x))?.name ?? ''); if (!c) return v; const at = c.root + 12 * (o + 1); const { chord: _, ...rest } = v; return isPlain(v) ? { ...rest, x: `${noteName(c.root)}${o}` } : { ...rest, note: at } }), 2)
      case 'voicing': case 'voicings': {
        this.h.warn('which octave each chord note sits in')
        return p.map(v => { const { x, n, ...rest } = v, chord = v.chord ?? String(x); return n === undefined ? { ...rest, chord } : { ...rest, chord: undefined, note: chordTone(chord, n) ?? undefined } })
      }
      case 'arp': return new Pat((b, e) => { const out: Hap[] = []; for (const g of groups(p.q(b, e))) out.push(...by(0).q(g[0].b, g[0].e).length ? struct(new Pat((x, y) => { const k = by(0).q(x, y)[0]; return k ? [{ ...g[mod(Math.round(amount(k.v)), g.length)], pb: x, pe: y }] : [] }), by(0).map(v => ({ ...v, x: 'x' }))).q(Math.max(b, g[0].pb), Math.min(e, g[0].pe)) : []); return out })
      case 'gain': return level(p, by(0), 'gain')
      case 'velocity': case 'postgain': case 'amp': return both(p, by(0), (x, y) => ({ ...x, vel: (x.vel ?? 1) * amount(y) }))
      case 'clip': case 'legato': return both(p, by(0), (x, y) => ({ ...x, clip: amount(y) }))
      case 'degrade': return unlikely(p, 0.5)
      case 'degradeBy': return both(p, by(0), (x, y) => ({ ...x, chance: (x.chance ?? 1) * Math.max(0, 1 - amount(y)) }))
      case 'undegradeBy': return both(p, by(0), (x, y) => ({ ...x, chance: (x.chance ?? 1) * Math.min(1, amount(y)) }))
      case 'sometimesBy': case 'someCyclesBy': return maybe(Number(a[0]), f(1))
      case 'sometimes': case 'someCycles': return maybe(0.5, f(0))
      case 'often': return maybe(0.75, f(0))
      case 'rarely': return maybe(0.25, f(0))
      case 'almostNever': return maybe(0.1, f(0))
      case 'almostAlways': return maybe(0.9, f(0))
      case 'always': return f(0)(p)
      case 'never': return p
      case 'piano': return p.map(v => ({ ...as1(v, 'note'), s: 'piano' }))
      case 'slice': case 'splice': {
        const at = by(1), of = p.q(0, 1)[0]?.v.s ?? '', own = this.h.loose(of)
        if (!own && !/break|amen/.test(of)) { this.h.warn(`.${name}(…) (cutting up samples)`); return both(at, p, (_, v) => v) }
        const longest = Math.max(0, ...at.q(0, 8).map(h => h.e - h.b))
        return each(0, n => both(at, p, (i, v) => ({ ...v, slice: Math.floor((mod(Math.round(amount(i)), n) / n) * 8) + 1, ...(own && name === 'splice' && longest ? { bars: n * longest } : {}) })))
      }
      // Stretched over n bars, a loop starts once every n bars. The built-in break always fills one.
      case 'fit': return p.map((v, h) => (this.h.loose(v.s ?? '') ? { ...v, bars: +((h.e - h.b) / (v.cut ? v.cut[1] - v.cut[0] : 1)).toFixed(4) } : v))
      case 'loopAt': if (this.h.loose(p.q(0, 1)[0]?.v.s ?? '')) return each(0, n => fast(p, 1 / n).map(v => ({ ...v, bars: n })))
        return /break|amen/.test(p.q(0, 1)[0]?.v.s ?? '') ? p : each(0, n => fast(p, 1 / n))
      case 'as': { const names = String(by(0).q(0, 1)[0]?.v.x ?? '').split(':'); return p.map(v => String(v.x ?? '').split(':').reduce((o, bit, i) => { const x = isNaN(Number(bit)) ? bit : Number(bit), k = names[i]; return k === 'clip' || k === 'gain' ? { ...o, [k]: Number(x) } : /^(s|note|n|freq)$/.test(k ?? '') ? { ...o, ...as1({ x, fx: {} }, k), fx: o.fx } : o }, { fx: v.fx } as V)) }
      case 'hush': return silence
      case 'pan': if (typeof a[0] === 'function') return p; break
      case 'decay': case 'dec': {
        // A decay that keeps moving is one setting, not a new one for every note.
        const [t] = (js[0] && this.h.effect('decay', js)) ?? []
        if (t && /~|\.\.|drift/.test(t)) return p.map(x => (x.held ? x : { ...x, fx: { ...x.fx, decay: t } }))
        return both(p, by(0), (x, y) => { const s = Math.max(0.01, amount(y)); return x.held ? x : { ...x, fx: { ...x.fx, decay: `.decay(${+s.toFixed(3)})` } } })
      }
      case 'sustain': case 'sus': return both(p, by(0), (x, y) => {
        if (amount(y) < 0.15) return { ...x, held: false }
        const { decay: _, ...fx } = x.fx
        this.h.warn('.sustain(…) (notes stay at full loudness)')
        return { ...x, held: true, fx }
      })
      case 'adsr': case 'ad': {
        const xs = String(by(0).q(0, 1)[0]?.v.x ?? '').split(':').map(Number), names = ['attack', 'decay', 'sustain', 'release']
        return xs.slice(0, 4).reduce((q, x, i) => (Number.isFinite(x) ? this.method(q, names[i], [x], [{ k: 'num', x }]) : q), p)
      }
      case 'bank': {
        const kit = String(by(0).q(0, 1)[0]?.v.x ?? '')
        if (p.q(0, 1).some(h => this.h.loose(`${kit}_${h.v.s}`))) return p.map(v => (this.h.loose(`${kit}_${v.s}`) ? { ...v, s: `${kit}_${v.s}` } : v))
        break
      }
      case 'chop': case 'striate': {
        const s = p.q(0, 8)[0]?.v.s ?? ''
        if (!this.h.loose(s) && !/break|amen/.test(s)) { this.h.warn(`.${name}(…) (cutting up samples)`); return p }
        return each(0, x => { const n = Math.min(128, Math.max(1, Math.round(x))); return name === 'chop' ? split(p, n, (v, i) => piece(v, i, n)) : fastcat(Array.from({ length: n }, (_, i) => p.map(v => piece(v, i, n)))) })
      }
      case 'shuffle': case 'scramble':
        this.h.warn(`.${name}(…) (both versions roll their own dice)`)
        return p.map(v => ({ ...v, fx: { ...v.fx, shuffle: '.shuffle' } }))
      case 'arpWith': this.h.warn(`.${name}(…) (cutting up samples)`); return p
    }
    const own = this.h.vars.get(name)
    if (own?.k === 'fn') { const g = this.run(own); if (typeof g === 'function') return this.pat(g(...a, p)) }
    if (NOTHING.test(name) && !/^(release|cut)$/.test(name)) return p
    const got = this.h.effect(name, js)
    if (!got) { if (name !== 'cut') this.h.warn(`.${name}(…)`); return p }
    return p.map(v => ({ ...v, fx: { ...v.fx, ...Object.fromEntries(got.map(t => [/^\.(\w+)/.exec(t)![1], t])) } }))
  }

  /** Every note of the first so many bars, or null if this can't be followed. */
  listen(e: JS, bars: number): Heard[] | null {
    work = 0
    try {
      const top = this.run(e)
      if (!(top instanceof Pat)) return null
      // A word left over beside a sound is not a note: s("z_saw") after "[u e]" just plays.
      const p = top.map(v => { if (v.s === undefined || v.x === undefined) return as1(v, 'note'); const { x: _, ...rest } = v; return rest })
      return p.q(0, bars).filter(h => !h.loose && Math.abs(h.pb - h.b) < E).map(h => ({ t: h.b, d: h.e - h.b, v: h.v })).filter(h => (h.v.gain ?? 1) * (h.v.vel ?? 1) > 0.001 && (h.v.chance ?? 1) > 0.001)
    } catch (err) { if ((globalThis as { DEBUG?: boolean }).DEBUG) console.error(err); return null }
  }
}

const level = (p: Pat, by: Pat, k: 'gain') => both(p, by, (x, y) => ({ ...x, [k]: amount(y) }))
/** A sweep “over 4” bars takes 8 once everything around it is slowed down twice. */
const stretch = (p: Pat, by: number) => p.map(v => {
  if (!Object.values(v.fx).some(t => /[~\d]\.\.|~/.test(t))) return v
  const fx = Object.fromEntries(Object.entries(v.fx).map(([k, t]) => {
    const m = / over (1\/)?([\d.]+)\)$/.exec(t), now = (m ? (m[1] ? 1 / Number(m[2]) : Number(m[2])) : 1) / by
    if (!/~|\d\.\.\d/.test(t)) return [k, t]
    const base = m ? t.slice(0, m.index) : t.slice(0, -1)
    return [k, Math.abs(now - 1) < 1e-6 ? `${base})` : `${base} over ${now < 1 && Number.isInteger(+(1 / now).toFixed(4)) ? `1/${Math.round(1 / now)}` : +now.toFixed(4)})`]
  }))
  return { ...v, fx }
})
function groups(hs: Hap[]): Hap[][] {
  const m = new Map<string, Hap[]>()
  for (const h of hs) { const k = `${h.b.toFixed(6)}|${h.e.toFixed(6)}`; m.set(k, [...(m.get(k) ?? []), h]) }
  return [...m.values()]
}
function combine(l: V, r: V, op: (a: number, b: number) => number): V {
  if (r.soft && op !== OPS.mul && Math.abs(r.note ?? amount(r)) < 1) return l
  if (isPlain(l) && isPlain(r)) { const a = midi(l.x) ?? null; return a === null ? l : { ...l, x: op(a, amount(r)) } }
  // Strudel ignores a bare number added to note("…") or s("…").
  if (isPlain(r) || isPlain(l)) return l
  const out = { ...l, fx: { ...l.fx, ...r.fx } }
  if (r.note !== undefined && l.chord) out.up = op(l.up ?? 0, r.note)
  else for (const k of ['note', 'n', 'gain'] as const) if (r[k] !== undefined) out[k] = l[k] === undefined ? r[k] : op(l[k]!, r[k]!)
  if (r.s !== undefined && l.s === undefined) out.s = r.s
  return out
}
/** Give plain values a meaning. */
function as1(v: V, name: string): V {
  if (!isPlain(v)) return v
  const { x, ...rest } = v
  switch (name) {
    case 's': case 'sound': return { ...rest, s: String(x) }
    case 'n': return typeof x === 'number' ? { ...rest, n: x } : midi(x) !== null && v.scale ? { ...rest, note: midi(x)! } : { ...rest, n: parseInt(String(x), 10) || 0, ...(/^-?\d+[#bsf]+$/.test(String(x)) || midi(x) !== null ? { bare: String(x) } : {}) }
    case 'freq': return { ...rest, note: 69 + 12 * Math.log2(Math.max(1, Number(x) || 440) / 440) }
    case 'chord': return { ...rest, chord: String(x) }
    default: {
      const n = midi(x), step = /^(-?\d+)([#bsf]+)$/.exec(String(x))
      // “-3b” only means something once a .scale(…) says what step -3 is.
      if (step) return { ...rest, note: Number(step[1]), bare: String(x) }
      if (n === null) return { ...rest, note: Number.isNaN(Number(x)) ? undefined : Number(x) }
      return { ...rest, note: n, ...(typeof x === 'number' ? { bare: String(x) } : {}) }
    }
  }
}
const as = (p: Pat, name: string) => p.map(v => as1(v, name))

// ───────── writing it out ─────────

type Ev = { t: number; d: number; what: string }
type Laid = { inside: string; tail: string; when: string; /** Parts of a long loop that come back, in order. */ sections?: { each: string[]; bars: number } }
export type Part = Laid & { sound: string; fx: string[] }
const near = (x: number) => Math.abs(x - Math.round(x)) < 2e-4
const show = (x: number) => String(+x.toFixed(4))
const GRIDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 15, 16, 18, 20, 21, 24, 28, 30, 32, 36, 40, 42, 48, 60, 64, 72, 80, 96]

export type Kind = 'hit' | 'held' | 'tone'
export type SoundOf = (v: V) => { to: string; kind: Kind; known: boolean }
/** “bd:3”, or n(3) with s("bd"). */
export const nameOf = (v: V) => { const s = v.s ?? 'triangle'; return s.includes(':') ? s.split(':').slice(0, 2).join(':') : v.n ? `${s}:${Math.round(v.n)}` : s }
/** Pieces of a recording played in order are one recording, chopped. */
function gather(heard: Heard[], warn: (s: string) => void): Heard[] {
  if (!heard.some(h => h.v.cut)) return heard
  const out = heard.filter(h => !h.v.cut), by = new Map<string, Heard[]>()
  for (const h of heard) if (h.v.cut) { const { cut: _, ...v } = h.v, k = `${h.d.toFixed(5)}${JSON.stringify(v)}`; by.set(k, [...(by.get(k) ?? []), h]) }
  for (const hs of by.values()) {
    hs.sort((a, b) => a.t - b.t)
    for (let i = 0; i < hs.length;) {
      const { t, d, v: { cut, ...v } } = hs[i], [a, b] = cut!, n = Math.round(1 / (b - a))
      let r = 1
      while (hs[i + r]?.v.cut![0] === a && Math.abs(hs[i + r].t - t - r * d) < 1e-4) r++
      const fits = (at: (j: number) => number) => i + n * r <= hs.length && hs.slice(i, i + n * r).every((h, j) => Math.abs(h.t - t - j * d) < 1e-4 && Math.abs(h.v.cut![0] - at(Math.floor(j / r)) / n) < 1e-6)
      // Reversed, each bar is backwards on its own.
      const each = 1 / (r * d), chop = fits(j => j) ? '' : near(t) && near(n * r * d) && near(each) && Math.round(n * r * d) > 0 && fits(j => fl(j / each) * Math.round(each) + Math.round(each) - 1 - mod(j, Math.round(each))) ? '.reverse' : null
      if (chop !== null) { out.push({ t, d: d * n * r, v: { ...v, chop: `.chop(${n})${r > 1 ? `.ratchet(${r})` : ''}${chop}` } }); i += n * r; continue }
      // In some other order, each piece has to be one of the eight slices.
      if (8 % n) warn('.chop(…) into pieces this small, in a changed order (used eighths)')
      out.push({ t, d, v: { ...v, slice: Math.floor(a * 8 + 1e-6) + 1 } })
      i++
    }
  }
  return out.sort((a, b) => a.t - b.t)
}
/** Turn notes into lines: same sound, same settings, nothing overlapping. */
export function writeOut(heard: Heard[], bars: number, random: boolean, soundOf: SoundOf, warn: (s: string) => void): Part[] {
  type Full = { ev: Ev; bend: number; clip: number; gain: number; from: string }
  const by = new Map<string, { sound: string; kind: Kind; chop: string; fx: string[]; evs: Full[] }>()
  // A chance that keeps drifting would need a line for every value, so use quarters.
  const drifting = new Set(heard.map(h => (h.v.chance ?? 1).toFixed(2))).size > 4
  for (const { t, d, v } of gather(heard, warn)) {
    const { to, known, kind: usual } = soundOf(v), kind = v.chop || v.slice ? 'held' : usual
    let what = v.slice ? String(v.slice) : 'x', bend = v.up ?? 0
    if (kind === 'tone') {
      const c = v.chord ? chordName(v.chord) : null
      if (v.chord && !c) { warn(`the chord “${v.chord}”`); continue }
      if (c) { if (!c.exact) warn(`the chord “${v.chord}” (used ${c.name})`); what = c.name }
      else {
        const at = v.note ?? (known ? 36 : 48), whole = Math.floor(at + 0.5001)
        if (whole < 0 || whole > 127) continue
        bend += +(at - whole).toFixed(3)
        what = `${noteName(whole).toLowerCase()}${Math.floor(whole / 12) - 1}`
      }
    }
    const chance = drifting ? Math.max(0.25, Math.round((v.chance ?? 1) * 4) / 4) : v.chance ?? 1, tail = [...Object.values(v.fx), ...(chance < 0.999 ? [`.chance(${show(+chance.toFixed(2))})`] : [])], id = `${to}|${tail.join()}|${v.s?.includes('_808') ?? ''}|${v.chop ?? ''}`
    if (!by.has(id)) by.set(id, { sound: to, kind, chop: v.chop ?? '', fx: tail, evs: [] })
    by.get(id)!.evs.push({ ev: { t, d, what }, bend, from: v.from ?? '', clip: kind === 'hit' ? 1 : v.clip ?? 1, gain: Math.min(2, +((v.gain ?? 1) * (v.vel ?? 1)).toFixed(3)) })
  }
  const out: Part[] = []
  for (const g of by.values()) {
    const parts = (all: Full[], say: (s: string) => void): Part[] => apart(all, 'bend', x => x, say).flatMap(([up, evs]) => apart(evs, 'clip', x => Math.min(8, Math.max(0.05, x)), say).flatMap(([clip, evs]) => levels(evs).flatMap(({ evs, vol }) => {
      const set = [g.chop, up !== '0' ? `.up(${up})` : '', clip !== '1' ? `.length(${clip})` : ''].join(''), fx = [...g.fx, ...(vol && !g.fx.some(t => t.startsWith('.vol')) ? [vol] : [])]
      return lanes(evs.map(p => p.ev), g.kind).flatMap(lane => offsets(lane, bars, g.kind, clip === '1', random, say).map(w => ({ ...w, sound: g.sound, tail: `${w.tail}${set}`, fx })))
    })))
    // Untangling the layers of the original often reads better than one line with everything on it.
    const from = new Map<string, Full[]>(), said = [new Set<string>(), new Set<string>()]
    for (const e of g.evs) from.set(e.from, [...(from.get(e.from) ?? []), e])
    const whole = parts(g.evs, s => said[0].add(s)), split = from.size > 1 && from.size <= 32 && size(whole) > 90 ? [...from.values()].flatMap(evs => parts(evs, s => said[1].add(s))) : null
    const better = split && size(split) < size(whole) * 0.85
    said[better ? 1 : 0].forEach(warn)
    out.push(...(better ? split : whole))
  }
  return out
}
/** How long some lines are to read. The same pattern twice only counts once: it gets a name. */
const size = (ps: Laid[]) => { const seen = new Set<string>(); let n = 0; for (const p of ps) { n += 24 + p.tail.length + (p.when ? 20 : 0); for (const x of p.sections?.each ?? [p.inside]) { if (!seen.has(x)) n += x.length; seen.add(x) } } return n }
/** One setting for everything if there is one, otherwise a line for each value. */
function apart<T extends { ev: Ev }, K extends keyof T>(evs: T[], k: K, fit: (x: number) => number, warn: (s: string) => void): [string, T[]][] {
  const one = setting(evs.map(e => ({ t: e.ev.t, x: +fit(Number(e[k])).toFixed(4) })))
  if (one) return [[one, evs]]
  const m = new Map<number, T[]>()
  for (const e of evs) { const key = +fit(Number(e[k])).toFixed(2); m.set(key, [...(m.get(key) ?? []), e]) }
  if (m.size <= 8 || k !== 'clip') return [...m].map(([x, evs]) => [show(x), evs])
  warn('note lengths that keep changing (used the average)')
  return [[show(+(evs.reduce((n, e) => n + fit(Number(e[k])), 0) / evs.length).toFixed(2)), evs]]
}
/** One setting for all these notes: a number, a list across the bar, or taking turns. null if nothing that simple fits. */
export function setting(all: { t: number; x: number }[]): string | null {
  if (new Set(all.map(e => e.x)).size === 1) return show(all[0].x)
  // Fill in what each slot has to be. Slots nothing plays in don't matter.
  const fill = (n: number, slot: (t: number) => number) => {
    const xs: (number | undefined)[] = Array(n).fill(undefined)
    for (const { t, x } of all) { const i = slot(t); if (xs[i] !== undefined && xs[i] !== x) return null; xs[i] = x }
    let last = xs.find(x => x !== undefined)!
    return xs.map(x => (last = x ?? last))
  }
  const list = (xs: number[]) => xs.map(show).join(', '), inBar = (n: number) => (t: number) => Math.min(n - 1, fl(mod(t + E, 1) * n))
  for (const n of [2, 3, 4, 6, 8, 12, 16]) { const xs = fill(n, inBar(n)); if (xs) return list(xs) }
  for (const n of [2, 3, 4, 5, 6, 7, 8]) { const xs = fill(n, t => mod(fl(t), n)); if (xs) return `turn(${list(xs)})` }
  for (const hold of [32, 16, 12, 8, 6, 4, 3, 2]) for (let n = 2; n <= 16 && n * hold <= 64; n++) { const xs = fill(n, t => fl(mod(fl(t), n * hold) / hold)); if (xs) return `turn(${list(xs)}) over ${n * hold}` }
  for (let bars = 2; bars <= 8; bars++) for (const n of [2, 3, 4, 6, 8]) {
    if (bars * n > 32) continue
    const xs = fill(bars * n, t => mod(fl(t), bars) * n + inBar(n)(t))
    if (xs) return `turn(${Array.from({ length: bars }, (_, b) => { const one = xs.slice(b * n, b * n + n); return new Set(one).size === 1 ? show(one[0]) : `(${list(one)})` }).join(', ')})`
  }
  return null
}
/** Loudness as one .vol(…): the same for all, a list across the bar, or by turns. Otherwise, separate lines. */
function levels<T extends { ev: Ev; gain: number }>(evs: T[]): { evs: T[]; vol: string }[] {
  const all = [...new Set(evs.map(e => e.gain))], one = setting(evs.map(e => ({ t: e.ev.t, x: e.gain })))
  if (one) return [{ evs, vol: one === '1' ? '' : `.vol(${one})` }]
  const step = all.length > 6 ? (x: number) => Math.max(0.05, Math.round(x * 5) / 5) : (x: number) => x, m = new Map<number, T[]>()
  for (const e of evs) { const g = step(e.gain); m.set(g, [...(m.get(g) ?? []), e]) }
  return [...m].map(([g, evs]) => ({ evs, vol: g === 1 ? '' : `.vol(${show(g)})` }))
}
/** Notes that start and end together make a chord; notes that overlap go on another line. */
function lanes(evs: Ev[], kind: Kind): Ev[][] {
  const at = new Map<string, Ev>()
  for (const e of [...evs].sort((a, b) => a.t - b.t || b.d - a.d)) {
    const k = kind === 'hit' ? e.t.toFixed(4) : `${e.t.toFixed(4)}|${e.d.toFixed(4)}`, old = at.get(k)
    if (!old) at.set(k, { ...e })
    else if (kind === 'tone' && !old.what.split('+').includes(e.what)) old.what = [...old.what.split('+'), e.what].sort((a, b) => (midi(a) ?? 0) - (midi(b) ?? 0)).join('+')
  }
  const out: Ev[][] = []
  for (const e of at.values()) {
    const lane = kind === 'hit' ? out[0] : out.find(l => l.at(-1)!.t + l.at(-1)!.d <= e.t + 1e-4)
    if (lane) lane.push(e); else out.push([e])
  }
  return out
}
/** Things nudged off the grid share a .shift(…). */
function offsets(evs: Ev[], bars: number, kind: Kind, steady: boolean, random: boolean, warn: (s: string) => void): Laid[] {
  const split = !random && bars >= 256 && opening(evs, bars)
  if (split) {
    const { intro, loop } = split, at = (from: number, len: number, to: number) => evs.filter(e => e.t >= from - E && e.t < from + len - E).map(e => ({ ...e, t: e.t - from + to }))
    // Bar b of the song is bar b % loop of a pattern, so turn the loop round until it lines up.
    const turned = Array.from({ length: loop }, (_, j) => at(intro + mod(j - intro, loop), 1, j)).flat()
    // Each is given twice over, so that it is certainly seen to repeat.
    const twice = (es: Ev[], len: number, when: string) => (es.length ? offsets([...es, ...es.map(e => ({ ...e, t: e.t + len }))].sort((a, b) => a.t - b.t), len * 2, kind, steady, false, warn) : [])
      .map(w => ({ ...w, when: w.when ? `${when} and ${w.when}` : when }))
    return [...twice(at(0, intro, 0), intro, `bar < ${intro}`), ...twice(turned, loop, `bar >= ${intro}`)]
  }
  if (!random && !comesRound(evs, bars)) unsettled++
  const got = layout(evs, bars, kind, steady, random)
  if (got && size([got]) < 75) return [got]
  const ways: Laid[][] = got ? [[got]] : [], best = () => ways.sort((a, b) => size(a) - size(b))[0]
  const steps = even(evs, bars, kind)
  if (steps && (!got || size([steps]) < size([got]) * 0.6)) ways.push([steps])
  const slid = (part: Ev[], by: number): Laid | null => {
    const w = layout(part.map(e => ({ ...e, t: e.t - by })).filter(e => e.t > -1e-4), bars - 2, kind, steady, random)
    return w && { ...w, tail: `${w.tail}${by > 1e-4 ? `.shift(${show(by)})` : ''}` }
  }
  // The same thing a little later is easier to read as what it was, moved.
  if (got) for (const by of [1 / 2, 1 / 4, 3 / 4, 1 / 8, 3 / 8, 1 / 16, 3 / 16, 1 / 3]) { const w = slid(evs, by); if (w && size([w]) < size([got]) * 0.75) ways.push([w]) }
  if (got && size([got]) > 150) { const w = stretches(evs, bars, kind, steady); if (w && size(w) < size([got]) * 0.8) ways.push(w) }
  if (ways.length) return best()
  const m = new Map<number, Ev[]>()
  for (const e of evs) { const r = mod(Math.round(mod(e.t * 96, 1) * 200), 200); m.set(r, [...(m.get(r) ?? []), e]) }
  return [...m.values()].flatMap(part => {
    const by = mod(part[0].t, 1), w = part.length === evs.length && by === 0 ? null : slid(part, by)
    if (w) return [w]
    warn('some very uneven timing (rounded to the nearest 1/48)')
    const round = (x: number) => Math.round(x * 48) / 48, seen = new Map(part.map(e => [round(e.t), { ...e, t: round(e.t), d: Math.max(1 / 48, round(e.d)) }])), flat = [...seen.values()]
    flat.forEach((e, i) => { if (flat[i + 1]) e.d = Math.min(e.d, flat[i + 1].t - e.t) })
    const r = layout(flat, bars, kind, steady, random) ?? layout(flat.map(e => ({ ...e, d: Math.min(e.d, Math.ceil(e.t + 1e-6) - e.t) })), bars, kind, steady, random)
    return r ? [r] : []
  })
}
/** What each bar holds, to compare one with another. */
function barByBar(evs: Ev[], bars: number): string[] {
  const at: string[] = Array.from({ length: bars }, () => '')
  for (const e of evs) { const b = fl(e.t + 1e-4); if (b < bars) at[b] += `${Math.round((e.t - b) * 480 + 0.01)}:${Math.round(e.d * 480 + 0.01)}:${e.what} ` }
  return at
}
/** Whether it was heard twice through. */
function comesRound(evs: Ev[], bars: number): boolean {
  const at = barByBar(evs, bars)
  for (let p = 1; p <= (bars + 2) >> 1; p++) if (at.every((x, i) => i < p || x === at[i - p])) return true
  return false
}
/** Something that plays once and then loops for good: how long each of those is, in bars. */
function opening(evs: Ev[], bars: number): { intro: number; loop: number } | null {
  const at = barByBar(evs, bars)
  let best: { intro: number; loop: number } | null = null
  for (let loop = 1; loop <= bars / 3; loop++) {
    let intro = bars - loop
    while (intro > 0 && at[intro - 1] === at[intro - 1 + loop]) intro--
    // It repeats from the very start, so there is no opening to take off.
    if (!intro) return null
    if (intro <= 64 && intro + loop * 2 <= bars - 64 && (!best || intro + loop < best.intro + best.loop)) best = { intro, loop }
  }
  return best
}
/** A long loop made of a few stretches, each repeating something short: an if for each. */
function stretches(evs: Ev[], bars: number, kind: Kind, steady: boolean): Laid[] | null {
  const spans: { a: number; b: number; w: Laid }[] = []
  const at: Ev[][] = Array.from({ length: bars }, () => [])
  for (const e of evs) { const b = fl(e.t + 1e-4); at[b]?.push({ ...e, t: e.t - b }) }
  const look = at.map(es => es.map(e => `${Math.round(e.t * 480 + 0.01)}:${kind === 'hit' ? '' : Math.round(e.d * 480 + 0.01)}:${e.what}`).sort().join(' '))
  let P = 16
  while (P <= bars / 2 && !look.every((x, i) => i < P + 2 || x === look[i - P])) P++
  if (P > bars / 2) return null
  // The first bars can be missing something that was moved later, so look at the second time round.
  const bar = (i: number) => look[P + mod(i, P)], out: Laid[] = [], short = Array.from({ length: 16 }, (_, i) => i + 1).filter(p => P % p === 0)
  const reach = (a: number, p: number) => { let b = a; while (b < P && (b < a + p || bar(b) === bar(b - p))) b++; return b }
  for (let a = 0; a < P;) {
    const found = short.map(p => ({ p, b: reach(a, p) })).filter(x => x.b >= a + 2 * x.p || (x.p === 1 && !bar(a))).sort((x, y) => y.b - x.b || x.p - y.p)[0]
    // Nothing repeats from here, so take what there is up to where something does.
    let b = found?.b ?? a + 1, p = found?.p ?? 0
    if (!found) { while (b < P && !short.some(p => reach(b, p) >= b + 2 * p)) b++; p = short.find(p => p >= b - a) ?? 0; if (!p) return null }
    const loop = Array.from({ length: p }, (_, i) => { const k = a + mod(i - a, p); return k < b ? at[P + k] : [] })
    if (loop.some(x => x.length)) {
      const n = p * Math.ceil(32 / p), w = layout(Array.from({ length: n }, (_, i) => loop[i % p].map(e => ({ ...e, t: e.t + i }))).flat(), n, kind, steady, false, 1)
      if (!w || w.when) return null
      const same = spans.at(-1)
      spans.push({ a, b, w: same && same.w.inside === w.inside && same.w.tail === w.tail ? same.w : w })
    }
    if (spans.length > 8) return null
    a = b
  }
  for (let i = 0; i < spans.length;) {
    const { a, b, w } = spans[i], q = (spans[i + 1]?.a ?? 0) - a, v = `bar % ${P}`
    let n = 1
    while (spans[i + n]?.w === w && spans[i + n].a === a + n * q && spans[i + n].b === b + n * q) n++
    // The same stretch again and again, right up to the end, is one loop with a rest in it.
    const round = n > 1 && P % q === 0 && a % q === 0 && a + n * q === P
    if (round) { out.push({ ...w, when: `${a ? `${v} >= ${a} and ` : ''}bar % ${q} < ${b - a}` }); i += n; continue }
    out.push({ ...w, when: a === 0 && b === P ? '' : a === 0 ? `${v} < ${b}` : b === P ? `${v} >= ${a}` : b === a + 1 ? `${v} == ${a}` : `${v} >= ${a} and ${v} < ${b}` })
    i++
  }
  return out.length && out.length < 5 ? out : null
}
/** Even steps that don't line up with the bar, like 6.1 of them: a loop at an odd speed. */
function even(evs: Ev[], bars: number, kind: Kind): Laid | null {
  if (evs.length < 8) return null
  let gap = Infinity
  for (let i = 1; i < evs.length; i++) { const d = evs[i].t - evs[i - 1].t; if (d > 1e-4) gap = Math.min(gap, d) }
  if (kind !== 'hit') for (const e of evs) gap = Math.min(gap, e.d)
  // Steps per bar, as a short decimal or a simple fraction.
  let rate = '', r = 1 / gap, by = 1
  for (; by <= 64 && !rate; by++) if (Math.abs(r * by - Math.round(r * by * 1000) / 1000) < 1e-5) rate = String(+(r * by).toFixed(3))
  if (!rate || r > 32) return null
  by--; r = Number(rate) / by
  const cells: string[] = Array(Math.floor(bars * r)).fill('')
  for (const e of evs) {
    const i = Math.round(e.t * r), n = kind === 'hit' ? 1 : Math.round(e.d * r)
    if (Math.abs(e.t * r - i) > 1e-3 || (kind !== 'hit' && Math.abs(e.d * r - n) > 1e-3)) return null
    if (i < cells.length) cells[i] = `${e.what}|${n}`
  }
  let len = 1
  while (len <= 64 && !cells.every((c, i) => i < len || c === cells[i - len])) len++
  if (len > 64 || len * 2 > cells.length) return null
  const mine = cells.slice(0, len).flatMap((c, i) => { const [what, n] = c.split('|'); return c ? [{ t: i / len, d: Number(n) / len, what }] : [] })
  if (mine.some(e => e.t + e.d > 1 + 1e-4)) return null
  const speed = r / len, over = by * len
  // There's no saying “slower than that” without changing the notes.
  if (speed < 1 / 64) return null
  return { inside: steps(mine, len, kind), when: '', tail: Math.abs(speed - 1) < 1e-9 ? '' : speed < 1 && near(1 / speed) && 1 / speed <= 64 ? `.slow(${Math.round(1 / speed)})` : speed >= 0.0625 ? `.fast(${rate}${over > 1 ? `/${over}` : ''})` : `.slow(${over}/${rate})` }
}
/** How many lines didn't come round again in the time we listened. */
let unsettled = 0
/** Write it out, listening for longer if that's what it takes to hear it repeat. */
export function writeDown(listen: (bars: number) => Heard[] | null, first: Heard[], random: boolean, soundOf: SoundOf, warn: (s: string) => void): Part[] {
  const go = (heard: Heard[], bars: number): [Part[], Set<string>] => { const said = new Set<string>(); return [writeOut(heard, bars, random, soundOf, s => said.add(s)), said] }
  unsettled = 0
  let [parts, said] = go(first, 128), lost: number = unsettled
  // Long songs take hundreds of bars to come round, so keep doubling until this one does.
  for (let bars = 256, notes = first.length; lost && bars <= 1024 && notes * 2 <= 60000; bars *= 2) {
    const more = listen(bars)
    if (!more) break
    unsettled = 0
    const [longer, why] = go(more, bars)
    // Once more of it repeats, right beats short.
    if (unsettled < lost || size(longer) < size(parts) * 1.2) { parts = longer; said = why; lost = unsettled }
    notes = more.length
  }
  if (lost) said.add('a part that takes very long to repeat (it comes round sooner here)')
  said.forEach(warn)
  return parts
}
function layout(evs: Ev[], bars: number, kind: Kind, steady: boolean, random: boolean, deep = 0, gaps = true): Laid | null {
  const look = (e: Ev, from: number) => `${Math.round((e.t - from) * 480 + 0.01)}:${kind === 'hit' ? '' : Math.round(e.d * 480 + 0.01)}:${e.what}`
  const perBar: string[] = Array.from({ length: bars }, () => '')
  evs = evs.filter(e => e.t < bars - 1e-4)
  for (const e of evs) { const b = fl(e.t + 1e-4); perBar[b] += `${look(e, b)} ` }
  const repeats = (p: number) => perBar.every((x, i) => i < p || x === perBar[i - p])
  let period = 1
  // Two over half: a part that was slid back is heard for two bars less, and still has the same loop.
  const most = (bars + 2) >> 1
  while (period <= most && !repeats(period)) period++
  // Something moved later has a gap at the very start that never comes back.
  let settle = 0
  if (period > 8) { let p = 1; while (p < period && !perBar.every((x, i) => i < p + 2 || x === perBar[i - p])) p++; if (p < period && p <= most / 2) { period = p; settle = Math.ceil(2 / p) * p } }
  // It may be one long loop that rests at some point; if not, all we can do is write out the start.
  const lost = period > most
  if (lost) period = random ? 8 : most * 2
  // A part that comes and goes: write the loop once, and say when it plays.
  let when = '', loop = period, from = settle
  if (gaps && period >= 8 && !settle) for (let p = 1; p <= period / 2 && !when; p++) {
    if (period % p) continue
    const first: (string | undefined)[] = Array(p).fill(undefined), on = perBar.slice(0, period).map(Boolean)
    const a = on.indexOf(true), b = on.lastIndexOf(true) + 1
    if (b - a === period || on.slice(a, b).includes(false)) break
    if (perBar.slice(a, b).every((x, i) => { const k = (i + a) % p; first[k] ??= x; return first[k] === x }) && b - a >= p) {
      const v = `bar % ${period}`
      when = b === a + 1 ? `${v} == ${a}` : a === 0 ? `${v} < ${b}` : b === period ? `${v} >= ${a}` : `${v} >= ${a} and ${v} < ${b}`
      loop = p; from = a % p ? Math.ceil(a / p) * p : a
      if (from + p > b) { when = ''; loop = period; from = 0 }
    }
  }
  if (lost && !random && !when) { loop = 1; while (loop < 64 && !perBar.slice(loop, 64).every((x, i) => x === perBar[i])) loop++ }
  const mine = evs.filter(e => e.t >= from - E && e.t < from + loop - E).map(e => ({ ...e, t: e.t - from }))
  let best: { inside: string; size: number; k: number; rows: string[] } | null = null
  for (let k = 1; k <= loop; k++) {
    if (loop % k) continue
    const windows = Array.from({ length: loop / k }, (_, i) => mine.filter(e => e.t >= i * k - E && e.t < (i + 1) * k - E).map(e => ({ ...e, t: (e.t - i * k) / k, d: e.d / k })))
    // A note may run on past its window only if it fills whole windows after it.
    const rows = windows.map(w => row(w, kind))
    if (rows.some(r => r === null)) continue
    const inside = rows.map(r => r!.text), size = inside.join('').length + (k > 1 ? 4 : 0)
    if (!best || size < best.size * 0.7) best = { inside: written(inside, size), size, k, rows: inside }
    if (rows.every(r => r!.n <= 16)) break
  }
  // Every note the same odd length: put the starts on plain steps and say the length once.
  if (steady && kind === 'tone' && (!best || best.size > 40)) for (let k = 1; k <= loop; k++) {
    const d = mine[0].d / k, n = [1, 2, 3, 4, 6, 8, 12, 16].find(n => mine.every(e => near((e.t / k) * n))), by = d * (n ?? 1)
    if (loop % k || !n || by > 8 || mine.some(e => Math.abs(e.d / k - d) > 1e-4) || (!best && k < d)) continue
    const inside = Array.from({ length: loop / k }, (_, i) => { const cells: string[] = Array(n).fill('.'); for (const e of mine) if (fl(e.t / k + 1e-4) === i) cells[Math.round((e.t / k - i) * n)] = e.what; return cells.every(c => c === '.') ? '.' : cells.join(' ') })
    const size = inside.join('').length + 12
    if (!best || size < best.size * 0.7) return { inside: written(inside, size), when, tail: `${k > 1 ? `.slow(${k})` : ''}${Math.abs(by - 1) > 1e-3 ? `.length(${show(by)})` : ''}` }
    break
  }
  // One note a bar, always in the same rhythm: say the rhythm once.
  if (best && kind === 'tone' && best.size > 40) {
    const { k } = best, windows = Array.from({ length: loop / k }, (_, i) => mine.filter(e => e.t >= i * k - E && e.t < (i + 1) * k - E).map(e => ({ ...e, t: (e.t - i * k) / k, d: e.d / k })))
    const whats = windows.map(w => [...new Set(w.map(e => e.what))]), beats = new Set(windows.filter(w => w.length).map(w => row(w.map(e => ({ ...e, what: 'x' })), 'held')?.text))
    if (whats.every(w => w.length < 2) && beats.size === 1 && windows.some(w => w.length > 2)) {
      const rows = whats.map(w => w[0] ?? '.'), inside = written(rows, rows.join('').length), tail = `.rhythm[${[...beats][0]}]`
      if (inside.length + tail.length < best.size * 0.7) return { inside, when, tail: `${tail}${k > 1 ? `.slow(${k})` : ''}` }
    }
  }
  // The same riff on different roots: say it once, and where it moves to.
  if (best && kind === 'tone' && best.size > 60 && deep < 1) for (let w = 1; w < loop; w++) {
    if (loop % w) continue
    const lows = Array.from({ length: loop / w }, () => null as number | null), shapes = new Set<string>()
    const at = mine.map(e => ({ e, i: fl(e.t / w + 1e-6), notes: e.what.split('+').map(x => midi(x)) }))
    if (at.some(x => x.notes.includes(null))) break
    for (const { i, notes } of at) lows[i] ??= notes[0]
    const key = (i: number) => at.filter(x => x.i === i).map(({ e, notes }) => `${Math.round((e.t - i * w) * 480 + 0.01)}:${Math.round(e.d * 480 + 0.01)}:${notes.map(n => n! - lows[i]!)}`).join(' ')
    for (let i = 0; i < lows.length && shapes.size < 2; i++) if (lows[i] !== null) shapes.add(key(i))
    if (shapes.size !== 1 || at.filter(x => x.i === at[0].i).length < 2) continue
    const home = at[0].i, up = setting(lows.flatMap((x, i) => (x === null ? [] : Array.from({ length: w }, (_, b) => ({ t: i * w + b, x: x - lows[home]! })))).flatMap(e => Array.from({ length: Math.floor(64 / loop) || 1 }, (_, r) => ({ ...e, t: e.t + r * loop }))))
    if (!up || lows.includes(null)) continue
    const riff = at.filter(x => x.i === home).map(x => ({ ...x.e, t: x.e.t - home * w })), one = layout(Array.from({ length: Math.ceil(16 / w) + 1 }, (_, r) => riff.map(e => ({ ...e, t: e.t + r * w }))).flat(), w * (Math.ceil(16 / w) + 1), kind, steady, false, 1)
    if (one && !(one.when && when) && one.inside.length + up.length + 6 < best.size * 0.75) return { ...one, when: one.when || when, tail: `${one.tail}${up === '0' ? '' : `.up(${up})`}` }
  }
  // Notes that ring on past the bars they start in need the whole loop.
  if (!best && when) return layout(evs, bars, kind, steady, random, deep, false)
  return best && { inside: best.inside, when, sections: sections(best.rows, best.k), tail: best.k > 1 ? `.slow(${best.k})` : '' }
}
/** % for the bar before, %5 for five more of it. */
export const again = (xs: string[]) => {
  const out: string[] = []
  for (let i = 0; i < xs.length;) {
    let n = 1
    while (i + n < xs.length && xs[i + n] === xs[i]) n++
    // One % says at most 64 bars, so a longer run takes several.
    const counts = Array.from({ length: Math.ceil((n - 1) / 64) }, (_, k) => Math.min(64, n - 1 - 64 * k))
    out.push(xs[i], ...(n > 3 || (n > 2 && xs[i].length > 3) ? counts.map(c => (c > 1 ? `%${c}` : '%')) : Array(n - 1).fill(xs[i].length > 3 ? '%' : xs[i])))
    i += n
  }
  return out
}
const written = (xs: string[], size: number) => ((xs.length > 4 && size > 60) || (xs.length > 1 && size > 84) ? lines(xs) : again(xs).join(' | '))
export function lines(all: string[]): string {
  const xs = again(all), out: string[] = [], per = xs.some(x => x.length > 40) ? 1 : xs.some(x => x.length > 18) ? 2 : 4
  if (per > 1) for (let i = 0; i < xs.length; i += per) out.push(xs.slice(i, i + per).join(' | '))
  // Long and short bars together: as many to a line as fit.
  else for (const x of xs) { if (out.length && out.at(-1)!.length + x.length < 72) out[out.length - 1] += ` | ${x}`; else out.push(x) }
  return `\n  ${out.join(' |\n  ')}\n`
}
/** A long loop made of a few parts that keep coming back. */
function sections(rows: string[], k: number): Laid['sections'] {
  if (rows.length < 8 || rows.join('').length < 160) return
  for (const n of [16, 8, 4]) {
    if (rows.length % n || rows.length / n < 2) continue
    const each = Array.from({ length: rows.length / n }, (_, i) => rows.slice(i * n, i * n + n)).map(x => (x.every(r => r === '.') ? '.' : written(x, x.join('').length)))
    if (new Set(each).size <= each.length / 2 || (new Set(each).size < each.length && n >= 8)) return { each, bars: rows.length * k }
  }
}
/** One bar, as steps. Fine detail nests inside its own beat. */
function row(evs: Ev[], kind: Kind): { text: string; n: number } | null {
  if (!evs.length) return { text: '.', n: 1 }
  if (kind !== 'hit' && evs.some(e => e.t + e.d > 1 + 1e-4)) return null
  const fits = (n: number) => evs.every(e => near(e.t * n) && (kind === 'hit' || near(e.d * n)))
  const n = kind === 'hit' && fits(16) ? 16 : GRIDS.find(fits)
  if (!n) return null
  if (n > 8 && kind === 'tone' || n > 16) for (const g of [4, 3, 2]) {
    if (n % g || n / g < 2) continue
    const parts = Array.from({ length: g }, (_, i) => evs.filter(e => fl(e.t * g + 1e-4) === i).map(e => ({ ...e, t: Math.max(0, e.t * g - i), d: e.d * g })))
    if (parts.some(p => p.some(e => kind !== 'hit' && e.t + e.d > 1 + 1e-3))) continue
    const rows = parts.map(p => row(p, kind))
    if (rows.every(r => r)) { const text = rows.map(r => (r!.n === 1 ? r!.text : `[${r!.text}]`)).join(' '); if (n > 16 || text.length < 40) return { text, n: Math.max(...rows.map(r => r!.n)) } }
  }
  return { text: steps(evs, n, kind), n }
}
function steps(evs: Ev[], n: number, kind: Kind): string {
  const cells: string[] = Array(n).fill('.')
  for (const e of evs) { const i = Math.round(e.t * n), k = kind === 'hit' ? 1 : Math.max(1, Math.round(e.d * n)); cells[i] = e.what; for (let j = 1; j < k && i + j < n; j++) cells[i + j] = '' ; cells[i] += '_'.repeat(Math.min(k, n - i) - 1) }
  return cells.filter(Boolean).join(kind === 'tone' ? ' ' : '')
}
