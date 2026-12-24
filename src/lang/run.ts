// Running a program. The whole thing is evaluated afresh for each bar with
// `bar` set, and whatever sounds it produces are what that bar plays. There is
// no hidden state, so any bar can be looked at ahead of time or jumped to.
import { CLASSIC, DIALS, inCode, LIMITS, PRESETS, rootOf, type Colours } from './colours.ts'
import { Oops, type Ast, type Expr, type Param as FnParam, type Problem, type Scene, type Stmt } from './ast.ts'
import { dice } from './dice.ts'
import { Parser } from './parse.ts'
import { rand, refill, speed, spend, TooMuch, toPat, type Cut, type Ev, type Node, type Pat, type Src, type Val } from './pattern.ts'
import { parseSteps } from './steps.ts'
import { degreeToMidi, diatonic, keyFromChord, mod, near, parseKey, voice, type Chord, type Key } from './theory.ts'
import { ARPS, closest, FUNCS, KEYWORDS, KITS, MODS, SETTINGS, SOUNDS, VALUES, VOWELS, type Sound } from './words.ts'

// ───────── what comes out ─────────

/** A setting is a number, a word, or something that keeps moving during the note. */
export type Moving = (bar: number) => number
export type Param = number | string | Moving
export type Note = {
  track: string
  sound: string
  /** Start and length in bars, on the song's timeline. */
  t: number
  d: number
  midi: number | null
  slice: number
  /** The part of the recording to play, if not all of it. */
  cut?: Cut
  vel: number
  p: Record<string, Param>
  src: Src[]
  /** The [ ] this came from, if any. */
  lit: number
}
/** One place in the code that makes a sound. */
export type Track = { id: string; sound: string; src: Src; muted: boolean; mute: boolean; solo: boolean; uses: Set<string>; /** What it plays before swing, chords and effects, and which of the pattern's bars this is. */ pat: Pat | null; at: number; moves: { word: string; vals: Arg[] }[] }
export type Bar = {
  notes: Note[]
  tracks: Track[]
  chords: { t: number; chord: Chord }[]
  key: Key
  tempo: number
  beats: number
  /** The song's own choice of background, if it makes one. */
  colours?: Colours
  /** Length in seconds. */
  seconds: number
  scene: string
  sceneStart: boolean
  mix: Record<string, number | Moving>
  mixSrc: Src
  /** Settings that move, so the editor can draw them next to the code. */
  movers: { src: Src; f: Moving }[]
  problems: Problem[]
}

// ───────── values ─────────

type Sig = { k: 'sig'; f: Moving }
type Layer = {
  id: string
  sound: string
  src: Src
  lit: number
  pat: Pat | null
  params: { word: string; vals: Arg[]; srcs: Src[] }[]
  mute: boolean
  solo: boolean
}
type Arg = number | string | Moving
type Voice = { k: 'voice'; layers: Layer[] }
type Fn = { k: 'fn'; name: string; params: FnParam[]; body: Expr; scope: Scope }
type Effect = { k: 'effect'; run: (v: Value) => Value }
type Value =
  | { k: 'num'; x: number }
  | { k: 'bool'; b: boolean }
  | { k: 'word'; w: string }
  | { k: 'range'; a: number; b: number; last: boolean }
  | Sig
  | { k: 'pat'; pat: Pat; src: Src; lit: number; node?: Node }
  | { k: 'dice'; seed: number; busy: number; src: Src }
  | { k: 'sound'; name: string }
  | { k: 'key'; key: Key }
  | { k: 'colours'; colours: Colours }
  | { k: 'tuple'; items: Value[] }
  | { k: 'mouse' } | { k: 'mix' }
  | Voice | Fn | Effect | { k: 'func'; name: string }
  | { k: 'none' }

const none: Value = { k: 'none' }
const num = (x: number): Value => ({ k: 'num', x })
const KIND: Record<Value['k'], string> = {
  num: 'a number', bool: 'true or false', word: 'a word', range: 'a range', sig: 'a moving value', pat: 'a pattern', dice: 'a pattern',
  sound: 'a sound', key: 'a key', colours: 'some colours', tuple: 'a list', mouse: 'the mouse', mix: 'the mix', voice: 'something playing', fn: 'a function',
  effect: 'an effect', func: 'a function', none: 'nothing',
}

class Scope {
  vars = new Map<string, Value>()
  up: Scope | null
  constructor(up: Scope | null = null) { this.up = up }
  find(name: string): Scope | null { return this.vars.has(name) ? this : this.up?.find(name) ?? null }
  get(name: string) { return this.find(name)?.vars.get(name) }
  names(): string[] { return [...this.vars.keys(), ...(this.up?.names() ?? [])] }
}
class Return { value: Value; constructor(v: Value) { this.value = v } }

/** Where the pointer is, 0–1. The page keeps this up to date. */
export const mouse = { x: 0.5, y: 0.5 }

const STEP_LIMIT = 60000

// ───────── one bar ─────────

class Run {
  prog: Program
  bar: number
  scene: Scene | null
  steps = 0
  depth = 0
  mix: Record<string, number | Moving> = {}
  mixSrc: Src = [0, 0]
  problems: Problem[] = []
  movers: { src: Src; f: Moving }[] = []
  counts = new Map<string, number>()
  globals = new Scope()

  constructor(prog: Program, bar: number, scene: Scene | null) { this.prog = prog; this.bar = bar; this.scene = scene }

  tick(src: Src) {
    if (++this.steps > STEP_LIMIT) throw new Oops('This does too much work for one bar. Is a loop or function going round forever?', src)
  }

  /** A block is worth everything it plays, or its last value if it plays nothing. */
  block(body: Stmt[], scope: Scope, resilient = false): Value {
    const played: Layer[] = []
    let last: Value = none
    const fns = body.filter(s => s.k === 'fn')
    for (const s of fns) scope.vars.set(s.name, { k: 'fn', name: s.name, params: s.params, body: s.body, scope })
    for (const s of body) {
      try {
        last = none
        if (s.k === 'expr') {
          const v = this.eval(s.e, scope)
          if (v.k === 'voice') {
            const bare = v.layers.find(l => !l.pat)
            if (bare && resilient) throw new Oops(`This ${bare.sound} has no steps yet. Give it some, like ${bare.sound}[${this.prog.sounds[bare.sound]?.kind === 'drum' ? 'x...' : '1.3.'}].`, s.src)
            played.push(...v.layers)
          } else if (v.k === 'sound' && resilient) throw new Oops(`This ${v.name} has no steps yet. Give it some, like ${v.name}[${this.prog.sounds[v.name].kind === 'drum' ? 'x...' : '1.3.'}].`, s.src)
          else if (v.k === 'sound') played.push(...this.play(v.name, null, s.src, s.e.id).layers)
          else {
            const final = s === body.at(-1)
            if (v.k === 'pat' || v.k === 'dice') { if (!final || resilient) throw new Oops('This pattern isn’t connected to a sound. Put one in front of it, like bass[1.5.].', s.src) }
            else if (v.k === 'fn' || v.k === 'func') { if (!final || resilient) throw new Oops('This needs ( ) or [ ] after it to do anything.', s.src) }
            last = v
          }
        } else if (s.k === 'set') this.set(s, scope)
        else if (s.k === 'return') throw new Return(s.e ? this.eval(s.e, scope) : { k: 'voice', layers: played })
      } catch (e) {
        if (!(e instanceof Oops) || !resilient) throw e
        this.problems.push({ msg: e.message, src: e.src, fix: e.fix })
      }
    }
    return played.length || last.k === 'none' ? { k: 'voice', layers: played } : last
  }

