// What a Strudel program plays. The importer translates the text; this works out
// the actual notes, so the translation can be checked and, where there is no
// tidy way to say something, written out note by note.
//
// A pattern is a function from a stretch of time to the events in it. An event
// keeps its whole length and the part of it that was asked for, so slicing a
// pattern never invents a new start.
import { mod, noteName, parseChord, SCALES } from './lang/theory.ts'
import type { JS, Mini } from './strudel.ts'

export type V = {
  /** A plain value, before note(), n() or s() says what it means. */
  x?: number | string
  /** Which eighth of a drum break, from 1. */
  slice?: number
  /** The recording is sped up or slowed down to last this many bars. */
  bars?: number
  note?: number; n?: number; s?: string; chord?: string; up?: number
  gain?: number; vel?: number; clip?: number; chance?: number
  /** It stays loud after the first moment, so .decay(…) doesn't silence it. */
  held?: boolean
  scale?: { root: number; steps: number[] }
  /** Comes from smooth noise, so a small amount added to a pitch is only a wobble. */
  soft?: true
  /** One of several in “a | b”, where only one plays. */
  pick?: true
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
const stack = (ps: Pat[]) => new Pat((b, e) => ps.flatMap(p => p.q(b, e)))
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
  b.q(h.b, h.e).flatMap(r => { const at = r.loose ? { pb: h.pb, pe: h.pe } : overlap(h, r), v = at && f(h.v, r.v); return v ? [{ ...h, ...at, v }] : [] })))
/** Let one pattern choose, from moment to moment, which other pattern is heard. */
const join = (by: Pat, f: (v: V) => Pat) => new Pat((qb, qe) => by.q(qb, qe).flatMap(o => f(o.v).q(o.pb, o.pe)))

const yes = (v: V) => !(v.x === 0 || v.x === 'false' || v.x === 'f' || v.x === '~' || v.x === '-')
const struct = (p: Pat, m: Pat) => new Pat((qb, qe) => m.q(qb, qe).filter(h => yes(h.v)).flatMap(h =>
  p.q(h.b, h.e).flatMap(r => { const at = r.loose ? { pb: h.pb, pe: h.pe } : overlap(h, r); return at ? [{ b: h.b, e: h.e, ...at, v: r.v }] : [] })))
const rev = (p: Pat): Pat => cycles((c, b, e) => { const f = (t: number) => 2 * c + 1 - t; return p.q(f(e), f(b)).map(h => ({ ...h, b: f(h.e), e: f(h.b), pb: f(h.pe), pe: f(h.pb) })) })
const split = (p: Pat, n: number) => new Pat((qb, qe) => p.q(qb, qe).flatMap(h => {
  const w = (h.e - h.b) / n
  return Array.from({ length: n }, (_, i) => ({ ...h, b: h.b + i * w, e: h.b + (i + 1) * w })).flatMap(x => { const pb = Math.max(x.b, h.pb), pe = Math.min(x.e, h.pe); return pe - pb > E ? [{ ...x, pb, pe }] : [] })
}))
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
type Val = Pat | number | string | Fn | Val[] | null

