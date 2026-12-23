// Step notation: what goes inside [ ]. One character is one step.
//
//   x X o   hit, accent, ghost        1 5' 7,  notes, octave up, octave down
//   .       rest                      _        hold the step before
//   |       next bar                  %        same bar again
//   [ab]    two in the space of one   <ab>     take turns   {ab}  pick one
//   1+3+5   together                  x*3 x/4  faster, slower
//   x?      maybe                     3of8     3 hits spread over 8
import { Oops } from './ast.ts'
import type { Node, Src, Val } from './pattern.ts'
import { parseChord, parseNote } from './theory.ts'

const WORD = /[A-Za-z][A-Za-z0-9_]*/y
const HITS = /[xXo]+(?![A-Za-z])/y
const NOTE = /[a-g](?:#|b(?![a-z]))?(?:-?\d)?(?![A-Za-z0-9])/y
const CHORD = /[A-G][#b]?(?:[a-zM0-9]|#(?=\d))*(?:\/[A-G][#b]?)?/y

export class Steps {
  text: string
  pos: number
  end: number
  nextId: () => number

  constructor(text: string, pos = 0, end = text.length, nextId = counter()) {
    this.text = text; this.pos = pos; this.end = end; this.nextId = nextId
  }

  private re(r: RegExp): RegExpExecArray | null {
    r.lastIndex = this.pos
    const m = r.exec(this.text)
    return m && this.pos + m[0].length <= this.end ? m : null
  }
  private ws() { while (this.pos < this.end && /\s/.test(this.text[this.pos])) this.pos++ }

  /** Parse up to a closing bracket (when nested) or the end. */
  sequence(close: string | null): Node {
    const list = /\s*\d(?:,\s*\d){2,}\s*(?=\]|$)|\s*\d,\s+\d\s*(?=\]|$)/y
    list.lastIndex = this.pos
    const commas = list.exec(this.text)
    if (commas) throw new Oops('Steps don’t need commas between them. (A comma right after a number drops it an octave.)', [this.pos, this.pos + commas[0].length], commas[0].replace(/,\s*/g, ' '))
    const bars: Node[] = []
    let items: { n: Node; w: number }[] = [], lead = 0, fresh = true
    const flush = () => {
      const total = lead + items.reduce((s, i) => s + i.w, 0)
      bars.push(total ? { k: 'seq', items, lead, total } : { k: 'rest' })
      items = []; lead = 0
    }
    for (;;) {
      this.ws()
      if (this.pos >= this.end) break
      const ch = this.text[this.pos], here: Src = [this.pos, this.pos + 1]
      if (/[\])}>]/.test(ch)) {
        if (ch === close) break
        throw new Oops(close ? `Expected “${close}” before this “${ch}”.` : `This “${ch}” has nothing to close.`, here, close ? close + ch : undefined)
      }
      if (ch === '|') {
        if (close && close !== ']') throw new Oops('“|” starts a new bar, so it can’t go inside < > or { }.', here)
        this.pos++
        if (items.length || lead || fresh) flush()
        fresh = true
        continue
      }
      if (ch === '%') {
        if (!bars.length || items.length || lead) throw new Oops('“%” repeats the bar before it, like [1..5 | %].', here)
        // %7 is seven more of the same.
        const m = this.re(/%(\d*)/y)!, n = m[1] ? Number(m[1]) : 1
        if (n < 1 || n > 64) throw new Oops('“%4” repeats the bar before it 4 more times. It goes from 1 to 64.', [this.pos, this.pos + m[0].length], '%')
        this.pos += m[0].length
        for (let i = 0; i < n; i++) bars.push(bars.at(-1)!)
        fresh = false
        this.ws()
        if (this.pos < this.end && !/[|\]]/.test(this.text[this.pos])) throw new Oops('“%” stands for a whole bar, so it needs a “|” after it.', [this.pos, this.pos + 1], '|')
        continue
      }
      fresh = false
      if (ch === '_') {
        this.pos++
        const last = items.at(-1)
        if (last) last.w++; else lead++
      } else if (ch === '.') {
        this.pos++
        items.push({ n: { k: 'rest' }, w: 1 })
      } else items.push(...this.step().map(n => ({ n, w: 1 })))
    }
    if (items.length || lead || !bars.length) flush()
    return bars.length === 1 ? bars[0] : { k: 'bars', items: bars }
  }

  /** One step with its suffixes, or several when it's shorthand like 3of8 or 1-5. */
  private step(): Node[] {
    const at = this.pos
    const e = this.re(/(\d+)of(\d+)(?:\+(\d+))?/y)
    if (e) {
      const src: Src = [at, at + e[0].length], k = Number(e[1]), n = Number(e[2]), r = Number(e[3] ?? 0)
      if (!n || n > 64 || k > n) throw new Oops('3of8 spreads 3 hits over 8 steps, so the first number has to be the smaller one.', src)
      this.pos = src[1]
      const maybe = this.re(/\?(?:(\d+)%)?/y)
      if (maybe) this.pos += maybe[0].length
      const hit: Node = { k: 'atom', v: { k: 'hit' }, src, vel: 1 }
      const one = (): Node => (maybe ? { k: 'maybe', p: maybe[1] ? Number(maybe[1]) / 100 : 0.5, child: hit, id: this.nextId() } : hit)
      return Array.from({ length: n }, (_, i) => (((i + r) * k) % n < k ? one() : { k: 'rest' as const }))
    }
    const run = this.re(/(\d)-(\d)/y)
    if (run) {
      const a = Number(run[1]), b = Number(run[2]), up = a < b ? 1 : -1
      this.pos += 3
      return Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => ({ k: 'atom', v: { k: 'deg', n: a + i * up, acc: 0, oct: 0 }, src: [at, at + 3], vel: 1 }))
    }
    let n = this.one()
    if (this.text[this.pos] === '+' && this.pos < this.end) {
      const items = [n]
      while (this.text[this.pos] === '+' && this.pos < this.end) {
        this.pos++
        if (this.pos >= this.end || /[\s.|\])}>]/.test(this.text[this.pos])) throw new Oops('“+” stacks notes on one step, like [1+3+5].', [this.pos - 1, this.pos])
        items.push(this.one())
      }
      n = { k: 'stack', items }
    }
    for (;;) {
      const ch = this.pos < this.end ? this.text[this.pos] : ''
      if (ch === '*' || ch === '/') {
        this.pos++
        const m = this.re(/\d+/y), x = Number(m?.[0])
        if (!m || !x || x > 64) throw new Oops(ch === '*' ? 'x*3 plays a step three times as fast.' : 'x/4 stretches a step over four bars.', [this.pos - 1, this.pos])
        this.pos += m[0].length
        n = { k: 'speed', n: ch === '*' ? x : 1 / x, child: n }
      } else if (ch === '?') {
        this.pos++
        const m = this.re(/(\d+)%/y)
        if (m) this.pos += m[0].length
        n = { k: 'maybe', p: m ? Number(m[1]) / 100 : 0.5, child: n, id: this.nextId() }
      } else if (ch === '!') {
        this.pos++
        n = loud(n, this.pos)
      } else return [n]
    }
  }

  private one(): Node {
    const at = this.pos, ch = this.text[at]
    const atom = (v: Val, len: number, vel = 1): Node => {
      this.pos = at + len
      return { k: 'atom', v, src: [at, at + len], vel }
    }
    const close = { '[': ']', '<': '>', '{': '}' }[ch]
    if (close) {
      this.pos++
      const inner = this.sequence(close)
      if (this.text[this.pos] !== close || this.pos >= this.end) throw new Oops(`This “${ch}” needs a “${close}”.`, [at, at + 1])
      this.pos++
      if (ch === '[' || inner.k === 'rest') return inner
      const items = inner.k === 'seq' ? inner.items.flatMap(i => Array<Node>(i.w).fill(i.n)) : [inner]
      return ch === '<' ? { k: 'turn', items } : { k: 'pick', items, id: this.nextId() }
    }
    if (ch === '@') return atom({ k: 'now' }, 1)
    if (/\d/.test(ch)) {
      const m = this.re(/(\d)(#|b)?('+|,+)?/y)!
      const oct = m[3] ? (m[3][0] === "'" ? 1 : -1) * m[3].length : 0
      return atom({ k: 'deg', n: Number(m[1]), acc: m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0, oct }, m[0].length)
    }
    if (this.re(HITS)) return atom({ k: 'hit' }, 1, ch === 'X' ? 1.35 : ch === 'o' ? 0.45 : 1)
    const note = this.re(NOTE)
    if (note) return atom({ k: 'note', midi: parseNote(note[0]), loose: !/\d/.test(note[0]) }, note[0].length)
    if (/[A-G]/.test(ch)) {
      const m = this.re(CHORD)!, chord = parseChord(m[0])
      if (chord) return atom({ k: 'chord', chord }, m[0].length)
      if (/^[A-G][#b]?\d$/.test(m[0])) throw new Oops('Notes are lowercase. Capitals are chords.', [at, at + m[0].length], m[0].toLowerCase())
      throw new Oops(`“${m[0]}” isn’t a chord I know. Try Am, F, Cmaj7 or G/B.`, [at, at + m[0].length])
    }
    const word = this.re(WORD)?.[0]
    if (word) {
      this.pos += word.length
      return { k: 'ref', name: word, src: [at, this.pos] }
    }
    const src: Src = [at, at + 1]
    const quoted = /(["'`])([^"'`\]]*)\1/y
    quoted.lastIndex = at
    const q = quoted.exec(this.text)
    if (q) throw new Oops('No quotes needed. The brackets are enough.', [at, at + q[0].length], q[2])
    if (/["'`]/.test(ch)) throw new Oops(ch === "'" ? 'An apostrophe goes right after a number, to raise it an octave: [1\'].' : 'No quotes needed. The brackets are enough.', src, '')
    if (ch === ',') throw new Oops('Steps don’t need commas. (A comma right after a number drops it an octave: [1,].)', src, '')
    if (ch === '(') throw new Oops('Functions don’t work inside [ ]. To take turns write <13>, and to pick one at random {13}.', src)
    throw new Oops(`“${ch}” isn’t a step. Try x for a hit, 1 to 9 for notes, and . for a rest.`, src)
  }
}

function loud(n: Node, end: number): Node {
  if (n.k === 'atom') return { ...n, vel: 1.35, src: [n.src[0], end] }
  return n.k === 'stack' ? { ...n, items: n.items.map(i => loud(i, i === n.items.at(-1) ? end : i.k === 'atom' ? i.src[1] : end)) } : n
}

export function counter() { let i = 0; return () => ++i }
export const parseSteps = (text: string): Node => new Steps(text).sequence(null)