  set(s: Extract<Stmt, { k: 'set' }>, scope: Scope) {
    if (SETTINGS[s.name]) {
      this.globals.vars.set(s.name, this.setting(s.name, s.e, scope))
      return
    }
    if (!scope.find(s.name) && this.prog.source.match(new RegExp(`\\b${s.name}\\b`, 'g'))?.length === 1) {
      // Set but never used, and it looks like a setting: say so instead of ignoring it.
      const meant = closest(s.name, Object.keys(SETTINGS))
      if (meant) throw new Oops(`Nothing uses “${s.name}”. Did you mean “${meant}”?`, s.nameSrc, meant)
    }
    const v = this.eval(s.e, scope)
    if (v.k === 'none') throw new Oops('This has no value to remember.', s.e.src)
    const home = s.fresh ? scope : scope.find(s.name) ?? scope
    home.vars.set(s.name, v)
  }

  setting(name: string, e: Expr, scope: Scope): Value {
    if (name === 'kit') return { k: 'word', w: this.oneOf(e, KITS, scope) }
    if (name === 'key') {
      if (e.k !== 'key') { const v = this.eval(e, scope); if (v.k === 'key') return v }
      const key = e.k === 'key' ? parseKey(e.text) : null
      if (!key) throw new Oops('A key looks like “A minor” or “F# dorian”.', e.src)
      return { k: 'key', key }
    }
    if (name === 'colours') return { k: 'colours', colours: this.colours(e, scope) }
    let v = this.eval(e, scope)
    // A tempo can move, one step a bar: tempo = 100..140 over 8
    if (name === 'tempo' && v.k === 'sig') v = num(v.f(this.bar))
    if (name === 'chords') {
      if (v.k !== 'pat') throw new Oops('Chords go in brackets: chords = [Am | F | C | G]', e.src)
      return v
    }
    const [lo, hi] = name === 'tempo' ? [20, 1000] : name === 'beats' ? [1, 16] : [0, 0.7]
    if (v.k !== 'num' || !(v.x >= lo && v.x <= hi)) throw new Oops(`${name} wants a number from ${lo} to ${hi}.`, e.src)
    return v
  }

  /** colours = ocean.spread(0.5).A(300), read as written. */
  colours(e: Expr, scope: Scope): Colours {
    const calls: Extract<Expr, { k: 'method' }>[] = []
    for (; e.k === 'method'; e = e.on) calls.unshift(e)
    const words = PRESETS.map(p => p.word), word = e.k === 'name' ? e.name : '', base = PRESETS.find(p => p.word === word)
    if (!base) throw new Oops(`Colours start from one of: ${words.join(', ')}.`, e.src, closest(word, words) ?? undefined)
    const out: Colours = { ...base.colours, own: [] }
    for (const m of calls) {
      const dial = DIALS.find(k => k === m.name), root = rootOf(m.name)
      if (!dial && root === null) throw new Oops(`Colours have ${DIALS.map(k => `.${k}`).join(', ')}, and a chord like .A or .Fs.`, m.nameSrc, closest(m.name, [...DIALS]) ?? undefined)
      if (m.args.length !== 1) throw new Oops(`.${m.name}( ) takes one number.`, m.nameSrc)
      const x = this.number(this.eval(m.args[0], scope), m.args[0].src)
      if (!dial) { out.own[root!] = mod(x, 360); continue }
      if (dial === 'start') { out.start = mod(x, 360); continue }
      const [lo, hi] = LIMITS[dial], scaled = dial === 'fade' ? x * 1000 : x
      if (!(scaled >= lo && scaled <= hi)) throw new Oops(`.${dial}( ) wants a number from ${inCode(dial, lo)} to ${inCode(dial, hi)}.`, m.args[0].src)
      out[dial] = scaled
    }
    return out
  }

  oneOf(e: Expr, words: string[], scope: Scope): string {
    if (e.k === 'name' && words.includes(e.name)) return e.name
    const v = e.k === 'name' && !scope.get(e.name) ? none : this.eval(e, scope)
    if (v.k === 'word' && words.includes(v.w)) return v.w
    throw new Oops(`Pick one of: ${words.join(', ')}.`, e.src, e.k === 'name' ? closest(e.name, words) ?? undefined : undefined)
  }

  // ───────── expressions ─────────

  eval(e: Expr, scope: Scope): Value {
    this.tick(e.src)
    switch (e.k) {
      case 'num': return num(e.x)
      case 'bool': return { k: 'bool', b: e.b }
      case 'key': throw new Oops('Keys can only be set with key = A minor.', e.src)
      case 'steps': {
        const node = this.link(e.node, scope)
        return { k: 'pat', pat: toPat(node), src: e.src, lit: e.id, node }
      }
      case 'tuple': return { k: 'tuple', items: e.items.map(i => this.eval(i, scope)) }
      case 'name': return this.name(e.name, e.src, scope)
      case 'un': {
        const a = this.eval(e.a, scope)
        if (e.op === 'not') return { k: 'bool', b: !this.truth(a, e.a.src) }
        return a.k === 'sig' ? { k: 'sig', f: t => -a.f(t) } : num(-this.number(a, e.a.src))
      }
      case 'bin': return this.binary(e, scope)
      case 'lambda': return { k: 'fn', name: 'this', params: e.params, body: e.body, scope }
      case 'if': return this.truth(this.eval(e.cond, scope), e.cond.src) ? this.body(e.then, scope) : e.other ? this.body(e.other, scope) : { k: 'voice', layers: [] }
      case 'block': return this.body(e, scope)
      case 'for': {
        const list = this.eval(e.list, scope), layers: Layer[] = []
        for (const v of this.items(list, e.list.src)) {
          const inner = new Scope(scope)
          inner.vars.set(e.name, v)
          const got = this.body(e.body, inner)
          if (got.k === 'voice') layers.push(...got.layers)
        }
        return { k: 'voice', layers }
      }
      case 'match': {
        const on = this.eval(e.on, scope)
        for (const arm of e.arms) if (arm.when.some(w => w === null || this.matches(on, this.eval(w, scope), w.src))) return this.body(arm.body, scope)
        return { k: 'voice', layers: [] }
      }
      case 'call': return this.call(e, scope)
      case 'method': {
        if (e.on.k === 'name' && e.on.name === 'mouse' && !scope.get('mouse')) {
          if (e.name !== 'x' && e.name !== 'y') throw new Oops('The mouse has an x and a y.', e.nameSrc)
          const axis = e.name
          return { k: 'sig', f: () => mouse[axis] }
        }
        return this.method(this.eval(e.on, scope), e.name, e.nameSrc, e.args, e, scope)
      }
    }
  }

  body(e: Expr, scope: Scope): Value {
    if (e.k !== 'block') return this.eval(e, scope)
    return this.block(e.body, new Scope(scope))
  }

  matches(on: Value, w: Value, src: Src): boolean {
    if (on.k === 'num' && w.k === 'range') return on.x >= w.a && (w.last ? on.x <= w.b : on.x < w.b)
    if (on.k === 'num' && w.k === 'num') return on.x === w.x
    if (on.k === 'bool' && w.k === 'bool') return on.b === w.b
    throw new Oops(`Can’t compare ${KIND[on.k]} with ${KIND[w.k]}.`, src)
  }

  items(v: Value, src: Src): Value[] {
    if (v.k === 'tuple') return v.items
    if (v.k === 'range') {
      const out: Value[] = []
      const end = v.last ? v.b + 1 : v.b
      if (end - v.a > 256) throw new Oops('That’s a lot of times round. Keep it under 256.', src)
      for (let i = v.a; i < end; i++) out.push(num(i))
      return out
    }
    if (v.k === 'num') throw new Oops(`Loop over a range: 0..${v.x}`, src, `0..${v.x}`)
    throw new Oops(`Can’t loop over ${KIND[v.k]}. Try 0..4 or (1, 3, 5).`, src)
  }