export type Helper = {
  warn: (s: string) => void
  mini: (s: string) => Mini
  vars: Map<string, JS>
  /** A recording that can be cut up and stretched. */
  loose: (sound: string) => boolean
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
    switch (e.k) {
      case 'num': return e.x
      case 'str': return e.raw ? e.s : this.mini(this.h.mini(e.s), arg)
      case 'arr': return e.items.map(go)
      case 'fn': return (...a) => this.run(e.body, new Map([...env, ...e.params.map((p, i): [string, Val] => [p, a[i] ?? null])]), arg)
      case 'bin': {
        const a = go(e.a), b = go(e.b)
        if (typeof a === 'number' && typeof b === 'number') return e.op === '+' ? a + b : e.op === '-' ? a - b : e.op === '*' ? a * b : e.op === '%' ? a % b : a / b
        throw new Error('arithmetic on patterns')
      }
      case 'id': {
        if (env.has(e.name)) return env.get(e.name) ?? null
        const v = this.h.vars.get(e.name)
        if (v) return this.run(v, new Map(), arg)
        if (e.name === 'silence' || e.name === 'undefined') return silence
        if (SIGNALS[e.name]) { if (e.name === 'rand') this.random = true; if (/rand|perlin/.test(e.name)) this.h.warn('random values (one fixed roll of them)'); return signal(SIGNALS[e.name], e.name === 'perlin' || undefined) }
        if (e.name === 'r') return silence
        if (/^[a-g][bs]?\d$/.test(e.name)) return pure(plain(e.name))
        return (...a) => { const p = a.at(-1); if (!(p instanceof Pat)) throw new Error(e.name); return this.method(p, e.name, a.slice(0, -1), []) }
      }
      case 'none': case 'obj': return null
      case 'dot': if (e.on.k === 'id' && e.on.name === 'Math') { const f = (Math as unknown as Record<string, unknown>)[e.name]; return typeof f === 'function' ? (...a) => (f as (...n: unknown[]) => number)(...a) : (f as number) } return go({ k: 'call', f: e, args: [] })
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
      if (f.name === 'pick' && on instanceof Pat) return this.call('pick', [on, ...args.map(go)]) ?? null
      if (typeof on === 'function') return (...a) => { const p = (on as Fn)(...a); return this.method(this.pat(p), f.name, this.args(f.name, args, env), args) }
      return this.method(this.pat(on), f.name, this.args(f.name, args, env), args)
    }
    if (f.k === 'id' && !env.has(f.name) && !this.h.vars.has(f.name)) {
      const made = this.call(f.name, /^(s|sound|note|n|chord|freq|stack|cat|slowcat|seq|sequence|fastcat|layer|polyrhythm|pr|timeCat|timecat|stepcat|arrange|pick|run|irand|mini|m|reify|pure|polymeter|pm|chooseCycles|randcat)$/.test(f.name) ? args.map(go) : [])
      if (made !== undefined) return made
      // fast(2) on its own is a function waiting for a pattern.
      return p => { if (!(p instanceof Pat)) throw new Error(f.name); return this.method(p, f.name, this.args(f.name, args, env), args) }
    }
    const g = go(f)
    if (typeof g !== 'function') throw new Error('not a function')
    return g(...args.map(go))
  }
  private args(name: string, args: JS[], env: Map<string, Val>): Val[] {
    if (/^(stack|layer|superimpose|apply|off|jux|juxBy|echoWith|stutWith|every|firstOf|lastOf|when|sometimes\w*|some\w*|often|rarely|always|never|almost\w+|within|inside|outside|chunk\w*)$/.test(name)) return args.map(a => this.run(a, env, a.k === 'str' && name !== 'stack'))
    return args.map(a => { try { return this.run(a, env, true) } catch { return null } })
  }

  call(name: string, a: Val[]): Val | undefined {
    const ps = () => a.map(x => this.pat(x))
    switch (name) {
      case 's': case 'sound': case 'note': case 'n': case 'chord': case 'freq': return a.length ? as(a.length > 1 ? fastcat(ps()) : this.pat(a[0]), name) : undefined
      case 'stack': case 'polyrhythm': case 'pr': case 'polymeter': case 'pm': return stack(ps())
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
      case 'pick': {
        const [by, list] = Array.isArray(a[0]) ? [a[1], a[0]] : [a[0], a[1]]
        if (!Array.isArray(list)) throw new Error('pick')
        return join(this.pat(by), v => this.pat(list[Math.min(list.length - 1, Math.max(0, Math.round(amount(v))))]))
      }
    }
    return undefined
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
      case 's': case 'sound': case 'note': case 'n': case 'chord': case 'freq': return a.length && a[0] !== null ? both(p, as(this.pat(a[0]), name), (x, y) => { const { x: _, fx, ...rest } = y; const { x: _x, ...old } = x; return { ...old, ...rest, fx: { ...x.fx, ...fx } } }) : as(p, name)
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
        const s = parseScale(String(v.x))
        if (!s) { this.h.warn(`the scale “${v.x}”`); return p }
        return p.map(v => {
          const step = (x: number | string) => { const m = /^(-?\d+(?:\.\d+)?)([#sbf]*)$/.exec(String(x)); return m ? inScale(s, Math.ceil(Number(m[1]) - 1e-6)) + [...m[2]].reduce((n, c) => n + (/[#s]/.test(c) ? 1 : -1), 0) : null }
          if (isPlain(v)) { const n = v.scale ? null : step(v.x!); return { ...v, x: n ?? midi(v.x) ?? v.x, scale: s } }
          if (v.n !== undefined) { const { n, ...rest } = v; return { ...rest, note: inScale(s, Math.ceil(n - 1e-6)), scale: s } }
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
      case 'fit': return p.map((v, h) => (this.h.loose(v.s ?? '') ? { ...v, bars: +(h.e - h.b).toFixed(4) } : v))
      case 'loopAt': if (this.h.loose(p.q(0, 1)[0]?.v.s ?? '')) return each(0, n => fast(p, 1 / n).map(v => ({ ...v, bars: n })))
        return /break|amen/.test(p.q(0, 1)[0]?.v.s ?? '') ? p : each(0, n => fast(p, 1 / n))
      case 'as': { const names = String(by(0).q(0, 1)[0]?.v.x ?? '').split(':'); return p.map(v => String(v.x ?? '').split(':').reduce((o, bit, i) => { const x = isNaN(Number(bit)) ? bit : Number(bit), k = names[i]; return k === 'clip' || k === 'gain' ? { ...o, [k]: Number(x) } : /^(s|note|n|freq)$/.test(k ?? '') ? { ...o, ...as1({ x, fx: {} }, k), fx: o.fx } : o }, { fx: v.fx } as V)) }
      case 'hush': return silence
      case 'pan': if (typeof a[0] === 'function') return p; break
      case 'decay': case 'dec': return both(p, by(0), (x, y) => { const s = Math.max(0.01, amount(y)); return x.held ? x : { ...x, fx: { ...x.fx, decay: `.decay(${+s.toFixed(3)})` } } })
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
      case 'arpWith': case 'chop': case 'striate': this.h.warn(`.${name}(…) (cutting up samples)`); return p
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
      const p = as(top, 'note')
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
    case 'n': return typeof x === 'number' ? { ...rest, n: x } : midi(x) !== null && v.scale ? { ...rest, note: midi(x)! } : { ...rest, n: parseInt(String(x), 10) || 0 }
    case 'freq': return { ...rest, note: 69 + 12 * Math.log2(Math.max(1, Number(x) || 440) / 440) }
    case 'chord': return { ...rest, chord: String(x) }
    default: { const n = midi(x); return n === null ? { ...rest, note: Number.isNaN(Number(x)) ? undefined : Number(x) } : { ...rest, note: n } }
  }
}
const as = (p: Pat, name: string) => p.map(v => as1(v, name))

// ───────── writing it out ─────────

type Ev = { t: number; d: number; what: string }
export type Part = { sound: string; inside: string; tail: string; when: string }
const near = (x: number) => Math.abs(x - Math.round(x)) < 2e-4
const show = (x: number) => String(+x.toFixed(4))
const GRIDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 15, 16, 18, 20, 21, 24, 28, 30, 32, 36, 40, 42, 48, 60, 64, 72, 80, 96]

export type Kind = 'hit' | 'held' | 'tone'
export type SoundOf = (v: V) => { to: string; kind: Kind; known: boolean }
/** “bd:3”, or n(3) with s("bd"). */
export const nameOf = (v: V) => { const s = v.s ?? 'triangle'; return s.includes(':') ? s.split(':').slice(0, 2).join(':') : v.n ? `${s}:${Math.round(v.n)}` : s }
/** Turn notes into lines: same sound, same settings, nothing overlapping. */
export function writeOut(heard: Heard[], bars: number, random: boolean, soundOf: SoundOf, warn: (s: string) => void): Part[] {
  type Full = { ev: Ev; bend: number; clip: number; gain: number }
  const by = new Map<string, { sound: string; kind: Kind; tail: string[]; evs: Full[] }>()
  // A chance that keeps drifting would need a line for every value, so use quarters.
  const drifting = new Set(heard.map(h => (h.v.chance ?? 1).toFixed(2))).size > 4
  for (const { t, d, v } of heard) {
    const { to, kind, known } = soundOf(v)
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
    const chance = drifting ? Math.max(0.25, Math.round((v.chance ?? 1) * 4) / 4) : v.chance ?? 1, tail = [...Object.values(v.fx), ...(chance < 0.999 ? [`.chance(${show(+chance.toFixed(2))})`] : [])], id = `${to}|${tail.join()}|${bend}|${v.s?.includes('_808') ?? ''}`
    if (!by.has(id)) by.set(id, { sound: to, kind, tail: [...(bend ? [`.up(${show(bend)})`] : []), ...tail], evs: [] })
    by.get(id)!.evs.push({ ev: { t, d, what }, bend, clip: kind === 'hit' ? 1 : v.clip ?? 1, gain: Math.min(2, +((v.gain ?? 1) * (v.vel ?? 1)).toFixed(3)) })
  }
  const out: Part[] = []
  for (const g of by.values()) for (const [clip, evs] of splitBy(g.evs, 'clip', warn)) for (const { evs: part, vol } of levels(evs)) {
    const tail = [...g.tail, ...(clip !== 1 ? [`.length(${show(Math.min(8, Math.max(0.05, clip)))})`] : []), ...(vol && !g.tail.some(t => t.startsWith('.vol')) ? [vol] : [])].join('')
    for (const lane of lanes(part.map(p => p.ev), g.kind)) for (const w of offsets(lane, bars, g.kind, clip === 1, random, warn)) out.push({ sound: g.sound, inside: w.inside, tail: `${w.tail}${tail}`, when: w.when })
  }
  return out
}
function splitBy<T extends { ev: Ev }, K extends keyof T>(evs: T[], k: K, warn: (s: string) => void): [number, T[]][] {
  const m = new Map<number, T[]>()
  for (const e of evs) { const key = +Number(e[k]).toFixed(2); m.set(key, [...(m.get(key) ?? []), e]) }
  if (m.size <= 8) return [...m]
  warn('note lengths that keep changing (used the average)')
  return [[+(evs.reduce((n, e) => n + Number(e[k]), 0) / evs.length).toFixed(2), evs]]
}
/** Loudness as one .vol(…): the same for all, a list across the bar, or by turns. Otherwise, separate lines. */
function levels<T extends { ev: Ev; gain: number }>(evs: T[]): { evs: T[]; vol: string }[] {
  const all = [...new Set(evs.map(e => e.gain))]
  if (all.length === 1) return [{ evs, vol: all[0] === 1 ? '' : `.vol(${show(all[0])})` }]
  const list = (n: number, slot: (t: number) => number) => {
    const xs: (number | undefined)[] = Array(n).fill(undefined)
    for (const e of evs) { const i = slot(e.ev.t); if (xs[i] !== undefined && xs[i] !== e.gain) return null; xs[i] = e.gain }
    let last = xs.find(x => x !== undefined)!
    return xs.map(x => show((last = x ?? last))).join(', ')
  }
  for (const n of [2, 3, 4, 6, 8, 12, 16]) { const xs = list(n, t => fl((t - fl(t)) * n)); if (xs) return [{ evs, vol: `.vol(${xs})` }] }
  for (const n of [2, 3, 4, 8]) { const xs = list(n, t => mod(fl(t), n)); if (xs) return [{ evs, vol: `.vol(turn(${xs}))` }] }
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
function offsets(evs: Ev[], bars: number, kind: Kind, steady: boolean, random: boolean, warn: (s: string) => void): { inside: string; when: string; tail: string }[] {
  const got = layout(evs, bars, kind, steady, random)
  if (got) return [got]
  const m = new Map<number, Ev[]>()
  for (const e of evs) { const r = mod(Math.round(mod(e.t * 96, 1) * 200), 200); m.set(r, [...(m.get(r) ?? []), e]) }
  return [...m.values()].flatMap(part => {
    const by = mod(part[0].t, 1), moved = part.map(e => ({ ...e, t: e.t - by })), w = part.length === evs.length && by === 0 ? null : layout(moved, bars - 2, kind, steady, random)
    if (w) return [{ ...w, tail: `${w.tail}${by > 1e-4 ? `.shift(${show(by)})` : ''}` }]
    warn('some very uneven timing (rounded to the nearest 1/48)')
    const round = (x: number) => Math.round(x * 48) / 48, seen = new Map(part.map(e => [round(e.t), { ...e, t: round(e.t), d: Math.max(1 / 48, round(e.d)) }])), flat = [...seen.values()]
    flat.forEach((e, i) => { if (flat[i + 1]) e.d = Math.min(e.d, flat[i + 1].t - e.t) })
    const r = layout(flat, bars, kind, steady, random) ?? layout(flat.map(e => ({ ...e, d: Math.min(e.d, Math.ceil(e.t + 1e-6) - e.t) })), bars, kind, steady, random)
    return r ? [r] : []
  })
}

function layout(evs: Ev[], bars: number, kind: Kind, steady: boolean, random: boolean): { inside: string; when: string; tail: string } | null {
  const look = (e: Ev, from: number) => `${Math.round((e.t - from) * 480)}:${kind === 'hit' ? '' : Math.round(e.d * 480)}:${e.what}`
  const perBar: string[] = Array.from({ length: bars }, () => '')
  evs = evs.filter(e => e.t < bars - 1e-4)
  for (const e of evs) { const b = fl(e.t + 1e-4); perBar[b] += `${look(e, b)} ` }
  const repeats = (p: number) => perBar.every((x, i) => i < p || x === perBar[i - p])
  let period = 1
  while (period < bars / 2 && !repeats(period)) period++
  if (random && period >= bars / 2) period = 8
  // A part that comes and goes: write the loop once, and say when it plays.
  let when = '', loop = period, from = 0
  if (period >= 8) for (let p = 1; p <= period / 2 && !when; p++) {
    if (period % p) continue
    const first: (string | undefined)[] = Array(p).fill(undefined), on = perBar.slice(0, period).map(Boolean)
    const a = on.indexOf(true), b = on.lastIndexOf(true) + 1
    if (b - a === period || on.slice(a, b).includes(false)) break
    if (perBar.slice(a, b).every((x, i) => { const k = (i + a) % p; first[k] ??= x; return first[k] === x }) && b - a >= p) {
      const v = `bar % ${period}`
      when = a === 0 ? `${v} < ${b}` : b === period ? `${v} >= ${a}` : `${v} >= ${a} and ${v} < ${b}`
      loop = p; from = a % p ? Math.ceil(a / p) * p : a
      if (from + p > b) { when = ''; loop = period; from = 0 }
    }
  }
  const mine = evs.filter(e => e.t >= from - E && e.t < from + loop - E).map(e => ({ ...e, t: e.t - from }))
  let best: { inside: string; size: number; k: number } | null = null
  for (let k = 1; k <= loop; k++) {
    if (loop % k) continue
    const windows = Array.from({ length: loop / k }, (_, i) => mine.filter(e => e.t >= i * k - E && e.t < (i + 1) * k - E).map(e => ({ ...e, t: (e.t - i * k) / k, d: e.d / k })))
    // A note may run on past its window only if it fills whole windows after it.
    const rows = windows.map(w => row(w, kind))
    if (rows.some(r => r === null)) continue
    const inside = rows.map(r => r!.text), size = inside.join('').length + (k > 1 ? 4 : 0)
    if (!best || size < best.size * 0.7) best = { inside: rows.length > 4 && size > 60 ? lines(inside) : inside.join(' | '), size, k }
    if (rows.every(r => r!.n <= 16)) break
  }
  // Every note the same odd length: put the starts on plain steps and say the length once.
  if (steady && kind === 'tone' && (!best || best.size > 40)) for (let k = 1; k <= loop; k++) {
    const d = mine[0].d / k, n = [1, 2, 3, 4, 6, 8, 12, 16].find(n => mine.every(e => near((e.t / k) * n))), by = d * (n ?? 1)
    if (loop % k || !n || by > 8 || mine.some(e => Math.abs(e.d / k - d) > 1e-4) || (!best && k < d)) continue
    const inside = Array.from({ length: loop / k }, (_, i) => { const cells: string[] = Array(n).fill('.'); for (const e of mine) if (fl(e.t / k + 1e-4) === i) cells[Math.round((e.t / k - i) * n)] = e.what; return cells.every(c => c === '.') ? '.' : cells.join(' ') })
    const size = inside.join('').length + 12
    if (!best || size < best.size * 0.7) return { inside: inside.length > 4 && size > 60 ? lines(inside) : inside.join(' | '), when, tail: `${k > 1 ? `.slow(${k})` : ''}${Math.abs(by - 1) > 1e-3 ? `.length(${show(by)})` : ''}` }
    break
  }
  return best && { inside: best.inside, when, tail: best.k > 1 ? `.slow(${best.k})` : '' }
}
function lines(xs: string[]): string {
  const out: string[] = [], per = xs.some(x => x.length > 40) ? 1 : xs.some(x => x.length > 18) ? 2 : 4
  for (let i = 0; i < xs.length; i += per) out.push(xs.slice(i, i + per).join(' | '))
  return `\n  ${out.join(' |\n  ')}\n`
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
  const cells: string[] = Array(n).fill('.')
  for (const e of evs) { const i = Math.round(e.t * n), k = kind === 'hit' ? 1 : Math.max(1, Math.round(e.d * n)); cells[i] = e.what; for (let j = 1; j < k && i + j < n; j++) cells[i + j] = '' ; cells[i] += '_'.repeat(Math.min(k, n - i) - 1) }
  const kept = cells.filter(Boolean)
  return { text: kept.join(kind === 'tone' ? ' ' : ''), n }
}
