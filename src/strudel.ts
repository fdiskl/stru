// Strudel → stru. Reads the JavaScript people write for Strudel, works out what
// each voice plays, and writes it again in this language. Whatever has no
// equivalent is left out and listed, so nothing goes missing quietly.
import { mod, noteName, parseKey, parseNote, SCALES } from './lang/theory.ts'
import { Program } from './lang/run.ts'
import { SOUNDS, type Sound } from './lang/words.ts'
import { take, type Bank, type Source, type Want } from './samples.ts'
import { bjorklund, chordName, Hearing, nameOf, writeDown, type Heard, type SoundOf, type V } from './hear.ts'

export type Imported = {
  code: string
  notes: string[]
  /** Sample packs the code links to. Read them with openPacks and import again with the result. */
  sources: Source[]
  /** Recordings the code above needs, under the names it calls them. */
  wants: Want[]
}
export type Options = {
  bank?: Bank
  /** What to call a recording. The same recording played the same way should keep its name. */
  name?: (id: string, want: Omit<Want, 'name'>) => string
}

/** Turn a Strudel share URL into the source code the regular importer reads. */
export async function strudelSource(input: string, read: typeof fetch = fetch): Promise<string> {
  const text = input.trim()
  if (!/^https?:\/\//i.test(text)) return text
  let url: URL
  try { url = new URL(text) } catch { throw new Error('That doesn’t look like a Strudel link.') }
  if (!/(^|\.)strudel\.(?:cc|tidalcycles\.org)$/i.test(url.hostname)) throw new Error('Paste a Strudel link, or paste its code directly.')

  // Long links keep the code in the fragment, either as plain base64 (older)
  // or as deflate-compressed base64url (current). Fragments never reach a server.
  const fragment = url.hash.slice(1)
  if (fragment) {
    try {
      const value = decodeURIComponent(fragment)
      if (value.startsWith('~')) {
        const bytes = Uint8Array.from(atob(value.slice(1).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))
        return await new Response(stream).text()
      }
      return new TextDecoder().decode(Uint8Array.from(atob(value), c => c.charCodeAt(0)))
    } catch { throw new Error('I couldn’t decode the code in that Strudel link.') }
  }

  // Older strudel.cc links use a 12-character database key as the first query
  // parameter. This is the same public, read-only endpoint used by Strudel.
  const key = [...url.searchParams.keys()].find(k => /^[\w-]{12}$/.test(k))
  if (!key) throw new Error('This Strudel link has no code in it.')
  const apiKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBpZHhkc3hwaGxoempuem1pZnRoIiwicm9sZSI6ImFub24iLCJpYXQiOjE2NTYyMzA1NTYsImV4cCI6MTk3MTgwNjU1Nn0.bqlw7802fsWRnqU5BLYtmXk_k-D1VFmbkHMywWc15NM'
  const endpoint = new URL('https://pidxdsxphlhzjnzmifth.supabase.co/rest/v1/code_v1')
  endpoint.searchParams.set('select', 'code')
  endpoint.searchParams.set('hash', `eq.${key}`)
  const response = await read(endpoint, { headers: { apikey: apiKey } }).catch(() => { throw new Error('I couldn’t reach Strudel to open that link. Try again, or paste the code itself.') })
  if (!response.ok) throw new Error(`Strudel couldn’t load that shared code (HTTP ${response.status}).`)
  const rows: unknown = await response.json()
  const code = Array.isArray(rows) && rows[0] && typeof rows[0] === 'object' ? (rows[0] as { code?: unknown }).code : null
  if (typeof code !== 'string' || !code.trim()) throw new Error('That Strudel share link has expired or has no code.')
  return code
}

// ───────── just enough JavaScript ─────────

export type JS =
  | { k: 'str'; s: string; raw?: true } | { k: 'num'; x: number } | { k: 'id'; name: string }
  | { k: 'call'; f: JS; args: JS[] } | { k: 'dot'; on: JS; name: string } | { k: 'arr'; items: JS[] }
  | { k: 'fn'; params: string[]; body: JS } | { k: 'bin'; op: string; a: JS; b: JS } | { k: 'obj'; items: [string, JS][] } | { k: 'none' }
  /** c ? a : b, and what an if in a function comes to. */
  | { k: 'cond'; c: JS; a: JS; b: JS }
type Line = { label: string | null; name: string | null; e: JS; /** An if of whole lines: e is the question. */ then?: Line[]; other?: Line[] }

function tokenize(src: string): { t: string; v: string; nl: boolean }[] {
  const out: { t: string; v: string; nl: boolean }[] = []
  const re = /(\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\d+(?:\.\d+)?(?:e-?\d+)?|\.\d+)|([A-Za-z_$][\w$]*)|(=>|===|!==|==|!=|<=|>=|&&|\|\||[^\s])/g
  let m: RegExpExecArray | null, nl = true
  while ((m = re.exec(src))) {
    if (m[1] !== undefined) { if (m[1].includes('\n')) nl = true; continue }
    out.push(m[2] !== undefined ? { t: m[2][0] === "'" ? 'raw' : 'str', v: m[2].slice(1, -1).replace(/\\n/g, ' '), nl } : m[3] !== undefined ? { t: 'num', v: m[3], nl } : m[4] !== undefined ? { t: 'id', v: m[4], nl } : { t: 'op', v: m[5], nl })
    nl = false
  }
  return out
}

class Reader {
  ts: ReturnType<typeof tokenize>
  i = 0
  constructor(src: string) { this.ts = tokenize(src) }
  private is(v: string) { return this.ts[this.i]?.t === 'op' && this.ts[this.i].v === v }
  private eat(v: string) { if (this.is(v)) { this.i++; return true } return false }

  lines(onSkip: () => void): Line[] {
    const out: Line[] = []
    this.skip = onSkip
    while (this.i < this.ts.length) this.line(out)
    return out
  }
  private skip = () => {}

  /** One statement, or as much of the next as can be read. */
  private line(out: Line[]) {
    if (this.eat(';') || this.eat(',') || this.eat('}')) return
    const start = this.i, a = this.ts[this.i], b = this.ts[this.i + 1], c = this.ts[this.i + 2]
    try {
      if (a.t === 'id' && a.v === 'function' && b?.t === 'id' && c?.v === '(') { this.i += 2; out.push({ label: null, name: b.v, e: this.fn() }) }
      else if (a.t === 'id' && a.v === 'if' && b?.v === '(') {
        this.i += 2
        const q = this.expr()
        if (!this.eat(')')) throw 0
        const then = this.block(), other = this.ts[this.i]?.v === 'else' && this.ts[this.i++] ? this.block() : []
        out.push({ label: null, name: null, e: q, then, other })
      }
      else if (a.t === 'id' && /^(const|let|var)$/.test(a.v) && b?.t === 'id' && c?.v === '=') { this.i += 3; out.push({ label: null, name: b.v, e: this.expr() }) }
      else if (a.t === 'id' && b?.v === '=' && b.t === 'op') { this.i += 2; out.push({ label: null, name: a.v, e: this.expr() }) }
      else if (a.t === 'id' && b?.v === ':' && b.t === 'op') { this.i += 2; out.push({ label: a.v, name: null, e: this.expr() }) }
      else if (a.t === 'id' && a.v === 'await') this.i++
      else out.push({ label: null, name: null, e: this.expr() })
    } catch {
      // Strudel songs redefine a few things this already knows.
      if (!this.ts.slice(start + 3, start + 7).some(t => t.v === 'register') || !/^(as|split|pickRestart)$/.test(b?.v ?? '')) this.skip()
      while (this.i < this.ts.length && (this.i <= start || !this.ts[this.i].nl)) this.i++ }
  }
  /** { lines }, or the single one after an if. */
  private block(): Line[] {
    const out: Line[] = []
    if (!this.eat('{')) { this.line(out); return out }
    while (this.i < this.ts.length && !this.eat('}')) this.line(out)
    return out
  }
  /** (a, b) { … } after “function name”. */
  private fn(): JS {
    const params: string[] = []
    if (!this.eat('(')) throw 0
    while (!this.eat(')')) { const p = this.ts[this.i++]; if (p?.t !== 'id') throw 0; params.push(p.v); if (!this.eat(',') && !this.is(')')) throw 0 }
    if (!this.is('{')) throw 0
    return { k: 'fn', params, body: this.body() }
  }
  /** What a { … } function body gives back, as one expression: locals, ifs and returns. */
  private body(): JS {
    const open = this.i++
    let depth = 1, close = this.i
    for (; close < this.ts.length && depth; close++) { if (this.ts[close].v === '{') depth++; else if (this.ts[close].v === '}') depth-- }
    type Step = { name?: string; e: JS; then?: Step[]; other?: Step[]; gives?: true }
    const step = (): Step => {
      while (this.eat(';'));
      const a = this.ts[this.i]
      if (a?.v === 'return') { this.i++; const e = this.expr(); this.eat(';'); return { e, gives: true } }
      if (a?.v === 'if') {
        this.i++
        if (!this.eat('(')) throw 0
        const e = this.expr()
        if (!this.eat(')')) throw 0
        const many = () => { if (!this.eat('{')) return [step()]; const got: Step[] = []; while (!this.eat('}')) { got.push(step()); this.eat(';') } return got }
        const then = many(), other = this.ts[this.i]?.v === 'else' && this.ts[this.i++] ? many() : []
        return { e, then, other }
      }
      const b = this.ts[this.i + 1], c = this.ts[this.i + 2]
      if (/^(const|let|var)$/.test(a?.v ?? '') && b?.t === 'id' && c?.v === '=') { this.i += 3; const e = this.expr(); this.eat(';'); return { name: b.v, e } }
      throw 0
    }
    const fold = (xs: Step[]): JS => {
      const [x, ...rest] = xs
      if (!x) throw 0
      if (x.gives) return x.e
      if (x.then) return { k: 'cond', c: x.e, a: fold([...x.then, ...rest]), b: fold([...x.other!, ...rest]) }
      return { k: 'call', f: { k: 'fn', params: [x.name!], body: fold(rest) }, args: [x.e] }
    }
    try {
      const steps: Step[] = []
      while (!this.is('}') && this.i < this.ts.length) { steps.push(step()); while (this.eat(';')); }
      const out = fold(steps)
      this.i = close
      return out
    } catch {
      // Something this can't follow. The last thing returned is the best guess.
      let ret = -1
      for (let i = open; i < close - 1; i++) if (this.ts[i].v === 'return') ret = i
      if (ret < 0) { this.i = open; throw 0 }
      this.i = ret + 1
      const e = this.expr()
      this.i = close
      this.skip()
      return e
    }
  }

  private expr(): JS {
    const c = this.binary(0)
    if (!this.eat('?')) return c
    const a = this.expr()
    if (!this.eat(':')) throw 0
    return { k: 'cond', c, a, b: this.expr() }
  }
  private static OPS = [['||'], ['&&'], ['==', '===', '!=', '!=='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']]
  private binary(level: number): JS {
    if (level === Reader.OPS.length) return this.chain()
    let a = this.binary(level + 1)
    while (Reader.OPS[level].some(o => this.is(o))) {
      const op = this.ts[this.i++].v
      if (op === '*' && this.eat('*')) { this.chain(); a = { k: 'num', x: 1 }; continue }
      a = { k: 'bin', op, a, b: this.binary(level + 1) }
    }
    return a
  }
  private chain(): JS {
    let e = this.atom()
    for (;;) {
      if (this.eat('.')) { const t = this.ts[this.i++]; if (t?.t !== 'id') throw 0; e = { k: 'dot', on: e, name: t.v } }
      else if (this.is('(')) { this.i++; e = { k: 'call', f: e, args: this.list(')') } }
      // x[0]
      else if (this.is('[') && !this.ts[this.i].nl && this.ts[this.i + 1]?.t === 'num' && this.ts[this.i + 2]?.v === ']') { e = { k: 'dot', on: e, name: `#${this.ts[this.i + 1].v}` }; this.i += 3 }
      // tag`text` is a call too.
      else if (this.ts[this.i]?.t === 'str' && !this.ts[this.i].nl && e.k === 'id') e = { k: 'call', f: e, args: [this.atom()] }
      else return e
    }
  }
  private arrow(): JS { return this.is('{') ? this.body() : this.expr() }
  private list(close: string): JS[] {
    const out: JS[] = []
    while (!this.eat(close)) {
      if (this.i >= this.ts.length) throw 0
      out.push(this.expr())
      if (!this.eat(',') && !this.is(close)) throw 0
    }
    return out
  }
  private atom(): JS {
    const t = this.ts[this.i]
    if (!t) throw 0
    if (t.t === 'str' || t.t === 'raw') { this.i++; return t.t === 'raw' ? { k: 'str', s: t.v, raw: true } : { k: 'str', s: t.v } }
    if (t.t === 'num') { this.i++; return { k: 'num', x: Number(t.v) } }
    if (this.eat('-')) return { k: 'bin', op: '-', a: { k: 'num', x: 0 }, b: this.chain() }
    if (this.eat('!')) return { k: 'cond', c: this.chain(), a: { k: 'num', x: 0 }, b: { k: 'num', x: 1 } }
    if (this.eat('[')) return { k: 'arr', items: this.list(']') }
    if (t.t === 'id') {
      this.i++
      if (t.v === 'await' || t.v === 'new') return this.chain()
      if (this.eat('=>')) return { k: 'fn', params: [t.v], body: this.arrow() }
      return { k: 'id', name: t.v }
    }
    if (this.eat('(')) {
      const from = this.i, params: string[] = []
      while (this.ts[this.i]?.t === 'id') { params.push(this.ts[this.i++].v); if (!this.eat(',')) break }
      if (this.eat(')') && this.eat('=>')) return { k: 'fn', params, body: this.arrow() }
      this.i = from
      const e = this.expr()
      if (!this.eat(')')) throw 0
      return e
    }
    if (this.eat('{')) {
      const items: [string, JS][] = []
      while (!this.eat('}')) {
        const key = this.ts[this.i++]
        if (!key || key.t === 'op') throw 0
        items.push([key.v, this.eat(':') ? this.expr() : { k: 'id', name: key.v }])
        if (!this.eat(',') && !this.is('}')) throw 0
      }
      return { k: 'obj', items }
    }
    throw 0
  }
}

// ───────── mini-notation ─────────

export type Mini =
  | { k: 'leaf'; s: string } | { k: 'rest' } | { k: 'seq' | 'turn' | 'pick' | 'stack'; items: Mini[]; held?: Mini[]; /** Written in its own [ ]. */ group?: true }
  | { k: 'rep'; n: number; of: Mini; by?: Mini; over?: boolean } | { k: 'long'; n: number; of: Mini } | { k: 'maybe'; p: number; of: Mini }
  | { k: 'euclid'; of: Mini; h: number; n: number; r: number; by?: Mini[] }

function mini(src: string, warn: (s: string) => void): Mini {
  let i = 0
  const ws = () => { while (/[\s]/.test(src[i] ?? '')) i++ }
  const number = () => { const m = /^-?\d*\.?\d+/.exec(src.slice(i)); if (!m) return null; i += m[0].length; return Number(m[0]) }
  const seq = (close: string): Mini => {
    const layers: Mini[][] = [[]]
    let choice = false
    const dots: number[] = []
    for (;;) {
      ws()
      if (i >= src.length || src[i] === close) break
      if (src[i] === ',') { i++; layers.push([]); continue }
      if (src[i] === '|') { i++; choice = true; layers.push([]); continue }
      const row = layers.at(-1)!
      if (src[i] === '.' && /\s/.test(src[i + 1] ?? '') ) { i++; dots.push(row.length); continue }
      if (src[i] === '_') { i++; const p = row.pop(); if (p) row.push(p.k === 'long' ? { ...p, n: p.n + 1 } : { k: 'long', n: 2, of: p }); continue }
      const before = i, got = one()
      if (got) row.push(...got)
      if (i === before) { warn(`the symbol “${src[i]}” in “${src}”`); i++ }
    }
    if (dots.length && layers.length === 1) layers[0] = [...dots, layers[0].length].map((to, i): Mini => { const items = layers[0].slice(dots[i - 1] ?? 0, to); return items.length === 1 ? items[0] : { k: 'seq', items } })
    const rows = layers.map((items): Mini => (items.length === 1 && items[0].k !== 'long' ? items[0] : { k: 'seq', items }))
    return rows.length === 1 ? rows[0] : { k: choice ? 'pick' : 'stack', items: rows }
  }
  /** a .. b: every whole number from one to the other, in one step. Either end may take turns. */
  const range = (from: Mini, to: Mini): Mini | null => {
    const ends = (m: Mini) => (m.k === 'turn' ? m.items : [m]).map(x => (x.k === 'leaf' ? Number(x.s) : NaN))
    const a = ends(from), b = ends(to), turns = lcm(a.length, b.length)
    if (![...a, ...b].every(Number.isInteger) || turns > 32) return null
    const bars = Array.from({ length: turns }, (_, t): Mini => {
      const x = a[t % a.length], y = b[t % b.length], n = Math.min(64, Math.abs(y - x)) + 1
      return { k: 'seq', items: Array.from({ length: n }, (_, i) => ({ k: 'leaf', s: String(x + i * Math.sign(y - x)) })) }
    })
    return turns === 1 ? bars[0] : { k: 'turn', items: bars }
  }
  const one = (bare = false): Mini[] | null => {
    let n: Mini
    const ch = src[i]
    if (ch === '~' || (ch === '-' && !/\d/.test(src[i + 1] ?? ''))) { i++; n = { k: 'rest' } }
    else if (ch === '[') { i++; n = seq(']'); i++; if (n.k !== 'seq' && n.k !== 'stack') n = { k: 'seq', items: [n] }; if (n.k === 'seq') n = { ...n, group: true } }
    else if (ch === '<') {
      i++
      const inner = seq('>')
      i++
      // <a b> takes turns, but <[a b]> is [a b] every time.
      const turn = (m: Mini): Mini => {
        const each = m.k === 'seq' && !m.group ? m.items : null
        return { k: 'turn', items: (each ?? [m]).flatMap(x => (x.k === 'long' ? Array<Mini>(Math.min(512, Math.max(1, Math.round(x.n)))).fill(x.of) : [x])), ...(each?.some(x => x.k === 'long') ? { held: each } : {}) }
      }
      n = inner.k === 'stack' ? { k: 'stack', items: inner.items.map(turn) } : turn(inner)
    } else if (ch === '{') {
      i++
      const inner = seq('}'); i++
      let per: number | null = null
      if (src[i] === '%') { i++; per = number() }
      // {a b c}%4 plays four steps a bar and wraps round, so write out the bars until it repeats.
      const rows = inner.k === 'stack' ? inner.items : [inner], items = (m: Mini) => (m.k === 'seq' ? m.items : [m])
      const size = Math.round(per ?? items(rows[0]).length)
      const lap = (m: Mini): Mini => {
        const xs = items(m), bars = lcm(xs.length, size) / size
        if (!xs.length || size < 1 || size > 64 || bars > 32 || xs.some(x => x.k === 'long') || (bars > 1 && !xs.every(fixed))) { warn(`the polymeter “{…}” in “${src}” (each part now fills the bar)`); return m }
        const bar = Array.from({ length: bars }, (_, b): Mini => ({ k: 'seq', items: Array.from({ length: size }, (_, i) => xs[(b * size + i) % xs.length]) }))
        return bars === 1 ? bar[0] : { k: 'turn', items: bar }
      }
      n = rows.length === 1 ? lap(rows[0]) : { k: 'stack', items: rows.map(lap) }
    } else {
      // In “0..<4 5>” and “0 ..7” the dots aren't part of the number.
      const m = /^-?\d+(?=\.\.)/.exec(src.slice(i)) ?? /^-?(?:\.(?=\d))?[A-Za-z0-9#^+][\w#^.:+-]*/.exec(src.slice(i))
      if (!m) return null
      i += m[0].length
      n = { k: 'leaf', s: m[0] }
      // C:<major minor>
      if (m[0].endsWith(':') && /[<[]/.test(src[i] ?? '')) { const rest = one()?.[0]; if (rest) n = mapLeaves(rest, s => ({ k: 'leaf', s: m[0] + s })) }
    }
    const out = [n]
    if (bare) return out
    for (;;) {
      const dots = /^\s*\.\.(?!\.)\s*/.exec(src.slice(i))
      if (dots) {
        i += dots[0].length
        const to = one(true)?.[0], got = to && range(out[0], to)
        if (got) out[0] = got
        else warn(`the range in “${src}”`)
        continue
      }
      const c = src[i]
      if (c === '*' || c === '/') {
        i++
        const x = number()
        if (x === null) { warn(`a changing speed in “${src}”`); const by = /[<[{]/.test(src[i] ?? '') && one()?.[0]; if (by) out[0] = { k: 'rep', n: 1, of: out[0], by, over: c === '/' }; continue }
        out[0] = { k: 'rep', n: c === '*' ? x : 1 / x, of: out[0] }
      } else if (c === '!') { i++; const x = Math.min(512, number() ?? 2); for (let j = 1; j < x; j++) out.push(out[0]) }
      else if (c === '@') {
        i++
        const x = number(), was = out[0]
        out[0] = x === null && was.k === 'long' ? { ...was, n: was.n + 1 } : { k: 'long', n: Math.min(512, Math.max(0.01, x ?? 2)), of: was }
      }
      // “?0.3” drops 30%. Every hit rolls its own dice, so it belongs on the leaves.
      else if (c === '?') { i++; const p = 1 - Math.min(1, Math.max(0, number() ?? 0.5)); out[0] = mapLeaves(out[0], s => ({ k: 'maybe', p, of: { k: 'leaf', s } })) }
      else if (c === ':') { i++; const tag = /^[\w#.:+-]+/.exec(src.slice(i))?.[0] ?? ''; i += tag.length; if (!tag && /[<[]/.test(src[i] ?? '')) one(); if (tag) out[0] = mapLeaves(out[0], s => ({ k: 'leaf', s: `${s}:${tag}` })) }
      else if (c === '(') {
        const m = /^\(\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(-?\d+)\s*)?\)/.exec(src.slice(i))
        if (!m) {
          warn(`a changing rhythm in “${src}”`)
          i++
          const inner = seq(')'); i++
          if (inner.k === 'stack') out[0] = { k: 'euclid', of: out[0], h: 3, n: 8, r: 0, by: inner.items }
          continue
        }
        i += m[0].length
        if (Number(m[2]) > 64 || Number(m[2]) < 1) { warn(`the rhythm ${m[0]}`); continue }
        out[0] = { k: 'euclid', of: out[0], h: Number(m[1]), n: Number(m[2]), r: Number(m[3] ?? 0) }
      } else return out
    }
  }
  return seq('\0')
}

const silent = (m: Mini): boolean => (m.k === 'rest' ? true : m.k === 'leaf' ? false : 'items' in m ? m.items.every(silent) : silent(m.of))
const leaves = (m: Mini): string[] => (m.k === 'leaf' ? [m.s] : m.k === 'rest' ? [] : 'items' in m ? m.items.flatMap(leaves) : leaves(m.of))
function mapLeaves(m: Mini, f: (s: string) => Mini): Mini {
  if (m.k === 'leaf') return f(m.s)
  if (m.k === 'rest') return m
  return 'items' in m ? { ...m, items: m.items.map(x => mapLeaves(x, f)), ...(m.held ? { held: m.held.map(x => mapLeaves(x, f)) } : {}) } : { ...m, of: mapLeaves(m.of, f) }
}

/** Anything whose result depends on which cycle it's in can't be unrolled. */
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
const lcm = (a: number, b: number) => (a * b) / gcd(a, b)
const weight = (m: Mini) => (m.k === 'long' ? m.n : 1)
const bare = (m: Mini) => (m.k === 'long' ? m.of : m)
const fixed = (m: Mini): boolean => ('by' in m && m.by ? false : m.k === 'leaf' || m.k === 'rest' ? true : m.k === 'turn' || m.k === 'pick' ? false : 'items' in m ? m.items.every(fixed) : fixed(m.of))
/** [a b]*2 → a b a b, when it comes to the same thing. */
function unroll(m: Mini): Mini {
  if (m.k === 'turn') return { ...m, items: m.items.map(unroll) }
  if (m.k === 'rep' && m.of.k === 'turn' && Number.isInteger(m.n) && m.n <= 16 && m.of.items.every(fixed)) {
    // <a b c d>*2 → a b | c d
    const { items } = m.of, bars = lcm(items.length, m.n) / m.n
    if (bars <= 8) {
      const bar = Array.from({ length: bars }, (_, b): Mini => ({ k: 'seq', items: Array.from({ length: m.n }, (_, i) => items[(b * m.n + i) % items.length]) }))
      return bars === 1 ? bar[0] : { k: 'turn', items: bar }
    }
  }
  if (m.k !== 'rep' || !Number.isInteger(m.n) || !fixed(m.of)) return m
  const items = m.of.k === 'seq' ? m.of.items : m.of.k === 'leaf' ? [m.of] : null
  return items && !items.some(i => i.k === 'long') && items.length * m.n <= 16 ? { k: 'seq', items: Array.from({ length: m.n }, () => items).flat() } : m
}
const raise = (m: Mini, by: number) => mapLeaves(m, s => ({ k: 'leaf', s: isNaN(parseInt(s, 10)) ? s : `${parseInt(s, 10) + by}${/#$/.test(s) ? '#' : ''}` }))
const mask = (m: Mini) => mapLeaves(m, s => (/^(~|-|f|0|false)$/.test(s) ? { k: 'rest' } : { k: 'leaf', s: 'x' }))
/** Drums read best on a 16-step grid, and adding rests doesn't change a hit. */
function grid(m: Mini): Mini {
  m = unroll(m)
  if (m.k === 'turn') return { ...m, items: m.items.map(grid) }
  const items = m.k === 'seq' ? m.items : m.k === 'leaf' ? [m] : null
  if (!items) return m
  const total = items.reduce((n, i) => n + weight(i), 0), each = 16 / total
  const one = (i: Mini) => i.k === 'leaf' || (i.k === 'maybe' && i.of.k === 'leaf') || silent(i)
  if (!Number.isInteger(each) || !items.every(i => one(bare(i)) && Number.isInteger(weight(i)))) return m
  return { k: 'seq', items: items.flatMap(i => [bare(i), ...Array<Mini>(weight(i) * each - 1).fill({ k: 'rest' })]) }
}

/** Mini-notation → the inside of [ ]. */
function steps(m: Mini, warn: (s: string) => void): string {
  m = unroll(m)
  // The same group every bar is just the group.
  if (m.k === 'turn' && m.items.length === 1 && m.items[0].k === 'seq') m = m.items[0]
  const part = (m: Mini): string => {
    if (silent(m)) return '.'
    switch (m.k) {
      case 'leaf': return m.s
      case 'rest': return '.'
      case 'seq': return `[${row(m.items)}]`
      case 'turn': return m.items.length === 1 ? part(m.items[0]) : `<${m.items.map(part).join(' ')}>`
      case 'pick': return `{${m.items.map(part).join(' ')}}`
      case 'stack': return m.items.filter(x => !silent(x)).map(part).join('+')
      case 'maybe': return `${part(m.of)}?${m.p === 0.5 ? '' : `${Math.round(m.p * 100)}%`}`
      case 'long': return part(m.of) + '_'.repeat(Math.max(0, Math.round(m.n) - 1))
      case 'rep': {
        const whole = m.n >= 1 ? m.n : 1 / m.n
        if (!Number.isInteger(+whole.toFixed(4))) { warn(`the speed ×${+m.n.toFixed(3)} inside a pattern`); return part(m.of) }
        return m.n === 1 ? part(m.of) : `${part(m.of)}${m.n > 1 ? '*' : '/'}${Math.round(whole)}`
      }
      case 'euclid': {
        return `[${row(spread(m).map((h): Mini => (h ? m.of : { k: 'rest' })))}]`
      }
    }
  }
  const row = (items: Mini[]) => {
    // Weights like @1.5 become whole steps by giving everything more of them.
    const k = [1, 2, 3, 4, 8].find(k => items.every(i => Math.abs(weight(i) * k - Math.round(weight(i) * k)) < 1e-6))
    if (!k) warn('an uneven step length')
    return tidyRow(items.flatMap(i => {
      const w = Math.max(1, Math.round(weight(i) * (k ?? 1)))
      return silent(i) ? Array<string>(w).fill('.') : [part(bare(i)) + '_'.repeat(w - 1)]
    }))
  }
  if (m.k === 'turn' && m.items.length > 1) return m.items.map(x => (x.k === 'seq' ? row(x.items) : part(x))).join(' | ')
  if (m.k === 'euclid') return part(m).slice(1, -1)
  return m.k === 'seq' ? row(m.items) : part(m)
}
/** Single characters can sit shoulder to shoulder; anything longer needs air. */
function tidyRow(xs: string[]): string {
  if (xs.every(x => /^([xXo.]|\d['#b,]*|_)_*$/.test(x))) return xs.join(xs.some(x => x.length > 1 && !/^._+$/.test(x)) ? ' ' : '')
  return xs.join(' ')
}
/** Which steps of a (3,8,2) rhythm sound. Rotation counts the other way round in Strudel. */
function spread(m: Extract<Mini, { k: 'euclid' }>): boolean[] {
  const b = bjorklund(m.h, m.n)
  return b.map((_, i) => b[mod(i - m.r, m.n)])
}

/** What a pattern is playing at time t (0–1) of any bar, or null if that depends. */
function playing(m: Mini, t: number): Mini | null {
  switch (m.k) {
    case 'leaf': case 'rest': return m
    case 'long': return playing(m.of, t)
    case 'maybe': return { ...m, of: playing(m.of, t) ?? m.of }
    case 'turn': case 'pick': case 'stack': {
      const items = m.items.map(i => playing(i, t))
      return items.every(i => i !== null) ? { ...m, items } : null
    }
    case 'seq': {
      const total = m.items.reduce((n, i) => n + weight(i), 0)
      let at = 0
      for (const i of m.items) { const w = weight(i) / total; if (t < at + w - 1e-6) return playing(i, (t - at) / w); at += w }
      return { k: 'rest' }
    }
    case 'rep': return Number.isInteger(m.n) && fixed(m.of) ? playing(m.of, (t * m.n + 1e-7) % 1) : null
    case 'euclid': { const x = t * m.n + 1e-7; return spread(m)[Math.floor(x)] ? playing(m.of, x % 1) : { k: 'rest' } }
  }
}
/** Strudel's struct: each hit of the rhythm plays whatever the notes are doing at that moment. */
function structured(notes: Mini, hits: Mini): Mini | null {
  if (!fixed(notes) && !fixed(hits)) return null
  const walk = (m: Mini, at: number, len: number): Mini | null => {
    m = unroll(m)
    if (m.k === 'leaf') return playing(notes, at)
    if (m.k === 'rest') return m
    if (m.k === 'seq') {
      const total = m.items.reduce((n, i) => n + weight(i), 0), out: Mini[] = []
      for (const i of m.items) {
        const w = (weight(i) / total) * len, got = walk(bare(i), at, w)
        if (!got) return null
        out.push(i.k === 'long' ? { ...i, of: got } : got)
        at += w
      }
      return { k: 'seq', items: out }
    }
    if (m.k === 'euclid') return walk({ k: 'seq', items: spread(m).map(h => (h ? m.of : { k: 'rest' })) }, at, len)
    if (m.k === 'turn' || m.k === 'stack' || m.k === 'pick') {
      const items = m.items.map(i => walk(i, at, len))
      return items.every(i => i !== null) ? { ...m, items } : null
    }
    if (m.k === 'maybe' || m.k === 'long') { const of = walk(m.of, at, len); return of && { ...m, of } }
    return null
  }
  return walk(hits, 0, 1)
}
const chooses = (m: Mini): boolean => (m.k === 'pick' ? true : 'items' in m ? m.items.some(chooses) : 'of' in m ? chooses(m.of) : false)
/** One value (or chord) per bar: any rhythm fits it. */
const steady = (m: Mini): boolean => (m.k === 'leaf' ? true : m.k === 'turn' || m.k === 'stack' ? m.items.every(steady) : false)

// ───────── names ─────────

const DRUMS: Record<string, string> = {
  bd: 'kick', kick: 'kick', sd: 'snare', sn: 'snare', snare: 'snare', cp: 'clap', clap: 'clap', hh: 'hat', hat: 'hat', ch: 'hat', oh: 'openhat', ho: 'openhat', rim: 'rim', rs: 'rim',
  lt: 'tom', mt: 'tom', ht: 'tom', tom: 'tom', rd: 'ride', ride: 'ride', cr: 'crash', crash: 'crash', cb: 'cowbell', sh: 'shaker', perc: 'conga', conga: 'conga', bongo: 'conga', wood: 'block', woodblock: 'block', click: 'rim', tick: 'rim',
  white: 'noise', pink: 'noise', brown: 'noise', crackle: 'vinyl', breaks165: 'break', amen: 'break', breaks: 'break', breaks125: 'break',
}
const TUNED: [RegExp, string][] = [
  [/^(sawtooth|saw|supersaw)$/, 'saw'], [/^(square|pulse)$/, 'square'], [/^(sine|triangle|tri|sin)$/, 'sine'], [/^z_/, 'chip'],
  [/808|sub/, 'sub'], [/303|acid/, 'acid'], [/bass/, 'bass'], [/epiano|rhodes|clav/, 'keys'], [/piano|harpsi/, 'piano'], [/organ|accordion|harmonica/, 'organ'],
  [/guitar|sitar|banjo|harp|koto|folkharp|psaltery|dantranh/, 'guitar'], [/string|violin|viola|cello|orchestra/, 'strings'], [/choir|voice|aah|ooh|vocal/, 'choir'],
  [/marimba|xylo|kalimba|balafon|vibra|steel/, 'marimba'], [/bell|glock|celesta|music_box|crystal/, 'bell'], [/pad|atmosphere|sweep/, 'pad'], [/pluck|pizz/, 'pluck'], [/brass|stab|trumpet|trombone|horn/, 'stab'], [/lead|flute|sax|clarinet|oboe|recorder|whistle/, 'lead'],
]
const EFFECTS: Record<string, string> = {
  lpf: 'lowpass', cutoff: 'lowpass', ctf: 'lowpass', lp: 'lowpass', hpf: 'highpass', hcutoff: 'highpass', hp: 'highpass', gain: 'vol', velocity: 'vol', postgain: 'vol',
  room: 'reverb', delay: 'echo', delayfeedback: 'feedback', delayfb: 'feedback', dfb: 'feedback', attack: 'attack', att: 'attack', release: 'release', rel: 'release',
  crush: 'crush', vowel: 'vowel', fast: 'fast', slow: 'slow', ply: 'ratchet', late: 'shift', clip: 'length', legato: 'length', transpose: 'up', trans: 'up', chorus: 'chorus',
}
/** Things that only change how Strudel looks, or that need no equivalent. */
const QUIET = /^(orbit|o|color|_?pianoroll|_?punchcard|spiral|analyze|fft|markcss|tag|log|p|theme|fontFamily|compressor|fit)$/

type Voice = {
  mode: 's' | 'note' | 'n' | 'chord' | null
  pat: Mini | null
  sound: string | null
  scale: string | null
  tail: string[]
  hold: Mini | null
}

// ───────── the translation ─────────

/** A plain value written in the code, such as a list of sample files. */
function json(e: JS): unknown {
  return e.k === 'str' ? e.s : e.k === 'num' ? e.x : e.k === 'arr' ? e.items.map(json) : e.k === 'obj' ? Object.fromEntries(e.items.map(([k, v]) => [k, json(v)])) : null
}

/** A constant: what an if or a ?: asks about. null if it can't be told here. */
export function constant(e: JS, vars: Map<string, JS>, deep = 0): number | string | null {
  const go = (x: JS) => constant(x, vars, deep + 1)
  if (deep > 40) return null
  switch (e.k) {
    case 'num': return e.x
    case 'str': return e.s
    case 'id': return e.name === 'true' ? 1 : e.name === 'false' ? 0 : vars.has(e.name) ? go(vars.get(e.name)!) : null
    case 'cond': { const c = go(e.c); return c === null ? null : go(c ? e.a : e.b) }
    case 'bin': {
      const a = go(e.a)
      if (e.op === '||') return a ? a : go(e.b)
      if (e.op === '&&') return a === null || !a ? a : go(e.b)
      const b = go(e.b)
      return a === null || b === null ? null : operate(e.op, a, b)
    }
    default: return null
  }
}
export function operate(op: string, a: number | string, b: number | string): number | string {
  const x = Number(a), y = Number(b)
  switch (op) {
    case '+': return typeof a === 'string' || typeof b === 'string' ? `${a}${b}` : x + y
    case '-': return x - y
    case '*': return x * y
    case '/': return x / y
    case '%': return x % y
    case '==': case '===': return +(a === b)
    case '!=': case '!==': return +(a !== b)
    case '<': return +(x < y)
    case '>': return +(x > y)
    case '<=': return +(x <= y)
    default: return +(x >= y)
  }
}
/** x = x.gain(2) means the x from before. */
function swap(e: JS, name: string, was: JS): JS {
  const go = (x: JS) => swap(x, name, was)
  switch (e.k) {
    case 'id': return e.name === name ? was : e
    case 'call': return { ...e, f: go(e.f), args: e.args.map(go) }
    case 'dot': return { ...e, on: go(e.on) }
    case 'bin': return { ...e, a: go(e.a), b: go(e.b) }
    case 'cond': return { ...e, c: go(e.c), a: go(e.a), b: go(e.b) }
    case 'arr': return { ...e, items: e.items.map(go) }
    case 'obj': return { ...e, items: e.items.map(([k, v]): [string, JS] => [k, go(v)]) }
    case 'fn': return e.params.includes(name) ? e : { ...e, body: go(e.body) }
    default: return e
  }
}

/** Long chains go on lines of their own. */
function wrapped(head: string, tail: string): string {
  if (head.length - head.lastIndexOf('\n') + tail.length < 90) return head + tail
  // Split between the calls, not inside their brackets.
  const calls: string[] = []
  let deep = 0
  for (const c of tail) { if (c === '.' && !deep) calls.push(''); if (/[([]/.test(c)) deep++; if (/[)\]]/.test(c)) deep--; calls[calls.length - 1] += c }
  const out: string[] = []
  for (const c of calls) { if (out.length && out.at(-1)!.length + c.length < 80) out[out.length - 1] += c; else out.push(c) }
  return `${head}${head.endsWith('\n]') ? out.shift()! : ''}${out.map(l => `\n  ${l}`).join('')}`
}
/** Twice as fast and then half as fast is no change, if nothing in between cares. */
function pace(tail: string[]): string[] {
  const speed = tail.map(t => /^\.(fast|slow)\(([\d.]+)\)$/.exec(t))
  if (speed.filter(Boolean).length < 2 || tail.some((t, i) => !speed[i] && (/^\.(reverse|shift|rhythm|every|sometimes|ratchet|chop|chance|grid|mutate)/.test(t) || / over |~|\.\./.test(t)))) return tail
  const x = speed.reduce((n, m) => (m ? (m[1] === 'fast' ? n * Number(m[2]) : n / Number(m[2])) : n), 1), say = (x: number) => String(+x.toFixed(4))
  return [...(x > 1.0001 ? [`.fast(${say(x)})`] : x < 0.9999 ? [`.slow(${say(1 / x)})`] : []), ...tail.filter((_, i) => !speed[i])]
}
class Translator {
  notes = new Set<string>()
  head: string[] = []
  key: ReturnType<typeof parseKey> = null
  cps = 0.5
  vars = new Map<string, JS>()
  named = 0
  kits = new Set<string>()
  warn = (s: string) => { this.notes.add(s) }
  sources: Source[] = []
  sounds: Record<string, Sound> = { ...SOUNDS }
  wants = new Map<string, Want>()
  opts: Options
  constructor(opts: Options) { this.opts = opts }

  num(e: JS | undefined): number | null {
    if (!e) return null
    if (e.k === 'num') return e.x
    if (e.k === 'str' && /^-?[\d.]+$/.test(e.s.trim())) return Number(e.s)
    if (e.k === 'id' && this.vars.has(e.name)) return this.num(this.vars.get(e.name)!)
    if (e.k === 'bin' || e.k === 'cond') { const v = constant(e, this.vars); return typeof v === 'number' ? v : null }
    return null
  }
  private show = (x: number) => String(Number(x.toFixed(4)))

  /** A setting: number, "a b" across the bar, "<a b>" by turns, or a moving signal. */
  arg(e: JS, f: (x: number) => number = x => x): string | null {
    const x = this.num(e)
    if (x !== null) return this.show(f(x))
    if (e.k === 'str') {
      const m = mini(e.s, this.warn), val = (m: Mini): string | null => (m.k === 'leaf' ? (isNaN(Number(m.s)) ? (/^[aeiou]$/.test(m.s) ? m.s : null) : this.show(f(Number(m.s)))) : m.k === 'turn' ? join('turn(', m.items, ')') : null)
      const join = (a: string, xs: Mini[], b: string) => { const vs = xs.map(val); return vs.every(v => v !== null) ? a + vs.join(', ') + b : null }
      const flat = unroll(m.k === 'seq' && m.items.length === 1 ? m.items[0] : m)
      if (flat.k === 'turn') return flat.items.some(i => i.k === 'seq') ? null : val(flat)
      return flat.k === 'seq' ? (flat.items.some(i => i.k === 'long') ? null : join('', flat.items, '')) : val(flat)
    }
    return this.signal(e, f)
  }
  signal(e: JS, f: (x: number) => number): string | null {
    let lo = 0, hi = 1, over = 1, shape = ''
    const walk = (e: JS): boolean => {
      if (e.k === 'id') { shape = e.name; return /^(sine|cosine|saw|isaw|tri|square|perlin|rand|isine)2?$/.test(e.name) }
      if (e.k !== 'call' || e.f.k !== 'dot' || !walk(e.f.on)) return false
      const a = e.args.map(x => this.num(x))
      if (/^(range|rangex|range2)$/.test(e.f.name) && a[0] !== null && a[1] !== null) { lo = a[0]; hi = a[1] }
      else if (e.f.name === 'slow' && a[0]) over *= a[0]
      else if (e.f.name === 'fast' && a[0]) over /= a[0]
      else if (!/^(segment|seg|early|late)$/.test(e.f.name)) return false
      return true
    }
    if (!walk(e)) return null
    const a = this.show(f(lo)), b = this.show(f(hi)), span = over === 1 ? '' : ` over ${over < 1 && Number.isInteger(+(1 / over).toFixed(4)) ? `1/${Math.round(1 / over)}` : this.show(over)}`
    if (/^(perlin|rand)/.test(shape)) return `drift(${a}, ${b})`
    if (shape === 'square') return over === 1 ? `${a}, ${b}` : `turn(${a}, ${b})`
    return shape === 'saw' ? `${a}..${b}${span}` : shape === 'isaw' ? `${b}..${a}${span}` : `${a}~${b}${span}`
  }

  /** A function argument such as x => x.fast(2), or rev. */
  func(e: JS): string | null {
    if (e.k === 'id') return e.name === 'rev' ? 'reverse' : null
    if (e.k === 'call' && e.f.k === 'id') { const one = this.effect(e.f.name, e.args); return one?.length === 1 && one[0] ? one[0].slice(1) : null }
    if (e.k !== 'fn') return null
    const ops: string[] = []
    let at: JS = e.body
    while (at.k === 'call' && at.f.k === 'dot') { const x = this.effect(at.f.name, at.args); if (!x) return null; ops.unshift(...x); at = at.f.on }
    if (at.k !== 'id' || at.name !== e.params[0] || !ops.length) return null
    return ops.length === 1 ? ops[0].slice(1) : `|x| x${ops.join('')}`
  }

  /** One chained method. null means there is no equivalent. */
  effect(name: string, args: JS[]): string[] | null {
    const a = args[0], one = (to: string, f?: (x: number) => number) => { const v = a && this.arg(a, f); return v ? [`.${to}(${v})`] : null }
    const clamp = (lo: number, hi: number) => (x: number) => Math.min(hi, Math.max(lo, x))
    switch (name) {
      case 'rev': return ['.reverse']
      case 'decay': case 'dec': return one('decay', x => Math.max(0.01, x))
      // Not a word here: write() uses it to tell plucks from notes that hold.
      case 'sustain': case 'sus': { const x = this.num(a); return x === null ? null : [`.sustain(${x})`] }
      case 'adsr': case 'ad': return a?.k === 'str' ? a.s.split(':').slice(0, 4).flatMap((x, i) => this.effect(['attack', 'decay', 'sustain', 'release'][i], [{ k: 'num', x: Number(x) || 0 }]) ?? []) : null
      case 'pan': return one('pan', x => x * 2 - 1)
      case 'lpq': case 'resonance': case 'q': case 'hpq': return one('res', x => Math.min(1, x / 20))
      case 'gain': case 'velocity': case 'postgain': return one('vol', clamp(0, 2))
      case 'room': case 'delay': return one(EFFECTS[name], clamp(0, 1))
      case 'delaytime': case 'delayt': case 'dt': return one('echotime', x => x * this.cps)
      case 'shape': case 'distort': case 'dist': case 'drive': return one('drive', x => Math.min(1, name === 'shape' ? x : x / 4))
      case 'speed': return one('up', x => Math.round(12 * Math.log2(Math.abs(x) || 1)))
      // Strudel's scheduler takes .cps off the notes: it is everyone's tempo, read by tempos().
      case 'cps': return []
      // One part's own tempo, against the tempo of the whole.
      case 'cpm': { const x = this.num(a), by = x === null || x <= 0 ? null : x / 60 / this.cps; return by === null ? null : Math.abs(by - 1) < 1e-6 ? [] : [`.fast(${this.show(by)})`] }
      case 'roomsize': case 'rsize': return one('reverb', clamp(0, 1))
      case 'detune': return one('up', x => x / 100)
      case 'early': return one('shift', x => -x)
      case 'degradeBy': return one('chance', x => 1 - x)
      case 'degrade': return ['.chance(0.5)']
      case 'swingBy': case 'swing': this.warn(`the exact amount of .${name}(…)`); return ['.swing(0.33)']
      case 'add': case 'sub': {
        let v = a
        if (v?.k === 'call' && v.f.k === 'id' && v.f.name === 'note') v = v.args[0]
        const s = v && this.arg(v, x => (name === 'sub' ? -x : x))
        return s ? [`.up(${s})`] : null
      }
      case 'octave': return one('oct', x => x - 3)
      case 'struct': return a?.k === 'str' ? [`.rhythm[${steps(mask(mini(a.s, this.warn)), this.warn)}]`] : null
      case 'euclid': case 'euclidRot': {
        const [k, n, r] = args.map(x => this.num(x))
        return k && n ? [`.rhythm[${steps({ k: 'euclid', of: { k: 'leaf', s: 'x' }, h: k, n, r: r ?? 0 }, this.warn)}]`] : null
      }
      // Strudel changes the first bar of every n; here it is the last unless you say so.
      case 'every': case 'firstOf': case 'lastOf': { const n = this.num(a), f = args[1] && this.func(args[1]); return n && n >= 1 && f ? [`.every(${n}, ${f}${name === 'lastOf' ? '' : ', 0'})`] : null }
      case 'sometimes': case 'often': case 'rarely': case 'someCycles': { const f = a && this.func(a); if (f && name !== 'someCycles') this.warn(`.${name}(…) deciding note by note (here it decides once a bar, half the time)`); return f ? [`.sometimes(${f})`] : null }
      case '_scope': case 'scope': case 'tscope': return ['.scope']
      case '_spectrum': case 'spectrum': case 'fscope': return ['.spectrum']
      case '_pianoroll': case 'pianoroll': case '_punchcard': case 'punchcard': return ['.notes']
      case 'arp': this.warn('the order in .arp(…) (goes up)'); return ['.arp(up, 8)']
      case 'shuffle': case 'scramble': this.warn(`.${name}(…) (both versions roll their own dice)`); return ['.shuffle']
      case 'chop': { const n = this.num(a); return n && n >= 1 && n <= 128 ? [`.chop(${Math.round(n)})`] : null }
      case 'loopAt': if (this.fits.size) { const n = this.num(a); return n && n > 0 ? [`.slow(${this.show(n)})`] : null } if (this.num(a) !== 1) this.warn('.loopAt(…) (a break always fills one bar)'); return []
      case 'segment': case 'seg': this.warn(`.${name}(…)`); return []
      case 'bank': {
        if (a?.k === 'str') { if (/808|trap/i.test(a.s)) return ['.kit(trap)']; if (!/909/.test(a.s)) this.warn(`the drum machine “${a.s}” (using the closest built-in kit)`) }
        return []
      }
    }
    const to = EFFECTS[name]
    if (to) return one(to)
    return QUIET.test(name) ? [] : null
  }

  // ── voices ──

  resolve(e: JS): JS {
    if (!e) return { k: 'none' }
    if (e.k === 'id' && this.vars.has(e.name)) return this.resolve(this.vars.get(e.name)!)
    if (e.k === 'cond') { const c = constant(e.c, this.vars); return c === null ? e : this.resolve(c ? e.a : e.b) }
    if (e.k === 'call' && e.f.k === 'id') {
      const fn = this.vars.get(e.f.name)
      if (fn?.k === 'fn' && fn.params.length === e.args.length) {
        const args = e.args.map(a => this.resolve(a)), replace = (x: JS): JS => {
          if (x.k === 'id') { const i = fn.params.indexOf(x.name); return i < 0 ? this.resolve(x) : args[i] }
          if (x.k === 'call') return { ...x, f: replace(x.f), args: x.args.map(replace) }
          if (x.k === 'dot') return { ...x, on: replace(x.on) }
          if (x.k === 'bin') return { ...x, a: replace(x.a), b: replace(x.b) }
          if (x.k === 'arr') return { ...x, items: x.items.map(replace) }
          return x
        }
        return this.resolve(replace(fn.body))
      }
    }
    return e
  }

  /** Follow a chain down to what it plays. One expression can hold several voices. */
  voices(e: JS): Voice[] {
    e = this.resolve(e)
    const blank = (): Voice => ({ mode: null, pat: null, sound: null, scale: null, tail: [], hold: null })
    if (e.k === 'str') return [{ ...blank(), pat: mini(e.s, this.warn) }]
    if (e.k !== 'call') return []
    if (e.f.k === 'id') {
      const { name } = e.f, a = e.args[0] && this.resolve(e.args[0])
      if (name === 'stack' || name === 'layer') return e.args.flatMap(x => this.voices(x))
      if (/^(s|sound|note|n|chord|freq)$/.test(name)) {
        const v = blank()
        if (name === 'freq') { this.warn('freq(…) patterns'); return [] }
        v.mode = name === 'sound' ? 's' : name as Voice['mode']
        if (a?.k === 'str') v.pat = mini(a.s, this.warn)
        else if (a?.k === 'num') v.pat = { k: 'leaf', s: String(a.x) }
        else if (a) { const inner = this.voices(a)[0]; if (inner?.pat) { v.pat = inner.pat; v.tail = inner.tail } else { this.warn(`${name}(…) with a computed pattern`); return [] } }
        return [v]
      }
      if (name === 'cat' || name === 'slowcat' || name === 'seq' || name === 'fastcat') {
        const parts = e.args.flatMap(x => this.voices(x).slice(0, 1)), first = parts[0]
        if (first && parts.every(p => p.pat)) { return [{ ...first, pat: { k: name === 'cat' || name === 'slowcat' ? 'turn' : 'seq', items: parts.map(p => p.pat!) } }] }
      }
      if (name === 'silence') return []
      this.warn(`${name}(…)`)
      return []
    }
    if (e.f.k !== 'dot') return []
    const { on, name } = e.f, { args } = e, a = args[0] && this.resolve(args[0]), vs = this.voices(on)
    if (name === 'stack') return [...vs, ...args.flatMap(x => this.voices(x))]
    if (name === 'off' || name === 'jux' || name === 'juxBy' || name === 'superimpose' || name === 'echo') {
      if (name === 'echo') { this.warn('.echo(…) as separate notes (used the echo effect instead)'); return vs.map(v => ({ ...v, tail: [...v.tail, '.echo(0.5)'] })) }
      const fe = args.at(-1), f = fe && this.func(fe), late = name === 'off' ? this.num(args[0]) : 0
      if (!f || late === null) { this.warn(`.${name}(…)`); return vs }
      const extra = f.startsWith('|x| x') ? f.slice(5) : `.${f}`, sides = name.startsWith('jux')
      const copy = (v: Voice): Voice => {
        // Strudel ignores a bare number added to note("…"): it has to be add(note(12)).
        if (v.mode && fe && !/note/.test(JSON.stringify(fe))) return { ...v, tail: [...v.tail, extra.replace(/\.up\([^)]*\)/g, ''), late ? `.shift(${this.show(late)})` : '', sides ? '.pan(0.8)' : ''].filter(Boolean) }
        // Adding before .scale(…) counts scale steps, not semitones.
        const up = !v.scale && v.pat && leaves(v.pat).every(s => !isNaN(Number(s))) ? /\.up\((-?\d+)\)/.exec(extra) : null
        const tail = [up ? extra.replace(up[0], '') : extra, late ? `.shift(${this.show(late)})` : '', sides ? '.pan(0.8)' : '']
        return { ...v, pat: up ? raise(v.pat!, Number(up[1])) : v.pat, tail: [...v.tail, ...tail.filter(Boolean)] }
      }
      return vs.flatMap(v => [sides ? { ...v, tail: [...v.tail, '.pan(-0.8)'] } : v, copy(v)])
    }
    if (/^(s|sound|note|n|scale|chord|voicing|voicings|rootNotes)$/.test(name)) return vs.map(v => {
      v = { ...v }
      // s("sawtooth").note("c2") says the sound first.
      if (v.mode === 's' && v.pat && a?.k === 'str' && (name === 'note' || name === 'n')) {
        const first = leaves(v.pat)[0]?.split(':')[0]
        if (name === 'note' || (first && (this.owns(first) || !this.hits(this.sound(first))))) { v.sound = first ?? null; v.mode = null; v.pat = null }
      }
      if (name === 'note') { if (a?.k === 'str') v.pat = mini(a.s, this.warn); v.mode = v.mode === 'n' && v.scale ? 'n' : 'note' }
      else if (name === 'n') { if (a?.k === 'str') { if (v.mode === 's') { this.warn('sample numbers'); return v } v.pat = mini(a.s, this.warn) } v.mode = 'n' }
      else if (name === 'scale') { if (a?.k === 'str') { const m = mini(a.s.replace(/([A-Za-z0-9#]) (?=(minor|major|pentatonic|blues|dorian))/g, '$1:'), this.warn), all = leaves(m); if (all.length > 1) this.warn('changing scales (used the first one)'); v.scale = all[0] ?? null; v.mode = 'n' } }
      else if (name === 'chord' || name.startsWith('voicing')) v.mode = 'chord'
      else if (name === 'rootNotes') { this.warn('.rootNotes()'); v.mode = 'chord' }
      else if (a?.k === 'str') {
        const m = mini(a.s, this.warn), all = [...new Set(leaves(m).map(s => s.split(':')[0]))]
        if (v.mode === null) { v.pat = v.pat ?? m; if (v.pat === m) v.mode = 's'; else v.mode = 'note' }
        if (v.mode !== 's') { if (all.length > 1) this.warn(`changing between sounds “${a.s}” on one part (used the first)`); v.sound = all[0] ?? null }
      }
      return v
    })
    if (name === 'add' || name === 'sub') {
      if ((a?.k === 'num' || a?.k === 'str') && vs.length && vs.every(v => v.mode)) return vs
      const m = a?.k === 'str' ? mini(a.s, this.warn) : a?.k === 'num' ? { k: 'leaf' as const, s: String(a.x) } : null, sign = name === 'sub' ? -1 : 1
      if (m && vs.length && vs.every(v => !v.mode && !v.scale && v.pat && leaves(v.pat).every(s => !isNaN(Number(s))))) {
        const by = m.k === 'turn' ? m.items : [m]
        if (by.every(x => x.k === 'leaf' && !isNaN(Number(x.s)))) {
          const ks = by.map(x => sign * Number((x as { s: string }).s))
          if (ks.length === 1) return vs.map(v => ({ ...v, pat: raise(v.pat!, ks[0]) }))
          if (vs.every(v => fixed(v.pat!))) return vs.map(v => ({ ...v, pat: { k: 'turn', items: ks.map(k => raise(v.pat!, k)) } }))
        }
        this.warn(`.${name}(…) in scale steps (used semitones)`)
      }
    }
    if ((name === 'struct' && a?.k === 'str') || name === 'euclid' || name === 'euclidRot') {
      const [h, n, r] = args.map(x => this.num(x)), odd = n !== undefined && (n === null || n < 1 || n > 64)
      const hits: Mini | null = a?.k === 'str' && name === 'struct' ? mask(mini(a.s, this.warn)) : h != null && n && !odd ? { k: 'euclid', of: { k: 'leaf', s: 'x' }, h, n, r: r ?? 0 } : null
      if (!hits) { this.warn(`.${name}(…)`); return vs }
      return vs.map(v => {
        const tail = `.rhythm[${steps(hits, this.warn)}]`
        if (!v.pat || steady(v.pat)) return { ...v, tail: [...v.tail, tail] }
        const pat = v.tail.some(t => /^\.(fast|slow|reverse|shift|rhythm|every)/.test(t)) ? null : structured(v.pat, hits)
        if (pat) return { ...v, pat }
        this.warn(`.${name}(…) on moving notes (they now take turns on the hits)`)
        return { ...v, tail: [...v.tail, tail] }
      })
    }
    const got = this.effect(name, args)?.filter(t => t !== '.up(0)')
    if (!got) this.warn(`.${name}(…)`)
    return vs.map(v => ({ ...v, tail: [...v.tail, ...(got ?? [])] }))
  }

  /** How many bars each linked loop is stretched over. */
  private fits = new Map<string, number>()
  /** Patterns used more than once, by what is in them: name = […] */
  private tunes = new Map<string, string>()
  private effects = new Map<string, string>()
  private effectName(sound: string, what: string): string {
    const had = this.effects.get(what)
    if (had) return had
    const taken = [...this.effects.values()]
    let name = `${sound}fx`
    for (let i = 2; taken.includes(name) || this.sounds[name]; i++) name = `${sound}fx${i}`
    this.effects.set(what, name)
    return name
  }
  private tune(inside: string): string {
    if (inside === '.') return '[.]'
    const had = this.tunes.get(inside)
    if (had) return had.slice(0, had.indexOf(' '))
    let n = this.tunes.size + 1
    while (this.sounds[`tune${n}`]) n++
    this.tunes.set(inside, `tune${n} = [${inside}]`)
    return `tune${n}`
  }
  private owns = (id: string) => !!this.opts.bank?.has(id.split(':')[0])
  private hits = (sound: string) => /^(drum|slice)$/.test(this.sounds[sound].kind)
  /** One of the linked recordings, under a name that works here. */
  private recording(id: string, kind: Want['kind'], note: number, bars?: number): string {
    const key = `${id.replace(/:0$/, '')}|${kind}|${bars ?? ''}`, had = this.wants.get(key)
    if (had) return had.name
    const { url, root } = take(this.opts.bank!, id, note)!
    const want = { url, kind, bars, root: kind === 'poly' ? root ?? 36 : 60 }
    let name = this.opts.name?.(id, want)
    if (!name) {
      const base = `s_${id.replace(/:0$/, '').toLowerCase().replace(/\W+/g, '_')}`
      name = base
      for (let i = 2; this.sounds[name]; i++) name = `${base}_${i}`
    }
    this.wants.set(key, { name, ...want })
    this.sounds[name] = { kind, centre: kind === 'poly' ? 48 : 60, about: '' }
    return name
  }

  sound(name: string, tuned = false): string {
    if (this.owns(name)) return this.recording(name, tuned ? 'poly' : 'drum', 60, tuned ? undefined : this.fits.get(name))
    name = name.split(':')[0]
    const clean = name.toLowerCase().replace(/^gm_/, '').replace(/^(tr)?_?(808|909|707|606)_?(?=[a-z])(?!bass|sub)/, ''), drum = DRUMS[clean] ?? DRUMS[clean.replace(/\d+$/, '')] ?? DRUMS[clean.split('_').at(-1)!]
    if (drum) return drum
    if (/^(sqr|squarewave)$/.test(clean)) return 'square'
    for (const [re, to] of TUNED) if (re.test(clean)) return to
    if (SOUNDS[clean]) return clean
    this.warn(`the sound “${name}” (used keys)`)
    return 'keys'
  }

  write(v: Voice, first = ''): string[] {
    if (!v.pat || silent(v.pat)) return []
    const own = (s: string) => (this.owns(s) ? s : s.split(':')[0])
    if (v.mode === 's' && leaves(v.pat).some(s => s.includes(':') && !this.owns(s))) this.warn('sample numbers, like bd:3')
    const held = v.tail.some(t => Number(/\.sustain\(([^()]+)\)/.exec(t)?.[1]) >= 0.15)
    if (held) this.warn('.sustain(…) (notes stay at full loudness)')
    const words = pace(v.tail).map(t => t.replace(held ? /\.(sustain|decay)\([^()]*\)/g : /\.sustain\([^()]*\)/g, '')).filter(Boolean)
    const tail = first + words.join('')
    const wrap = (sound: string, inside: string, extra = '') => {
      const line = `${sound}[${inside}]${extra}${tail}`
      return line.length < 88 ? line : `${sound}[${inside}]${extra}${first}${words.map(t => `\n  ${t}`).join('')}`
    }
    if (v.mode === 's' || v.mode === null) {
      // Strudel puts a whole kit in one string. Here each drum gets its own line.
      const layers = v.pat.k === 'stack' ? v.pat.items : [v.pat], out: string[] = []
      if (chooses(v.pat) && new Set(leaves(v.pat)).size > 1) this.warn('a random choice between drums (here each one decides for itself)')
      for (const layer of layers) for (const name of [...new Set(leaves(layer).map(own))]) {
        const only = mapLeaves(layer, s => (own(s) === name ? { k: 'leaf', s: 'x' } : { k: 'rest' })), to = this.sound(name)
        const drum = this.hits(to)
        out.push(wrap(to, steps(drum ? (/reverse|ratchet|length|chop/.test(tail) ? only : grid(only)) : mapLeaves(only, () => ({ k: 'leaf', s: 'c3' })), this.warn)))
      }
      return out
    }
    const to = this.sound(v.sound ?? (v.mode === 'chord' ? 'keys' : 'triangle'), true)
    if (v.mode === 'chord') {
      return [wrap(to, steps(mapLeaves(v.pat, s => {
        const c = chordName(s)
        if (!c?.exact) this.warn(`the chord “${s}”${c ? ` (used ${c.name})` : ''}`)
        return c ? { k: 'leaf', s: c.name } : { k: 'rest' }
      }), this.warn))]
    }
    let shift = ''
    const note = (midi: number): Mini => ({ k: 'leaf', s: `${noteName(midi).toLowerCase()}${Math.floor(midi / 12) - 1}` })
    let pat: Mini
    if (v.mode === 'n' && v.scale) {
      const [r, ...rest] = v.scale.split(':'), m = /^([A-Ga-g][b#]?)(\d)?$/.exec(r), kind = rest.join(' ').trim() || 'major'
      if (!m) { this.warn(`the scale “${v.scale}”`); return [] }
      const root = parseNote(m[1].toLowerCase() + (m[2] ?? '3')), table: Record<string, number[]> = { ...SCALES, aeolian: SCALES.minor, ionian: SCALES.major, 'minor pentatonic': SCALES.pentatonic, 'major pentatonic': [0, 2, 4, 7, 9], pentatonic: [0, 2, 4, 7, 9], 'harmonic minor': SCALES.harmonic, 'melodic minor': SCALES.melodic, 'minor blues': SCALES.blues }
      const scale = table[kind]
      if (!scale) { this.warn(`the scale “${kind}”`); return [] }
      const mine = Object.entries(SCALES).find(([, s]) => s.join() === scale.join())?.[0], key = mine && parseKey(`${m[1][0].toUpperCase()}${m[1].slice(1)} ${mine}`)
      if (key && !this.key) { this.key = key; this.head.push(`key    = ${key.name}`) }
      const { centre } = this.sounds[to], tonic = key ? centre - 5 + mod(key.root - (centre - 5), 12) : 0
      if (key && this.key?.name === key.name && scale.length === 7) {
        const oct = Math.round((root - tonic) / 12)
        if (oct) shift = `.oct(${oct})`
        pat = mapLeaves(v.pat, s => {
          const d = parseInt(s, 10)
          if (isNaN(d)) return { k: 'rest' }
          const o = Math.floor(d / 7)
          return { k: 'leaf', s: `${mod(d, 7) + 1}${(o > 0 ? "'" : ',').repeat(Math.abs(o))}${/#$/.test(s) ? '#' : ''}` }
        })
      } else pat = mapLeaves(v.pat, s => { const d = parseInt(s, 10); return isNaN(d) ? { k: 'rest' } : note(root + scale[mod(d, scale.length)] + 12 * Math.floor(d / scale.length)) })
    } else pat = mapLeaves(v.pat, s => {
      if (/^-?\d+(\.\d+)?$/.test(s)) return note(Math.round(Number(s)) + (v.mode === 'n' ? 48 : 0))
      const m = /^([a-gA-G])(#|b|s|f)?(\d)?$/.exec(s)
      if (!m) { this.warn(`the note “${s}”`); return { k: 'rest' } }
      return note(parseNote(m[1].toLowerCase() + (m[2] === 's' ? '#' : m[2] === 'f' ? 'b' : m[2] ?? '') + (m[3] ?? '3')))
    })
    return [wrap(to, steps(pat, this.warn), shift)]
  }

  /** Never hand over a line that this language wouldn't accept. */
  private sane(line: string): boolean {
    const bad = new Program([...[...this.effects].map(([k, v]) => `${v} = ${k}`), ...this.tunes.values(), line].join('\n'), this.sounds).problems[0]
    if (bad) this.warn(`“${line.length > 60 ? `${line.slice(0, 60)}…` : line}” (${bad.msg})`)
    return !bad
  }

  /** stack(a, b).slow(2) is a.slow(2) and b.slow(2), and shorter things translate better. */
  private apart(e: JS): JS[] {
    if (e.k === 'id' && this.vars.has(e.name)) { const to = this.vars.get(e.name)!, parts = this.apart(to); return parts.length > 1 ? parts : [e] }
    if (e.k !== 'call') return [e]
    if (e.f.k === 'id' && e.f.name === 'stack' && !this.vars.has('stack')) return e.args.flatMap(a => this.apart(a))
    if (e.f.k !== 'dot') return [e]
    const { on, name } = e.f, parts = this.apart(on)
    if (name === 'stack') return [...parts, ...e.args.flatMap(a => this.apart(a))]
    return parts.length > 1 ? parts.map(on => ({ ...e, f: { k: 'dot', on, name } })) : [e]
  }

  /**
   * One part of the program, as lines. The tidy translation is kept if it plays
   * the same notes as the original; if not, the notes are written out.
   */
  part(e: JS, first = ''): string[] {
    const mine = this.notes
    const quietly = <T>(f: () => T): [T, Set<string>] => { this.notes = new Set(); const x = f(), said = this.notes; this.notes = mine; return [x, said] }
    const say = (s: Set<string>) => s.forEach(this.warn)
    const { key } = this, head = [...this.head]
    const ear = new Hearing({ warn: this.warn, mini: s => mini(s, w => { if (!/^a changing (speed|rhythm)/.test(w)) this.warn(w) }), vars: this.vars, cps: () => this.cps, loose: s => this.owns(s), effect: (n, a) => this.effect(n, a)?.filter(t => t !== '.up(0)') ?? null }), [heard, heardNotes] = quietly(() => ear.listen(e, 128))
    // Choose recordings by the notes in the middle of what they play.
    const notes = new Map<string, V[]>()
    for (const { v } of heard ?? []) if (v.note !== undefined && this.owns(nameOf(v))) notes.set(nameOf(v), [...(notes.get(nameOf(v)) ?? []), v])
    for (const [id, vs] of notes) this.recording(id, 'poly', vs.map(v => v.note!).sort((a, b) => a - b)[vs.length >> 1])
    this.fits.clear()
    for (const { v } of heard ?? []) if (v.bars) this.fits.set(nameOf(v), v.bars)
    const [tidy, tidyNotes] = quietly(() => { try { return this.voices(e).flatMap(v => this.write(v, first)).filter(o => this.sane(o)) } catch { return [] } })
    if (!heard) { say(tidyNotes); return tidy }
    const kind: SoundOf = v => {
      const id = nameOf(v), base = id.split(':')[0]
      if (this.owns(id)) {
        const tuned = v.note !== undefined || !!v.chord
        return { to: this.recording(id, v.slice ? 'slice' : tuned ? 'poly' : 'drum', v.note ?? 60, tuned ? undefined : v.bars), kind: tuned && !v.slice ? 'tone' : 'hit', known: true }
      }
      const [to, said] = quietly(() => this.sound(base))
      say(said)
      return { to, kind: !this.hits(to) ? 'tone' : /^(noise|riser|vinyl)$/.test(to) ? 'held' : 'hit', known: !said.size }
    }
    if (heard.some(h => !this.owns(nameOf(h.v)) && (/:/.test(h.v.s ?? '') || (h.v.n !== undefined && h.v.s)))) heardNotes.add('sample numbers, like bd:3')
    if (tidy.length && this.same([...this.head, ...tidy].join('\n'), heard, kind)) { say(heardNotes); return tidy }
    if (!heard.length && !tidyNotes.size) return tidy
    // Undo any key the tidy version asked for: written-out notes don't need one.
    this.key = key; this.head = head
    say(heardNotes)
    const blocks = new Map<string, string[]>()
    const parts = writeDown(n => quietly(() => ear.listen(e, n))[0], heard, ear.random, kind, this.warn)
    // Settings all these lines have in common are one effect with a name.
    const common = parts.length > 1 ? parts[0].fx.filter(t => parts.every(p => p.fx.includes(t)) && !t.startsWith('.chance')) : [], fx = common.length > 1 && common.join('').length > 30 ? this.effectName(parts[0].sound, common.join('').slice(1)) : null
    parts.forEach((p, i) => {
      const s = p.sections, tail = `${p.tail}${fx ? `.${fx}` : ''}${(fx ? p.fx.filter(t => !common.includes(t)) : p.fx).join('')}`, line = wrapped(`${p.sound}${s ? `(turn(${s.each.map(x => this.tune(x)).join(', ')}) over ${s.bars})` : `[${p.inside}]`}`, tail + first), k = p.when || `#${i}`
      if (this.sane(line)) blocks.set(k, [...(blocks.get(k) ?? []), line])
    })
    // Everything that comes and goes together shares one if.
    return [...blocks].map(([when, out]) => (when[0] === '#' ? out[0] : `if ${when} {\n${out.join('\n').replace(/^/gm, '  ')}\n}`))
  }

  /** Does this code play what was heard? Dice are ignored, and chords only have to land at the right time. */
  private same(code: string, heard: Heard[], kind: SoundOf): boolean {
    const p = new Program(code.replace(/\?(\d+%)?(?=[^[\]]*\])/g, '').replace(/\.chance\([^()]*\)/g, '').replace(/\.(mute|shuffle)\b/g, ''), this.sounds)
    if (p.problems.length) return false
    // Effects the tidy version dropped, say because they came from all(…).
    const words = new Set(heard.flatMap(h => [...Object.keys(h.v.fx), ...((h.v.gain ?? 1) !== 1 ? ['vol'] : [])]))
    if ([...words].some(w => !code.includes(`.${w}`))) return false
    const chords = new Set(heard.filter(h => h.v.chord).map(h => kind(h.v).to)), t = (x: number) => Math.round(x * 480)
    const theirs = new Map<string, number>(), ours = new Map<string, number>()
    // Leave out the first bars: something shifted later has nothing before it here.
    for (const { t: at, d, v } of heard) if (at >= 2 - 1e-6 && at < 126 - 1e-6) {
      const { to, kind: k, known } = kind(v)
      theirs.set(`${t(at)}|${to}|${chords.has(to) ? '' : k === 'tone' ? ((v.note ?? (known ? 36 : 48)) + (v.up ?? 0)).toFixed(1) : ''}${v.cut ? `@${v.cut[0].toFixed(3)}` : ''}`, k === 'hit' ? 0 : d * (v.clip ?? 1))
    }
    for (let b = 0; b < 128; b++) for (const n of p.bar(b).notes) if (n.t >= 2 - 1e-6 && n.t < 126 - 1e-6) {
      const tone = !this.hits(n.sound)
      ours.set(`${t(n.t)}|${n.sound}|${tone && !chords.has(n.sound) ? n.midi!.toFixed(1) : ''}${n.cut ? `@${n.cut[0].toFixed(3)}` : ''}`, n.d)
    }
    // Of “a | b” only one plays, so all we can ask is that nothing new appears.
    if (heard.some(h => h.v.pick)) return ours.size > 0 && [...ours.keys()].every(k => theirs.has(k))
    // Nothing against nothing proves nothing: the part comes in later than we looked.
    return theirs.size > 0 && theirs.size === ours.size && [...theirs].every(([k, d]) => { const o = ours.get(k); return o !== undefined && (d === 0 || Math.abs(o - d) < 0.02 * Math.max(1, d)) })
  }

  /** Long patterns that several lines play are written once, with a name. */
  private share(code: string): string {
    const long = /(?<=\w)\[\n([^=]*?)\n *\](?=[.\n]|$)/g, plain = (s: string) => `\n${s.replace(/^ */gm, '  ')}\n`, seen = new Map<string, number>()
    for (const [, s] of code.matchAll(long)) seen.set(plain(s), (seen.get(plain(s)) ?? 0) + 1)
    return code.replace(long, (all, s: string) => (seen.get(plain(s))! > 1 || this.tunes.has(plain(s)) ? `(${this.tune(plain(s))})` : all))
  }

  /** setcps(…) and friends, as cycles a second. */
  private setTempo(e: JS): boolean {
    if (e.k !== 'call' || e.f.k !== 'id' || !/^(setcpm|setcps|setCpm|setCps|cpm|cps)$/.test(e.f.name)) return false
    const x = e.args[0] && this.num(e.args[0])
    if (x && x > 0) this.cps = /cps/i.test(e.f.name) ? x : x / 60
    else if (e.args[0]) this.warn('a tempo that changes')
    return true
  }

  /** Take the ifs apart and remember what the names stand for. What's left is what plays. */
  private settle(lines: Line[], out: Line[]) {
    for (const l of lines) {
      if (l.then) {
        const q = constant(l.e, this.vars)
        if (q === null) this.warn('an if I couldn’t answer (took the first branch)')
        this.settle(q === null || q ? l.then : l.other!, out)
        continue
      }
      // register('wub', x => …) adds a method of that name.
      const reg = l.e.k === 'call' && l.e.f.k === 'id' && l.e.f.name === 'register' && l.e.args[0]?.k === 'str' && l.e.args[1]?.k === 'fn' ? l.e.args : null
      if (reg) this.vars.set((reg[0] as { s: string }).s, reg[1])
      else if (l.name) { const was = this.vars.get(l.name); this.vars.set(l.name, was ? swap(l.e, l.name, was) : l.e) }
      else out.push(l)
    }
  }

  private bpm(cps: number): number {
    const tempo = Math.round(cps * 240 * 100) / 100
    if (tempo < 20 || tempo > 1000) this.warn(`a tempo of ${tempo} (the limits are 20 and 1000)`)
    return Math.min(1000, Math.max(20, tempo))
  }

  /** `.cps(…)` on any part sets the tempo of everything. A number is just the
   *  tempo; a pattern of them becomes lines that change it as the bars go by. */
  private tempos(lines: Line[]): string[] {
    let found: JS | undefined
    const look = (x: unknown) => {
      if (!x || typeof x !== 'object') return
      const e = x as JS
      if (e.k === 'call' && e.f.k === 'dot' && e.f.name === 'cps' && e.args[0]) found = e.args[0]
      for (const v of Object.values(x)) look(v)
    }
    for (const l of lines) look(l.e)
    if (!found) return []
    const number = this.num(found)
    if (number !== null) { if (number > 0) this.cps = number; return [] }
    const ear = new Hearing({ warn: this.warn, mini: s => mini(s, this.warn), vars: this.vars, cps: () => this.cps, loose: () => false, effect: () => null })
    // What it is at the start of each bar, far enough to see it come round again.
    const at: number[] = []
    try {
      const haps = ear.pat(ear.run(found)).q(0, 1024)
      for (let b = 0, now = this.cps; b < 1024; b++) {
        const v = haps.find(h => h.b <= b + 1e-6 && h.e > b + 1e-6)?.v, x = Number(v?.x ?? v?.note)
        if (x > 0) now = x
        at.push(now)
      }
    } catch { this.warn('a tempo that changes'); return [] }
    let round = 1
    while (round < 512 && !at.every((x, i) => Math.abs(x - at[i % round]) < 1e-6)) round++
    if (!at.every((x, i) => Math.abs(x - at[i % round]) < 1e-6)) round = 1024
    const bpm = at.slice(0, round).map(x => this.bpm(x))
    // The tempo it mostly has is said once; every other stretch is an if.
    const often = new Map<number, number>()
    for (const x of bpm) often.set(x, (often.get(x) ?? 0) + 1)
    const usual = [...often].sort((a, b) => b[1] - a[1])[0][0]
    this.cps = usual / 240
    const out: string[] = [], lap = round > 1 && round < 1024 ? 'lap' : 'bar'
    for (let a = 0; a < round;) {
      if (bpm[a] === usual) { a++; continue }
      // As far as one straight line stays within 1% of it: a held tempo, or a steady speeding up.
      let b = a + 1, slope = 0
      while (b < round && bpm[b] !== usual) {
        const s = (bpm[b] - bpm[a]) / (b - a)
        if (!bpm.slice(a, b + 1).every((x, i) => Math.abs(bpm[a] + s * i - x) <= x * 0.01)) break
        slope = +s.toFixed(3)
        b++
      }
      const past = a ? `(${lap} - ${a})` : lap, value = slope ? `${bpm[a]} ${slope < 0 ? '-' : '+'} ${past} * ${Math.abs(slope)}` : `${bpm[a]}`
      out.push(`if ${lap} >= ${a} and ${lap} < ${b} { tempo = ${value} }`)
      a = b
    }
    if (out.length > 32) { this.warn('most of a tempo that keeps changing'); out.length = 32 }
    return out.length && lap === 'lap' ? [`lap = bar % ${round}`, ...out] : out
  }

  run(src: string): Imported {
    const lines: Line[] = []
    this.settle(new Reader(src).lines(() => this.warn('a line I couldn’t read')), lines)
    const body: string[] = [], scenes: string[] = []
    // The tempo comes first: a part's own .cpm(…) is measured against it.
    const set = new Set(lines.filter(l => this.setTempo(l.e)))
    if (!set.size) {
      const own = (e: JS): number | null => (e.k === 'call' ? (e.f.k === 'dot' && e.f.name === 'cpm' && e.args[0] ? this.num(e.args[0]) : own(e.f)) : e.k === 'dot' ? own(e.on) : null)
      const x = lines.map(l => own(l.e)).find(x => x !== null && x! > 0)
      if (x) this.cps = x / 60
    }
    const tempos = this.tempos(lines)
    const line = (l: Line) => {
      let e = l.e
      // Read already, and a .cps(…) since then has the last word.
      if (set.has(l)) return
      if (e.k === 'call' && e.f.k === 'id' && /^(samples|aliasBank|soundAlias)$/.test(e.f.name)) {
        const what = e.f.name === 'samples' && e.args[0] ? json(this.resolve(e.args[0])) : null, base = e.args[1] ? json(this.resolve(e.args[1])) : ''
        if (typeof what === 'string' || (what && typeof what === 'object' && !Array.isArray(what))) this.sources.push({ what: what as Source['what'], base: typeof base === 'string' ? base : '' })
        if (!this.opts.bank) this.warn('samples(…) (drop audio files on the page instead)')
        return
      }
      if (e.k === 'call' && e.f.k === 'id' && e.f.name === 'arrange') {
        const order: string[] = [], seen = new Map<string, string>()
        for (const a of e.args) if (a.k === 'arr') {
          const n = this.num(a.items[0]) ?? 4, out = this.apart(a.items[1]).flatMap(p => this.part(p)), key = `${n}${out.join()}`
          if (!seen.has(key)) { seen.set(key, `part${seen.size + 1}`); scenes.push(`scene ${seen.get(key)}(${n}) {\n${out.join('\n').replace(/^/gm, '  ')}\n}`) }
          order.push(seen.get(key)!)
        }
        if (order.length > seen.size) scenes.unshift(`song(${order.join(', ')})`)
        return
      }
      if (e.k === 'call' && e.f.k === 'id' && /^(useRNG|setVoicingRange|setDefaultVoicings|setGainCurve|setMaxPolyphony|loadOrc|loadCsound|initHydra|all|each|hush)$/.test(e.f.name)) return
      for (const f of whole) e = { k: 'call', f: { k: 'dot', on: e, name: 'apply' }, args: [f] }
      const out = this.apart(e).flatMap(p => this.part(p, l.label?.startsWith('_') ? '.mute' : ''))
      if (!out.length) return
      if (l.label && !/^_?\$$|^d\d+$|^_/.test(l.label)) out.unshift(`// ${l.label}`)
      body.push(out.join('\n'))
    }
    // all(f) and each(f) change every part, wherever they were written.
    const whole = lines.filter(l => l.e.k === 'call' && l.e.f.k === 'id' && /^(all|each)$/.test(l.e.f.name)).map(l => (l.e as Extract<JS, { k: 'call' }>).args[0])
    for (const l of lines) try { line(l) } catch { this.warn('a line I couldn’t read') }
    if (!body.length && !scenes.length) return { code: '', notes: [...this.notes], sources: this.sources, wants: [] }
    const tempo = this.bpm(this.cps)
    const rest = this.share([...body, ...scenes].join('\n\n')), tunes = [...this.tunes.values()].filter(t => new RegExp(`\\b${t.slice(0, t.indexOf(' '))}\\b`).test(rest))
    const fx = [...this.effects].filter(([, v]) => new RegExp(`\\.${v}\\b`).test(rest)).map(([k, v]) => `${v} = ${k}`)
    const code = [`tempo  = ${tempo}`, ...tempos, ...this.head, '', ...(tunes.length ? [tunes.join('\n'), ''] : []), ...(fx.length ? [fx.join('\n'), ''] : []), rest, ''].join('\n')
    return { code, notes: [...this.notes], sources: this.sources, wants: [...this.wants.values()].filter(w => new RegExp(`\\b${w.name}[[(]`).test(code)) }
  }
}

export const fromStrudel = (src: string, opts: Options = {}): Imported => new Translator(opts).run(src)
export const looksLikeStrudel = (s: string) => /\b(s|sound|note|n|chord)\(\s*["'`]|\bsetcp[ms]\(|^\s*_?\$:/m.test(s) || /^https?:\/\/(?:www\.)?strudel\.(?:cc|tidalcycles\.org)(?:[/?#]|$)/i.test(s.trim())