  name(name: string, src: Src, scope: Scope): Value {
    const v = scope.get(name)
    if (v) return v
    if (name === 'bar') return num(this.bar)
    if (name === 'bars') {
      if (!this.scene) throw new Oops('“bars” is the length of a scene, so it only works inside one.', src)
      return num(this.scene.bars)
    }
    if (name === 'range') throw new Oops('To count, write 0..4', src)
    if (SETTINGS[name]) return this.globals.vars.get(name) ?? this.prog.defaults[name]
    if (this.prog.sounds[name]) return { k: 'sound', name }
    if (name === 'mix') return { k: 'mix' }
    if (name === 'mouse') return { k: 'mouse' }
    // `reverse` on its own is the act of reversing, so it can be handed around.
    if (MODS[name]) return { k: 'effect', run: x => this.method(x, name, src, [], null, scope) }
    if (FUNCS[name]) return { k: 'func', name }
    if ([...KITS, ...ARPS, ...VOWELS].includes(name)) return { k: 'word', w: name }
    if (this.prog.ast.scenes.some(s => s.name === name)) throw new Oops(`“${name}” is a scene. Scenes play by themselves; use song(…) to set their order.`, src)
    const fix = closest(name, [...scope.names(), ...Object.keys(this.prog.sounds), ...Object.keys(FUNCS), ...Object.keys(VALUES), ...Object.keys(SETTINGS), ...Object.keys(KEYWORDS)]) ?? undefined
    throw new Oops(`Nothing here is called “${name}”.${fix ? ` Did you mean “${fix}”?` : ''}`, src, fix)
  }

  number(v: Value, src: Src): number {
    if (v.k === 'num') return v.x
    if (v.k === 'bool') return v.b ? 1 : 0
    if (v.k === 'sig') return v.f(this.bar)
    throw new Oops(`This should be a number, but it’s ${KIND[v.k]}.`, src)
  }
  truth(v: Value, src: Src): boolean {
    if (v.k === 'bool') return v.b
    throw new Oops(v.k === 'num' ? 'This is a number, not a yes or no. Try comparing it, like bar % 4 == 0.' : `This should be true or false, but it’s ${KIND[v.k]}.`, src)
  }

  binary(e: Extract<Expr, { k: 'bin' }>, scope: Scope): Value {
    const { op } = e
    if (op === 'and' || op === 'or') {
      const a = this.truth(this.eval(e.a, scope), e.a.src)
      return { k: 'bool', b: op === 'and' ? a && this.truth(this.eval(e.b, scope), e.b.src) : a || this.truth(this.eval(e.b, scope), e.b.src) }
    }
    if (op === 'over' && e.a.k === 'call' && e.a.f.k === 'name' && e.a.f.name === 'turn' && !scope.get('turn')) return this.turnOver(e.a, e.b, scope)
    const a = this.eval(e.a, scope), b = this.eval(e.b, scope)
    if (op === '==' || op === '!=') {
      const same = a.k === 'word' && b.k === 'word' ? a.w === b.w : this.matches(a, b, e.src)
      return { k: 'bool', b: same === (op === '==') }
    }
    if (op === '..' || op === '..=') {
      return { k: 'range', a: this.number(a, e.a.src), b: this.number(b, e.b.src), last: op === '..=' }
    }
    if (op === '~') {
      const x = this.number(a, e.a.src), y = this.number(b, e.b.src)
      return { k: 'sig', f: t => between(x, y, 0.5 - 0.5 * Math.cos(2 * Math.PI * t)) }
    }
    if (op === 'over') {
      const n = this.number(b, e.b.src)
      if (!(n > 0)) throw new Oops('Over how many bars? This has to be more than 0.', e.b.src)
      const s = a.k === 'range' ? ramp(a.a, a.b) : a.k === 'sig' ? a : null
      if (!s) throw new Oops('“over” stretches a movement, like 200~2000 over 4.', e.a.src)
      return { k: 'sig', f: t => s.f(t / n) }
    }
    if (op === '+') {
      if (a.k === 'voice' && b.k === 'voice') return { k: 'voice', layers: [...a.layers, ...b.layers] }
      if (a.k === 'pat' && b.k === 'num') return { ...a, pat: mapEvents(a.pat, up(b.x)), node: undefined }
    }
    if (op === '-' && a.k === 'pat' && b.k === 'num') return { ...a, pat: mapEvents(a.pat, up(-b.x)), node: undefined }
    if (a.k === 'pat' && (op === '*' || op === '/')) throw new Oops(op === '*' ? 'To squeeze a pattern, use .fast(2).' : 'To stretch a pattern, use .slow(2).', e.src)
    const f = MATH[op]
    if (f) {
      const x = a.k === 'range' ? ramp(a.a, a.b) : a, y = b.k === 'range' ? ramp(b.a, b.b) : b
      if (x.k === 'sig' || y.k === 'sig') {
        const p = x.k === 'sig' ? x.f : ((n: number) => () => n)(this.number(x, e.a.src)), q = y.k === 'sig' ? y.f : ((n: number) => () => n)(this.number(y, e.b.src))
        return { k: 'sig', f: t => f(p(t), q(t)) }
      }
      const r = f(this.number(x, e.a.src), this.number(y, e.b.src))
      if (!Number.isFinite(r)) throw new Oops('Can’t divide by zero.', e.src)
      return num(r)
    }
    const c = COMPARE[op]
    return { k: 'bool', b: c(this.number(a, e.a.src), this.number(b, e.b.src)) }
  }

  /** turn(a, b) over 8: a for four bars, then b for four. */
  turnOver(e: Extract<Expr, { k: 'call' }>, by: Expr, scope: Scope): Value {
    const args = e.args.map(a => this.eval(a, scope)), xs = args.length === 1 && (args[0].k === 'tuple' || args[0].k === 'range') ? this.items(args[0], e.src) : args
    const n = this.number(this.eval(by, scope), by.src)
    if (!xs.length) throw new Oops('turn needs some things to choose from.', e.src)
    if (!(n >= xs.length)) throw new Oops(`${count(xs.length, 'thing')} need at least ${count(xs.length, 'bar')} to take turns over.`, by.src, String(xs.length))
    return xs[Math.min(xs.length - 1, Math.floor((mod(this.bar, n) * xs.length) / n + 1e-9))]
  }

  // ───────── patterns and sounds ─────────

  /** Look up the names used inside [ ]. */
  link(n: Node, scope: Scope): Node {
    switch (n.k) {
      case 'ref': {
        const v = scope.get(n.name)
        if (v?.k === 'pat') return { k: 'named', pat: v.pat, src: n.src }
        if (v?.k === 'num') {
          if (!Number.isInteger(v.x)) throw new Oops(`“${n.name}” is ${v.x}, and only whole numbers are notes.`, n.src)
          return { k: 'atom', v: { k: 'deg', n: v.x, acc: 0, oct: 0 }, src: n.src, vel: 1 }
        }
        if (v) throw new Oops(`Only patterns and numbers can go inside [ ], and “${n.name}” is ${KIND[v.k]}.`, n.src)
        const fix = closest(n.name, scope.names()) ?? undefined
        throw new Oops(`“${n.name}” isn’t a pattern I know.${fix ? ` Did you mean “${fix}”?` : ''}`, n.src, fix)
      }
      case 'atom': {
        // `x`, `a` or `C` in brackets is always a step. Say so if a variable had other hopes.
        if (n.v.k !== 'hit' && n.v.k !== 'note' && n.v.k !== 'chord') return n
        const text = this.prog.source.slice(...n.src), v = /^[A-Za-z]\w*$/.test(text) ? scope.get(text) : undefined
        if (v?.k === 'pat' || v?.k === 'num') throw new Oops(`Inside [ ], “${text}” is ${n.v.k === 'hit' ? 'a hit' : n.v.k === 'note' ? 'a note' : 'a chord'}. Give your variable a longer name to use it here.`, n.src)
        return n
      }
      case 'seq': return { ...n, items: n.items.map(i => ({ ...i, n: this.link(i.n, scope) })) }
      case 'turn': case 'bars': case 'pick': case 'stack': return { ...n, items: n.items.map(i => this.link(i, scope)) }
      case 'speed': case 'maybe': return { ...n, child: this.link(n.child, scope) }
      default: return n
    }
  }

  play(sound: string, from: Extract<Value, { k: 'pat' | 'dice' }> | null, src: Src, site: number): Voice {
    // The nth `bass` in the text keeps its identity while you edit around it.
    const nth = this.prog.siteOf(sound, site), key = `${sound}.${nth}`
    const n = this.counts.get(key) ?? 0
    this.counts.set(key, n + 1)
    let pat: Pat | null = null
    if (from?.k === 'pat') pat = from.pat
    else if (from) {
      const { src } = from
      pat = mapEvents(toPat(parseSteps(dice(from.seed, sound, this.prog.sounds[sound].kind, from.busy))), e => ({ ...e, src: [src] }))
    }
    return { k: 'voice', layers: [{ id: n ? `${key}.${n}` : key, sound, src, lit: from?.k === 'pat' ? from.lit : 0, pat, params: [], mute: false, solo: false }] }
  }

  call(e: Extract<Expr, { k: 'call' }>, scope: Scope): Value {
    if (e.f.k === 'name' && e.f.name === 'range' && !scope.get('range') && e.args.length === 1) throw new Oops('To count, write 0..4', e.src, `0..${this.prog.source.slice(...e.args[0].src)}`)
    const f = e.f.k === 'name' && e.f.name === 'chance' && !scope.get('chance') ? { k: 'func' as const, name: 'chance' } : this.modCall(e, scope) ?? this.eval(e.f, scope)
    if (f.k === 'effect' && e.f.k === 'name' && MODS[e.f.name] && !scope.get(e.f.name)) return f
    if (f.k === 'sound') {
      if (!e.args.length) return this.play(f.name, null, e.src, e.id)
      if (e.args.length > 1) throw new Oops(`${f.name} takes one pattern.`, e.args[1].src)
      const a = this.eval(e.args[0], scope)
      if (a.k === 'num' && Number.isInteger(a.x)) {
        const node: Node = { k: 'atom', v: { k: 'deg', n: a.x, acc: 0, oct: 0 }, src: e.args[0].src, vel: 1 }
        return this.play(f.name, { k: 'pat', pat: toPat(node), src: e.args[0].src, lit: 0 }, e.src, e.id)
      }
      if (a.k !== 'pat' && a.k !== 'dice') throw new Oops(`${f.name} plays patterns, like ${f.name}[x...], and this is ${KIND[a.k]}.`, e.args[0].src)
      return this.play(f.name, a, e.src, e.id)
    }
    if (f.k === 'fn') return this.apply(f, e.args.map(a => this.eval(a, scope)), e.src, e.args.map(a => a.src))
    if (f.k === 'func') return this.builtin(f.name, e, scope)
    if (f.k === 'effect') {
      if (e.args.length !== 1) throw new Oops('An effect goes on one thing: dub(bass[1.5.]), or bass[1.5.].dub', e.src)
      return f.run(this.eval(e.args[0], scope))
    }
    if (f.k === 'num') throw new Oops('Numbers can’t be called. Is a “*” missing?', e.nameSrc)
    throw new Oops(`You can’t call ${KIND[f.k]}.`, e.nameSrc)
  }

  /** `echo(0.5)` with nothing in front is a reusable effect: dub = echo(0.5).reverb(0.3) */
  modCall(e: Extract<Expr, { k: 'call' }>, scope: Scope): Effect | null {
    if (e.f.k !== 'name' || !MODS[e.f.name] || scope.get(e.f.name)) return null
    const { name, src } = e.f
    return { k: 'effect', run: x => this.method(x, name, src, e.args, e, scope) }
  }

  apply(f: Fn, args: Value[], src: Src, srcs: Src[]): Value {
    const named = f.name === 'this' ? 'This function' : `“${f.name}”`
    if (args.length > f.params.length) throw new Oops(`${named} takes ${count(f.params.length, 'value')}, not ${args.length}.`, srcs[f.params.length] ?? src)
    if (++this.depth > 40) throw new Oops(`${named} keeps calling itself. Give it an “if” that stops it.`, src)
    const scope = new Scope(f.scope)
    f.params.forEach((p, i) => {
      const v = args[i] ?? (p.def ? this.eval(p.def, scope) : null)
      if (!v) throw new Oops(`${named} also needs “${p.name}”.`, src)
      scope.vars.set(p.name, v)
    })
    try { return this.body(f.body, scope) } catch (e) {
      if (e instanceof Return) return e.value
      throw e
    } finally { this.depth-- }
  }

  builtin(name: string, e: Extract<Expr, { k: 'call' }>, scope: Scope): Value {
    const args = e.args.map(a => this.eval(a, scope))
    const n = (i: number, def?: number) => {
      if (args[i]) return this.number(args[i], e.args[i].src)
      if (def === undefined) throw new Oops(`${name} needs ${i ? 'another' : 'a'} number, like ${FUNCS[name].eg}.`, e.src)
      return def
    }
    const some = () => {
      const xs = args.length === 1 && (args[0].k === 'tuple' || args[0].k === 'range') ? this.items(args[0], e.src) : args
      if (!xs.length) throw new Oops(`${name} needs some things to choose from.`, e.src)
      return xs
    }
    const occurrence = this.counts.get(`#${e.id}`) ?? 0
    this.counts.set(`#${e.id}`, occurrence + 1)
    const seed = this.prog.seedOf(e.id) * 64 + occurrence
    switch (name) {
      case 'dice': return { k: 'dice', seed: n(0, 1), busy: n(1, 0.5), src: e.nameSrc }
      case 'turn': { const xs = some(); return xs[this.bar % xs.length] }
      case 'pick': { const xs = some(); return xs[Math.floor(rand(seed, this.bar) * xs.length)] }
      case 'chance': return { k: 'bool', b: rand(seed, this.bar) < n(0, 0.5) }
      case 'rand': { const a = args.length > 1 ? n(0) : 0, b = args.length > 1 ? n(1) : n(0, 1); return num(a + (b - a) * rand(seed, this.bar)) }
      case 'drift': {
        const a = n(0), b = n(1)
        return { k: 'sig', f: t => {
          // Two octaves of smoothed noise, with a new target every quarter bar.
          const at = (x: number, s: number) => { const i = Math.floor(x), u = x - i, w = u * u * (3 - 2 * u); return rand(s, i) * (1 - w) + rand(s, i + 1) * w }
          return between(a, b, at(t * 2, seed) * 0.7 + at(t * 5, seed + 9) * 0.3)
        } }
      }
      // The editor draws these two as controls; to the program they are just their value.
      case 'slider': { const a = n(1, 0), b = n(2, 1); return num(Math.min(Math.max(a, b), Math.max(Math.min(a, b), n(0)))) }
      case 'toggle': return { k: 'bool', b: args[0] ? this.truth(args[0], e.args[0].src) : true }
      case 'floor': return num(Math.floor(n(0) + 1e-9))
      case 'min': case 'max': return num(Math[name](...some().map((v, i) => this.number(v, e.args[i]?.src ?? e.src))))
      case 'song': throw new Oops('song(…) goes at the outer level, on its own line.', e.src)
    }
    throw new Oops(`I don’t know how to do “${name}”.`, e.src)
  }

  // ───────── methods ─────────

  method(on: Value, name: string, nameSrc: Src, args: Expr[], e: Expr | null, scope: Scope): Value {
    const own = scope.get(name)
    if (!MODS[name] || own) {
      // Your own functions work as methods too: bass[1.5.].wobble(4)
      if (own?.k === 'fn') return this.apply(own, [on, ...args.map(a => this.eval(a, scope))], e?.src ?? nameSrc, [nameSrc, ...args.map(a => a.src)])
      if (own?.k === 'effect') return own.run(on)
      if (own) throw new Oops(`“${name}” is ${KIND[own.k]}, not an effect.`, nameSrc)
      const fix = closest(name, [...Object.keys(MODS), ...scope.names()]) ?? undefined
      throw new Oops(this.prog.sounds[name] ? `“${name}” is a sound, so it goes at the start.` : `I don’t know “.${name}”.${fix ? ` Did you mean “.${fix}”?` : ''}`, nameSrc, fix)
    }
    const m = MODS[name]
    if (on.k === 'effect') { const first = on; return { k: 'effect', run: x => this.method(first.run(x), name, nameSrc, args, e, scope) } }
    if (on.k === 'sound') on = this.play(on.name, null, nameSrc, e?.id ?? 0)

    if (on.k === 'mix') {
      if (m.group === 'see') { this.mix[name] = 1; this.mixSrc = nameSrc; return on }
      if (name !== 'lowpass' && name !== 'highpass' && name !== 'vol') throw new Oops('The mix takes lowpass, highpass and vol. Put other effects on the sounds themselves.', nameSrc)
      const vals = this.args(name, args, scope)
      const v = spread(vals.length ? vals : [m.def as number])
      this.mix[name] = v
      return on
    }

    if (name === 'every' || name === 'sometimes') {
      const n = name === 'every' ? args[0] && this.number(this.eval(args[0], scope), args[0].src) : 0
      const fe = args[name === 'every' ? 1 : 0]
      if (!fe) throw new Oops(`This looks like ${m.eg}.`, nameSrc)
      if (name === 'every' && !(n! >= 1 && Number.isInteger(n))) throw new Oops('Every how many bars? This takes a whole number from 1 up.', args[0].src)
      const f = this.eval(fe, scope)
      const seed = this.prog.seedOf(e?.id ?? 0)
      const which = name === 'every' && args[2] ? this.number(this.eval(args[2], scope), args[2].src) : (n ?? 0) - 1
      if (args.length > (name === 'every' ? 3 : 1)) throw new Oops(`.${name} doesn’t take this many things. It looks like ${m.eg}.`, args.at(-1)!.src)
      if (!Number.isInteger(which)) throw new Oops('Which bar? This takes a whole number, counting from 0.', args[2].src)
      const yes = n ? this.bar % n === mod(which, n) : rand(seed, this.bar, 5) < 0.5
      if (f.k !== 'fn' && f.k !== 'effect' && f.k !== 'pat') throw new Oops(`Do what? Hand it an effect, like ${m.eg}, or another pattern.`, fe.src)
      if (!yes) return on
      if (f.k === 'pat') return this.reshape(on, () => f.pat, nameSrc)
      return f.k === 'fn' ? this.apply(f, [on], fe.src, [fe.src]) : (f as Effect).run(on)
    }

    if (name === 'rhythm') {
      if (args.length !== 1) throw new Oops(`This looks like ${m.eg}.`, nameSrc)
      const r = this.eval(args[0], scope)
      if (r.k !== 'pat') throw new Oops(`A rhythm is a pattern, like ${m.eg}.`, args[0].src)
      const lit = r.lit
      // With no notes to borrow, the rhythm is the pattern.
      const base = on.k === 'voice' ? { ...on, layers: on.layers.map(l => (l.pat ? l : { ...l, pat: r.pat })) } : on
      return this.reshape(base, p => (p === r.pat ? p : rhythm(p, r.pat)), nameSrc, lit)
    }
    if (m.shapes) {
      const vals = name === 'reverse' ? [] : this.args(name, args, scope)
      const arg = spread(vals.length ? vals : [(m.def as number) ?? 1])
      const seed = name.length * 97 + name.charCodeAt(0)
      return this.reshape(on, p => shape(name, p, typeof arg === 'function' ? arg : () => arg as number, seed), nameSrc)
    }

    if (on.k !== 'voice') {
      if (on.k === 'pat' || on.k === 'dice') throw new Oops(`.${name} works on sounds. Give this pattern to one first, like bass[1.5.].${name}`, nameSrc)
      throw new Oops(`.${name} works on sounds, and this is ${KIND[on.k]}.`, nameSrc)
    }
    const layers = on.layers
    if (name === 'mute') return { k: 'voice', layers: layers.map(l => ({ ...l, mute: true })) }
    if (name === 'solo') return { k: 'voice', layers: layers.map(l => ({ ...l, solo: true })) }
    const vals = this.args(name, args, scope)
    const p = { word: name, vals: vals.length ? vals : [m.def ?? 1], srcs: args.map(a => a.src) }
    return { k: 'voice', layers: layers.map(l => ({ ...l, params: [...l.params, p] })) }
  }

  reshape(on: Value, f: (p: Pat) => Pat, src: Src, lit?: number): Value {
    if (on.k === 'pat') return { ...on, pat: f(on.pat), node: undefined }
    if (on.k === 'dice') throw new Oops('Give the dice to a sound first, then change it: bass(dice(7)).fast(2)', src)
    if (on.k !== 'voice') throw new Oops(`This works on sounds and patterns, and this is ${KIND[on.k]}.`, src)
    return { k: 'voice', layers: on.layers.map(l => ({ ...l, pat: l.pat && f(l.pat), lit: l.lit || lit || 0 })) }
  }

  args(name: string, args: Expr[], scope: Scope): Arg[] {
    const m = MODS[name]
    if (!args.length) return []
    if (m.def === undefined) throw new Oops(`.${name} doesn’t take anything.`, args[0].src)
    return args.flatMap((a, at): Arg[] => {
      if (m.words && a.k === 'name' && (m.words.includes(a.name) || (!scope.get(a.name) && !/^bars?$/.test(a.name)))) return [this.oneOf(a, m.words, scope)]
      const v = this.eval(a, scope)
      const one = (v: Value): Arg => {
        if (v.k === 'num') return v.x
        if (v.k === 'bool') return v.b ? 1 : 0
        if (v.k === 'word') return v.w
        if (v.k === 'sig') return v.f
        if (v.k === 'range') return ramp(v.a, v.b).f
        if (v.k === 'pat') throw new Oops(`.${name} takes numbers, not a pattern. Several are spread across the bar: ${name}(1, 2).`, a.src)
        throw new Oops(`.${name} wants a number, like ${m.eg}, and this is ${KIND[v.k]}.`, a.src)
      }
      const [lo, hi] = (name === 'swing' && at ? [2, 64] : m.range) ?? [-Infinity, Infinity], fit = (x: number) => Math.min(hi, Math.max(lo, Number.isNaN(x) ? lo : x))
      const out = (v.k === 'tuple' ? v.items.map(one) : [one(v)]).map((x): Arg => (typeof x === 'number' ? fit(x) : typeof x === 'function' ? t => fit(x(t)) : x))
      if (typeof out[0] === 'function' && out.length === 1) this.movers.push({ src: a.src, f: out[0] })
      if (!m.words && out.some(x => typeof x === 'string')) throw new Oops(`.${name} wants a number, like ${m.eg}.`, a.src)
      return out
    })
  }
}

const MATH: Record<string, (a: number, b: number) => number> = {
  '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b, '%': (a, b) => ((a % b) + b) % b,
}
const COMPARE: Record<string, (a: number, b: number) => boolean> = {
  '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b,
}
const count = (n: number, what: string) => (n === 0 ? `no ${what}s` : n === 1 ? `one ${what}` : `${n} ${what}s`)

/** Frequencies feel even when they move by ratio rather than by amount. */
function between(a: number, b: number, p: number) { return a >= 20 && b >= 20 ? a * (b / a) ** p : a + (b - a) * p }
function ramp(a: number, b: number): Sig { return { k: 'sig', f: t => between(a, b, t - Math.floor(t + 1e-9)) } }

/** Several values are shared out evenly across the bar. */
function spread(vals: Arg[]): number | Moving {
  if (vals.length === 1) return vals[0] as number | Moving
  return t => { const v = vals[Math.min(vals.length - 1, Math.floor((t - Math.floor(t + 1e-9)) * vals.length + 1e-6))]; return typeof v === 'function' ? v(t) : v as number }
}

// ───────── reshaping patterns ─────────

const mapEvents = (p: Pat, f: (e: Ev) => Ev): Pat => ({ ...p, q: c => p.q(c).map(f) })
const up = (n: number) => (e: Ev): Ev => (e.v.k === 'deg' ? { ...e, v: { ...e.v, n: e.v.n + Math.round(n) } } : e)

function shape(name: string, p: Pat, arg: (t: number) => number, seed: number): Pat {
  const { q } = p
  const make = (f: (c: number) => Ev[], len = p.len): Pat => ({ q: f, len, steps: p.steps })
  switch (name) {
    case 'fast': return make(b => speed(q, Math.max(0.01, arg(b)), b))
    case 'slow': return make(b => speed(q, 1 / Math.max(0.01, arg(b)), b), Math.min(64, p.len * Math.max(1, Math.round(arg(0)))))
    case 'grid': return make(b => speed(q, Math.max(1, arg(b)) / p.steps, b))
    case 'shift': return make(b => q(b).map(e => ({ ...e, t: e.t + arg(b) })))
    case 'reverse': return make(b => q(b).map(e => ({ ...e, t: Math.max(0, 1 - e.t - e.d) })))
    case 'chance': return make(b => q(b).filter((e, i) => rand(seed, b, e.t, i) < arg(b + e.t)))
    case 'ratchet': return make(b => q(b).flatMap(e => {
      const n = Math.min(32, Math.max(1, Math.round(arg(b + e.t))))
      spend(n)
      return Array.from({ length: n }, (_, i) => ({ ...e, t: e.t + (i * e.d) / n, d: e.d / n, vel: e.vel * (i ? 0.8 : 1) }))
    }))
    case 'chop': return make(b => {
      // A long recording carries on into later bars, and so do its pieces.
      const out: Ev[] = []
      for (let k = Math.min(b, Math.min(64, Math.max(1, p.len))); k >= 0; k--) for (const e of q(b - k)) {
        const n = Math.min(128, Math.max(1, Math.round(arg(b - k + e.t)))), [from, to] = e.cut ?? [0, 1], w = (to - from) / n
        // Pieces stay in the bar they were asked for, unless the note itself sits outside it.
        const home = (t: number) => (e.t < 0 || e.t >= 1 - 1e-7 ? 0 : Math.floor(t + 1e-7))
        for (let i = 0; i < n; i++) {
          const t = e.t + (i * e.d) / n
          if (home(t) !== k) continue
          spend(1)
          out.push({ ...e, t: t - k, d: e.d / n, cut: [from + i * w, from + (i + 1) * w] })
        }
      }
      return out
    })
    case 'shuffle': return make(b => {
      // The places stay put, and what is played in them moves. Chords move as one.
      const slots: Ev[][] = [], n = Math.round(arg(b))
      for (const e of q(b).sort((x, y) => x.t - y.t)) { const last = slots.at(-1); if (last && e.t - last[0].t < 1e-6) last.push(e); else slots.push([e]) }
      const order = slots.map((_, i) => i).sort((x, y) => rand(seed, n || b, x, n ? 1 : 2) - rand(seed, n || b, y, n ? 1 : 2))
      if (order.length > 2 && order.every((x, i) => x === i)) order.push(order.shift()!)
      return slots.flatMap(([at], i) => slots[order[i]].map(e => ({ ...e, t: at.t, d: at.d })))
    })
    case 'mutate': return make(b => q(b).flatMap((e, i) => {
      if (rand(seed, b, e.t, i) >= arg(b + e.t)) return [e]
      const r = rand(seed, b, e.t, i, 1)
      if (e.v.k === 'deg' && r < 0.6) return [up(r < 0.2 ? 1 : r < 0.4 ? -1 : 2)(e)]
      if (r < 0.75) return [{ ...e, d: e.d / 2 }, { ...e, t: e.t + e.d / 2, d: e.d / 2, vel: e.vel * 0.7 }]
      return r < 0.9 ? [] : [{ ...e, vel: e.vel * 0.5 }]
    }))
    default: return p
  }
}

/** Notes cycle through the hits and carry on across the bar line, so three
 *  notes over five hits take a while to come back around. */
function rhythm(notes: Pat, hits: Pat): Pat {
  const at = (b: number) => hits.q(b).sort((x, y) => x.t - y.t)
  const loop = Math.max(1, hits.len)
  const per = Array.from({ length: loop }, (_, b) => at(b).length), whole = per.reduce((s, n) => s + n, 0)
  const before = (b: number) => Math.floor(b / loop) * whole + per.slice(0, ((b % loop) + loop) % loop).reduce((s, n) => s + n, 0)
  return {
    len: Math.max(notes.len, hits.len), steps: hits.steps,
    q: b => {
      const groups = new Map<number, Ev[]>()
      for (const e of notes.q(b)) { const k = Math.round(e.t * 1e5); groups.set(k, [...(groups.get(k) ?? []), e]) }
      const row = [...groups].sort((x, y) => x[0] - y[0]).map(g => g[1])
      if (!row.length) return []
      const start = before(b)
      return at(b).flatMap((h, i) => row[(start + i) % row.length].map(n => ({ t: h.t, d: h.d, vel: n.vel * h.vel, v: n.v, src: [...n.src, ...h.src], ...(n.cut && { cut: n.cut }) })))
    },
  }
}

/** Push the second half of every pair of 16ths later. */
function swung(t: number, amount: number, steps: number): number {
  const pair = 2 / steps, k = Math.floor(t / pair + 1e-6), x = Math.max(0, t / pair - k), mid = 0.5 + amount / 2
  return (k + (x < 0.5 ? (x / 0.5) * mid : mid + ((x - 0.5) / 0.5) * (1 - mid))) * pair
}

function blend(a: Param, b: Param, f: (x: number, y: number) => number): Param {
  if (typeof a === 'string' || typeof b === 'string') return b
  if (typeof a === 'number' && typeof b === 'number') return f(a, b)
  return t => f(typeof a === 'function' ? a(t) : a, typeof b === 'function' ? b(t) : b)
}

// ───────── layers → notes ─────────

type Setup = { grid: number; key: Key; chordAt: (t: number) => Chord | null; swing: number; kit: string; beats: number; bar: number }

function realize(l: Layer, meta: Sound, s: Setup): Note[] {
  if (!l.pat) return []
  return l.pat.q(s.bar).flatMap((e, i) => {
    const c = s.bar, t0 = c + e.t, p: Record<string, Param> = {}, src = [...e.src]
    if (meta.kind === 'drum' || meta.kind === 'slice') p.kit = s.kit
    for (const { word, vals, srcs } of l.params) {
      if (word === 'arp') {
        p.arp = (vals.find(v => typeof v === 'string') as string) ?? 'up'
        const rate = vals.find(v => typeof v !== 'string')
        p.arprate = rate === undefined ? 16 : typeof rate === 'function' ? rate(t0) : rate as number
        continue
      }
      if (word === 'swing') {
        // Swing leans on the pattern's own off-beats: 8ths for an 8-step line, otherwise 16ths.
        p.swing = vals[0]
        p.swinggrid = typeof vals[1] === 'number' ? vals[1] : l.pat!.steps > 1 && l.pat!.steps <= s.beats * 2 ? s.beats * 2 : s.beats * 4
        continue
      }
      const k = Math.min(vals.length - 1, Math.floor(Math.max(0, e.t - Math.floor(e.t)) * vals.length + 1e-6))
      // Moving twice moves further, and turning down twice is quieter still.
      p[word] = p[word] === undefined ? vals[k] : word === 'up' || word === 'oct' ? blend(p[word], vals[k], (a, b) => a + b) : word === 'vol' ? blend(p[word], vals[k], (a, b) => a * b) : vals[k]
      if (vals.length > 1 && srcs.length === vals.length) src.push(srcs[k])
    }
    const plain = (k: string, d: number) => { const v = p[k]; return typeof v === 'number' ? v : typeof v === 'function' ? v(t0) : d }
    const swing = plain('swing', s.swing), place = (t: number) => c + (swing ? swung(t, swing, plain('swinggrid', s.grid)) : t)
    let t = place(e.t), vel = e.vel
    const human = plain('human', 0)
    if (human) {
      t += (rand(11, c, e.t, i, l.id.charCodeAt(0)) - 0.5) * human * 0.02
      vel *= 1 - rand(17, c, e.t, i) * human * 0.5
    }
    const base = { track: l.id, sound: l.sound, d: e.d * plain('length', 1), vel, p, src, lit: l.lit, slice: 0, ...(e.cut && { cut: e.cut }) }
    if (meta.kind === 'slice') return [{ ...base, t, midi: null, slice: e.v.k === 'deg' ? e.v.n : 0 }]

    const chord = p.stay ? null : s.chordAt(t0)
    const move = plain('oct', 0) * 12 + plain('up', 0)
    let pitches: (number | null)[]
    if (meta.kind === 'drum') {
      // Drums keep their own pitch unless a step asks for another one.
      pitches = [e.v.k === 'deg' ? degreeToMidi(e.v.n, e.v.acc, e.v.oct, { ...s.key, root: 0 }, null, 60) : e.v.k === 'note' ? e.v.midi : move ? 60 : null]
    } else {
      pitches = pitchesOf(e.v, meta, s.key, chord, plain('open', 0) > 0)
      const h = plain('harmony', 0)
      if (h && e.v.k === 'deg') pitches.push(degreeToMidi(e.v.n + (h > 0 ? h - 1 : h + 1), e.v.acc, e.v.oct, s.key, chord, meta.centre))
    }
    if (move) pitches = pitches.map(m => (m === null ? null : m + move))

    if (typeof p.arp === 'string' && meta.kind !== 'drum') {
      const run = pitches.filter(m => m !== null).sort((a, b) => a - b)
      if (run.length > 1) run.push(run[0] + 12)
      const down = run.toReversed()
      const order = p.arp === 'down' ? down : p.arp === 'bounce' ? [...run, ...down.slice(1, -1)] : run
      const rate = Math.max(1, plain('arprate', 16)), n = Math.min(128, Math.max(1, Math.round(e.d * rate))), first = Math.round(t0 * rate)
      return Array.from({ length: run.length ? n : 0 }, (_, k) => ({
        ...base, t: place(e.t + k / rate), d: (1 / rate) * plain('length', 1),
        midi: p.arp === 'random' ? run[Math.floor(rand(23, first + k) * run.length)] : order[(e.d >= 1 ? first + k : n === 1 ? i : k) % order.length],
        vel: vel * (k % 4 ? 0.8 : 1),
      }))
    }
    return pitches.map((midi, k) => ({ ...base, t, midi, p: k && p.strum ? { ...p, strumAt: k * plain('strum', 0) } : p }))
  })
}

function pitchesOf(v: Val, meta: Sound, key: Key, chord: Chord | null, open: boolean): number[] {
  const wide = (xs: number[]) => (open && xs.length > 2 ? xs.map((x, i) => (i === xs.length - 2 ? x - 12 : x)).sort((a, b) => a - b) : xs)
  const now = () => wide(voice(chord ?? diatonic(key, 1), meta.centre))
  switch (v.k) {
    case 'note': return [v.loose ? near(0, meta.centre) + mod(v.midi, 12) : v.midi]
    case 'deg': return [degreeToMidi(v.n, v.acc, v.oct, key, chord, meta.centre)]
    case 'chord': return wide(voice(v.chord, meta.centre))
    case 'now': return now()
    case 'hit': return meta.kind === 'poly' ? now() : [degreeToMidi(1, 0, 0, key, chord, meta.centre)]
  }
}

// ───────── the program ─────────

/** Running out of stack means the code is nested absurdly deep, not that we should crash. */
function tooDeep(e: unknown): Oops {
  if (e instanceof Oops) return e
  if (e instanceof RangeError) return new Oops('This is nested too deeply for me to follow.', [0, 1])
  if (e instanceof TooMuch) return new Oops('That adds up to far too many notes for one bar.', [0, 1])
  throw e
}

export class Program {
  ast: Ast
  source: string
  sounds: Record<string, Sound>
  problems: Problem[] = []
  /** Scenes launched by hand, and the bar each starts on. */
  cues: { bar: number; name: string }[] = []
  defaults: Record<string, Value>
  /** Everything that sounds at some point, for drawing the margin. */
  tracks: Track[] = []
  movers: { src: Src; f: Moving }[] = []
  private memo = new Map<number, Bar>()
  private sites = new Map<number, number>()
  private seeds = new Map<number, number>()

  constructor(source: string, sounds: Record<string, Sound> = SOUNDS) {
    this.source = source
    this.sounds = sounds
    this.defaults = {
      colours: { k: 'colours', colours: CLASSIC },
      tempo: num(120), beats: num(4), swing: num(0), kit: { k: 'word', w: 'club' }, key: { k: 'key', key: parseKey('C minor')! },
      chords: { k: 'pat', pat: toPat({ k: 'rest' }), src: [0, 0], lit: 0 },
    }
    refill()
    try {
      this.ast = new Parser(source, sounds).parse()
    } catch (thrown) {
      const e = tooDeep(thrown)
      this.ast = { body: [], scenes: [], song: [], literals: [] }
      this.problems = [{ msg: e.message, src: e.src, fix: e.fix }]
      return
    }
    this.number()
    // Try enough bars that every branch most people write gets visited.
    const seen = new Set<string>()
    const once = (key: string, f: () => void) => { if (!seen.has(key)) { seen.add(key); f() } }
    for (let b = 0; b < Math.min(48, Math.max(17, this.songBars)); b++) {
      const bar = this.bar(b)
      for (const p of bar.problems) once(p.src.join() + p.msg, () => this.problems.push(p))
      for (const t of bar.tracks) once(t.id, () => this.tracks.push(t))
      for (const m of bar.movers) once(`m${m.src}`, () => this.movers.push(m))
    }
  }

  /** Name every sound call and random call by its order in the text. */
  private number() {
    const count = new Map<string, number>()
    const next = (k: string) => { const n = count.get(k) ?? 0; count.set(k, n + 1); return n }
    const walk = (x: unknown): void => {
      if (Array.isArray(x)) return x.forEach(walk)
      if (!x || typeof x !== 'object') return
      const e = x as Expr
      if (e.k === 'call') {
        if (e.f.k === 'name') {
          if (this.sounds[e.f.name]) this.sites.set(e.id, next(e.f.name))
          else if (/^(pick|chance|rand|drift)$/.test(e.f.name)) this.seeds.set(e.id, next('?') + 1)
        }
        walk(e.f)
      } else if (e.k === 'method' && /^(sometimes|every)$/.test(e.name)) this.seeds.set(e.id, next('?') + 1)
      if ('node' in x) return
      for (const v of Object.values(x)) if (typeof v === 'object' && v !== (e.k === 'call' ? e.f : null)) walk(v)
    }
    walk(this.ast.body)
    walk(this.ast.scenes)
  }
  siteOf(_sound: string, id: number) { return this.sites.get(id) ?? id }
  seedOf(id: number) { return this.seeds.get(id) ?? 0 }

  cue(name: string, bar: number) {
    this.cues = [...this.cues.filter(c => c.bar < bar), { bar, name }]
    this.memo.clear()
  }

  get order(): Scene[] {
    const { scenes, song } = this.ast
    return song.length ? song.map(s => scenes.find(x => x.name === s.name)!) : scenes
  }

  /** Which scene bar c belongs to, and how far into it we are. */
  where(c: number): { scene: Scene | null; local: number } {
    const order = this.order
    if (!order.length) return { scene: null, local: c }
    const cue = this.cues.findLast(x => x.bar <= c)
    const cued = cue && this.ast.scenes.find(s => s.name === cue.name)
    if (cued) return { scene: cued, local: (c - cue.bar) % cued.bars }
    let left = c % order.reduce((n, s) => n + s.bars, 0)
    for (const scene of order) {
      if (left < scene.bars) return { scene, local: left }
      left -= scene.bars
    }
    return { scene: null, local: c }
  }

  /** A sensible length for exporting: the whole song, or a few rounds of the loop. */
  get songBars(): number {
    const order = this.order
    return order.length ? Math.min(256, order.reduce((n, s) => n + s.bars, 0)) : 16
  }

  bar(c: number): Bar {
    const old = this.memo.get(c)
    if (old) return old
    const { scene, local } = this.where(c)
    refill()
    const run = new Run(this, c, null)
    const layers: Layer[] = []
    const guard = (f: () => Value) => {
      try {
        const v = f()
        if (v.k === 'voice') layers.push(...v.layers)
      } catch (e) {
        if (e instanceof Return) { if (e.value.k === 'voice') layers.push(...e.value.layers) }
        else { const o = tooDeep(e); run.problems.push({ msg: o.message, src: o.src, fix: o.fix }) }
      }
    }
    const top = new Scope()
    guard(() => run.block(this.ast.body, top, true))
    const outer = layers.length
    if (scene?.body.k === 'block') {
      // Inside a scene, time starts from zero.
      run.scene = scene
      run.bar = local
      const body = scene.body.body
      guard(() => run.block(body, new Scope(top), true))
    }

    const get = (n: string) => run.globals.vars.get(n) ?? this.defaults[n]
    const scalar = (n: string) => (get(n) as { x: number }).x
    const chords = get('chords') as Extract<Value, { k: 'pat' }>
    const keySet = run.globals.vars.has('key')
    let key = (get('key') as { key: Key }).key
    const chordsIn = (b: number) => {
      try { refill(); return chords.pat.q(b).sort((a, b) => a.t - b.t) } catch (e) {
        run.problems.push({ msg: tooDeep(e).message, src: chords.src })
        return []
      }
    }
    if (!keySet) {
      const first = chordsIn(0).find(e => e.v.k === 'chord')?.v
      if (first?.k === 'chord') key = keyFromChord(first.chord)
    }
    const toChord = (v: Val) => (v.k === 'chord' ? v.chord : v.k === 'deg' ? diatonic(key, v.n) : null)
    const sceneChords = scene && run.globals.vars.has('chords') && chords.src[0] >= scene.src[0] && chords.src[1] <= scene.src[1]
    const here = sceneChords ? local : c
    const evs = chordsIn(here)
    const chordAt = (t: number): Chord | null => {
      const x = t - Math.floor(t + 1e-9)
      const e = evs.findLast(e => e.t <= x + 1e-6) ?? evs[0]
      return e ? toChord(e.v) : null
    }

    const beats = scalar('beats')
    const solo = layers.some(l => l.solo)
    // The global swing leans on 16ths, unless nothing here is that fine.
    const grid = layers.every(l => !l.pat || l.pat.steps <= beats * 2) ? beats * 2 : beats * 4
    const notes: Note[] = [], tracks: Track[] = []
    layers.forEach((l, i) => {
      const quiet = l.mute || (solo && !l.solo)
      const lb = i < outer ? c : local, shift = c - lb
      tracks.push({ id: l.id, sound: l.sound, src: l.src, muted: quiet, mute: l.mute, solo: l.solo, uses: new Set(l.params.map(p => p.word)), pat: l.pat, at: lb, moves: l.params.filter(p => p.word === 'up' || p.word === 'oct') })
      if (quiet) return
      let made: Note[] = []
      try { refill(); made = realize(l, this.sounds[l.sound], { grid, key, chordAt, swing: scalar('swing'), kit: (get('kit') as { w: string }).w, beats, bar: lb }); if (made.length > 1024) { made = []; throw new TooMuch() } } catch (e) {
        const o = tooDeep(e)
        run.problems.push({ msg: o.message, src: l.src })
      }
      for (const n of made) {
        if (shift) for (const k in n.p) { const v = n.p[k]; if (typeof v === 'function') n.p[k] = t => v(t - shift) }
        notes.push(shift ? { ...n, t: n.t + shift } : n)
      }
    })
    const tempo = scalar('tempo')
    const back = scene ? c - local : 0
    const movers = run.movers.map(m => ({ src: m.src, f: back && scene && m.src[0] >= scene.src[0] && m.src[1] <= scene.src[1] ? (t: number) => m.f(t - back) : m.f }))
    const mix = Object.fromEntries(Object.entries(run.mix).map(([k, v]) => [k, typeof v === 'function' && scene ? (t: number) => v(t - (c - local)) : v]))
    const out: Bar = {
      notes, tracks, key, tempo, beats, colours: (run.globals.vars.get('colours') as Extract<Value, { k: 'colours' }> | undefined)?.colours, seconds: (beats * 60) / tempo, mix, mixSrc: run.mixSrc, movers, problems: run.problems,
      chords: evs.flatMap(e => { const chord = toChord(e.v); return chord ? [{ t: c + e.t, chord }] : [] }),
      scene: scene?.name ?? '', sceneStart: !!scene && local === 0,
    }
    if (this.memo.size > 300) this.memo.clear()
    this.memo.set(c, out)
    return out
  }
}

/** Turn a dice pattern into plain steps, for writing out into the code. */
export function rolled(seed: number, sound: string, busy: number, sounds: Record<string, Sound>): string {
  return dice(seed, sound, sounds[sound].kind, busy)
}
