// Text → syntax tree. C-shaped blocks and calls, no semicolons needed.
import { Oops, type Ast, type Expr, type Param, type Scene, type Stmt } from './ast.ts'
import type { Src } from './pattern.ts'
import { Steps } from './steps.ts'
import { FUNCS, MODS, SETTINGS, VALUES, type Sound } from './words.ts'

const NAME = /[A-Za-z_][A-Za-z0-9_]*/y
const NUMBER = /(?:\d+(?:\.\d+)?|\.\d+)(k(?![A-Za-z0-9_]))?/y
const RESERVED = new Set(['fn', 'scene', 'if', 'else', 'for', 'in', 'match', 'let', 'mut', 'return', 'true', 'false', 'and', 'or', 'not', 'over'])

/** Binary operators, loosest first. */
const LEVELS: [ops: RegExp, name: string][] = [
  [/\|\||or(?![A-Za-z0-9_])/y, 'or'],
  [/&&|and(?![A-Za-z0-9_])/y, 'and'],
  [/==|!=|<=|>=|<|>/y, 'compare'],
  [/over(?![A-Za-z0-9_])/y, 'over'],
  [/\.\.=?/y, 'range'],
  [/[+-]/y, 'add'],
  [/[*/%]/y, 'mul'],
  [/~/y, 'wave'],
]

export class Parser {
  text: string
  source: string
  pos = 0
  ids = 0
  /** Dice in the steps are numbered apart, so writing something else does not roll them again. */
  private rolls = 0
  /** Inside ( ), line breaks don't end anything. */
  private loose = 0
  private sounds: Record<string, Sound>
  private ast: Ast = { body: [], scenes: [], song: [], literals: [] }

  constructor(source: string, sounds: Record<string, Sound>) {
    // Comments become spaces so every position still matches the editor.
    this.text = source.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
    this.source = source
    this.sounds = sounds
  }

  private id = () => ++this.ids
  private re(r: RegExp) { r.lastIndex = this.pos; return r.exec(this.text) }
  private sp() {
    const r = this.loose ? /\s*/y : /[^\S\n]*/y
    this.pos += this.re(r)![0].length
  }
  private nl() { this.pos += this.re(/[\s;]*/y)![0].length }
  private done() { return this.pos >= this.text.length }
  private is(s: string) { this.sp(); return this.text.startsWith(s, this.pos) }
  private eat(s: string) { if (!this.is(s)) return false; this.pos += s.length; return true }
  private word(): string | null { this.sp(); return this.re(NAME)?.[0] ?? null }
  private eatWord(w: string) { if (this.word() !== w) return false; this.pos += w.length; return true }
  private need(s: string, why: string, open?: Src) {
    if (this.eat(s)) return
    throw new Oops(open ? `This “${this.text[open[0]]}” never gets its “${s}”.` : why, open ?? this.here())
  }
  private here(): Src {
    const m = this.re(NAME)
    return [this.pos, Math.min(this.text.length, this.pos + (m?.[0].length ?? 1))]
  }

  parse(): Ast {
    const floor = /\bbars?\s*(\/\/)\s*(\d+)/.exec(this.source)
    if (floor) throw new Oops('“//” starts a comment here. For whole numbers use floor(bar / 4).', [floor.index, floor.index + floor[0].length], `floor(bar / ${floor[2]})`)
    this.ast.body = this.statements(true)
    if (!this.done()) throw new Oops('This “}” has nothing to close.', this.here(), '')
    for (const s of this.ast.song) if (!this.ast.scenes.some(x => x.name === s.name))
      throw new Oops(`There’s no scene called “${s.name}”.`, s.src)
    return this.ast
  }

  private statements(top: boolean): Stmt[] {
    const out: Stmt[] = []
    for (;;) {
      this.nl()
      if (this.done() || this.text[this.pos] === '}') return out
      const start = this.pos
      const s = this.statement(top)
      if (s) out.push(s)
      this.sp()
      // `kick[x...] hat[xx]` on one line is fine; a stray symbol isn't.
      if (this.pos === start) this.lost()
    }
  }

  private lost(): never {
    const src = this.here(), ch = this.text[this.pos]
    const quoted = /(["'`])([^"'`\n]*)\1/y
    quoted.lastIndex = this.pos
    const q = quoted.exec(this.text)
    if (q) throw new Oops('There are no quotes in this language. Steps go in [ ], and names are just names.', [this.pos, this.pos + q[0].length], this.text[this.pos - 1] === '(' ? undefined : `[${q[2]}]`)
    if (ch === '#') throw new Oops('Comments start with //', src, '//')
    if (ch === '.' && /\d/.test(this.text[this.pos + 1] ?? '')) throw new Oops('A “.” is followed by an effect, like .echo(0.5)', src)
    if (/["'`]/.test(ch)) throw new Oops('There are no quotes in this language. Steps go in [ ], and names are just names.', src)
    if (ch === '.') throw new Oops('A “.” needs something in front of it to act on.', src)
    if (ch === ')' || ch === ']') throw new Oops(`This “${ch}” has nothing to close.`, src, '')
    throw new Oops(`I don’t know what “${this.text.slice(...src)}” means here.`, src)
  }

  private lostNumber() {
    if (this.text[this.pos] === '.' && /\d/.test(this.text[this.pos + 1] ?? '')) this.lost()
  }

  private statement(top: boolean): Stmt | null {
    const from = this.pos, w = this.word()
    const span = (): Src => [from, this.pos]
    if (w === 'fn') return this.fn(from)
    if (w === 'scene') {
      if (!top) throw new Oops('Scenes go at the outer level, not inside other things.', this.here())
      this.ast.scenes.push(this.scene(from))
      return null
    }
    if (w === 'def' || w === 'function' || w === 'func') throw new Oops('Functions start with “fn” here.', this.here(), 'fn')
    if (w === 'const' || w === 'var') throw new Oops('Just write the name: riff = [1.3.]', [this.pos, this.pos + w.length + 1], '')
    if (w === 'while' || w === 'loop') throw new Oops('No need to loop forever: your whole program already runs again every bar. Ask “if bar % 4 == 0”.', this.here())
    if (w === 'elif') throw new Oops('Write “else if”.', this.here(), 'else if')
    if (w === 'return') {
      this.pos += w.length
      this.sp()
      const bare = this.done() || /[\n;}]/.test(this.text[this.pos])
      return { k: 'return', e: bare ? null : this.expr(), src: span() }
    }
    if (w === 'song' && top) {
      const at = this.pos
      this.pos += 4
      if (this.eat('(')) {
        const open: Src = [this.pos - 1, this.pos]
        this.loose++
        while (!this.is(')')) {
          const name = this.word()
          if (!name) { if (this.done()) this.need(')', '', open); throw new Oops('song( ) takes scene names, in order.', this.here()) }
          this.ast.song.push({ name, src: [this.pos, this.pos + name.length] })
          this.pos += name.length
          if (!this.eat(',')) break
        }
        this.loose--
        this.need(')', '', open)
        return null
      }
      this.pos = at
    }

    if (/[.\d]/.test(this.text[this.pos])) this.lostNumber()
    let fresh = false
    if (w === 'let') {
      fresh = true
      this.pos += 3
      this.eatWord('mut')
    }
    const name = this.word()
    if (name && !RESERVED.has(name)) {
      const at = this.pos, nameSrc: Src = [at, at + name.length]
      this.pos += name.length
      this.sp()
      const op = this.re(/([-+*/])?=(?![=>])/y)
      if (op) {
        this.pos += op[0].length
        this.nameable(name, nameSrc)
        this.nlAfterOp()
        const loose = name === 'chords' && this.re(/[A-G][^\n\[\]()]*/y)?.[0].trimEnd()
        if (loose) throw new Oops('Chords go in brackets.', [this.pos, this.pos + loose.length], `[${loose}]`)
        const e: Expr = name === 'key' && !op[1] ? this.key() : this.expr()
        const value: Expr = op[1] ? { k: 'bin', op: op[1], a: { k: 'name', name, src: nameSrc, id: this.id() }, b: e, src: e.src, id: this.id() } : e
        return { k: 'set', name, nameSrc, e: value, fresh, src: span() }
      }
      this.pos = at
    }
    if (fresh) throw new Oops('“let” wants a name and a value: let riff = [1.3.]', this.here())
    const e = this.expr()
    this.pos = e.src[1]
    return { k: 'expr', e, src: span() }
  }

  /** `key = A minor` reads like you'd say it. */
  private key(): Expr {
    this.sp()
    const m = this.re(/[A-Ga-g][#b]?m?(?:[^\S\n]+[a-z]+)?/y), at = this.pos
    if (!m) throw new Oops('A key looks like “A minor” or “F# dorian”.', this.here())
    this.pos += m[0].length
    return { k: 'key', text: m[0].replace(/\s+/g, ' '), src: [at, this.pos], id: this.id() }
  }

  private nameable(name: string, src: Src) {
    if (SETTINGS[name]) return
    if (this.sounds[name]) throw new Oops(`“${name}” is already a sound. Pick another name.`, src)
    if (MODS[name] || VALUES[name] || FUNCS[name]) throw new Oops(`“${name}” already means something. Pick another name.`, src)
    if (/^([xXo]+|[a-g]b?\d?)$/.test(name) && name.length > 1) throw new Oops(`Inside [ ], “${name}” would be read as steps. Pick another name.`, src)
  }

  private fn(from: number): Stmt {
    this.pos += 2
    const name = this.word()
    if (!name || RESERVED.has(name)) throw new Oops('A function needs a name: fn wub(notes) { … }', this.here())
    const nameSrc: Src = [this.pos, this.pos + name.length]
    this.nameable(name, nameSrc)
    if (SETTINGS[name]) throw new Oops(`“${name}” already means something. Pick another name.`, nameSrc)
    this.pos += name.length
    const params = this.eat('(') ? this.params(')') : []
    const body = this.block(`fn ${name}(…)`)
    return { k: 'fn', name, nameSrc, params, body, src: [from, this.pos] }
  }

  private params(close: string): Param[] {
    const open: Src = [this.pos - 1, this.pos], out: Param[] = []
    this.loose++
    while (!this.is(close)) {
      const name = this.word()
      if (!name) { if (this.done()) this.need(close, '', open); throw new Oops('Expected a name here.', this.here()) }
      this.pos += name.length
      out.push({ name, def: this.eat('=') ? this.level(4) : null })
      if (!this.eat(',')) break
    }
    this.need(close, `Expected “${close}” here.`)
    this.loose--
    return out
  }

  private scene(from: number): Scene {
    this.pos += 5
    const name = this.word()
    if (!name) throw new Oops('A scene needs a name and a length: scene drop(8) { … }', this.here())
    const nameSrc: Src = [this.pos, this.pos + name.length]
    if (this.ast.scenes.some(s => s.name === name)) throw new Oops(`There are two scenes called “${name}”.`, nameSrc)
    this.pos += name.length
    let bars = 4
    if (this.eat('(')) {
      this.sp()
      const m = this.re(/\d+/y)
      if (m) { bars = Math.max(1, Number(m[0])); this.pos += m[0].length }
      else if (!this.is(')')) throw new Oops('How many bars? A plain number goes here.', this.here())
      this.need(')', 'Expected “)” after the number of bars.')
    }
    const body = this.block(`scene ${name}(${bars})`)
    return { name, nameSrc, bars, body, src: [from, this.pos] }
  }

  private block(what: string): Expr {
    this.pos += this.re(/\s*/y)![0].length
    const at = this.pos
    if (!this.eat('{')) throw new Oops(`Expected “{” after ${what}.`, this.here())
    const loose = this.loose
    this.loose = 0
    const body = this.statements(false)
    this.loose = loose
    if (this.text[this.pos] !== '}') throw new Oops('This “{” never gets its “}”.', [at, at + 1])
    this.pos++
    return { k: 'block', body, src: [at, this.pos], id: this.id() }
  }

  // ───────── expressions ─────────

  expr(): Expr {
    this.sp()
    return this.level(0)
  }

  private nlAfterOp() { this.pos += this.re(/\s*/y)![0].length }

  private level(i: number): Expr {
    if (i === LEVELS.length) return this.unary()
    let a = this.level(i + 1)
    for (;;) {
      this.sp()
      const m = this.re(LEVELS[i][0])
      if (!m) return a
      // `x.y` is a method, `a..b` a range, `|x|` a closure argument.
      if (LEVELS[i][1] === 'compare' && m[0] === '=') return a
      const op = m[0] === '||' ? 'or' : m[0] === '&&' ? 'and' : m[0]
      this.pos += m[0].length
      this.nlAfterOp()
      if (this.done() || /[)\]},;]/.test(this.text[this.pos])) throw new Oops(`Something is missing after “${m[0]}”.`, [this.pos - 1, this.pos])
      const b = this.level(i + 1)
      a = { k: 'bin', op, a, b, src: [a.src[0], b.src[1]], id: this.id() }
      if (i === 2 || i === 4) {
        this.sp()
        const again = this.re(LEVELS[i][0])
        if (again) throw new Oops('One comparison at a time. Join them with “and”.', [this.pos, this.pos + again[0].length])
      }
    }
  }

  private unary(): Expr {
    this.sp()
    const at = this.pos
    const op = this.text[at] === '-' ? '-' : this.text[at] === '!' ? '!' : this.word() === 'not' ? 'not' : null
    if (!op) return this.postfix()
    this.pos += op.length
    const a = this.unary()
    return { k: 'un', op: op === '-' ? '-' : 'not', a, src: [at, a.src[1]], id: this.id() }
  }

  private postfix(): Expr {
    let e = this.primary()
    for (;;) {
      const back = this.pos
      const ch = this.text[this.pos]
      if (ch === '[' || ch === '(') {
        // Calls hug their name. `kick [x]` with a space works too, on the same line.
        if (ch === '(' && e.k === 'name' && this.sounds[e.name]) {
          const steps = /\(([xXo\d.',_|%\s]*)\)/y
          steps.lastIndex = this.pos
          const m = steps.exec(this.text)
          if (m && /[.|]/.test(m[1])) throw new Oops('Steps go in [ ].', [this.pos, this.pos + m[0].length], `[${m[1]}]`)
        }
        if (ch === '(' ) { e = this.call(e, this.args()); continue }
        e = this.call(e, [this.steps(e.k === 'name' ? e.name : null)])
        continue
      }
      if (ch === ' ' && /^[^\S\n]+\[/.test(this.text.slice(this.pos, this.pos + 40)) && e.k === 'name' && !RESERVED.has(e.name)) {
        this.sp()
        e = this.call(e, [this.steps(e.name)])
        continue
      }
      // A chain can continue on the next line.
      const dot = this.re(/\s*\.(?=[A-Za-z_])/y)
      if (dot) {
        this.pos += dot[0].length
        const name = this.re(NAME)![0], nameSrc: Src = [this.pos, this.pos + name.length]
        this.pos += name.length
        const next = this.text[this.pos]
        const args = next === '(' ? this.args() : next === '[' ? [this.steps(null)] : []
        e = { k: 'method', on: e, name, nameSrc, args, src: [e.src[0], this.pos], id: this.id() }
        continue
      }
      this.pos = back
      return e
    }
  }

  private call(f: Expr, args: Expr[]): Expr {
    return { k: 'call', f, args, nameSrc: f.src, src: [f.src[0], this.pos], id: this.id() }
  }

  private args(): Expr[] {
    const open: Src = [this.pos, this.pos + 1], out: Expr[] = []
    this.pos++
    this.loose++
    while (!this.is(')')) {
      if (this.done()) throw new Oops('This “(” never gets its “)”.', open)
      out.push(this.expr())
      if (!this.eat(',')) break
    }
    if (!this.is(')')) {
      if (this.done()) throw new Oops('This “(” never gets its “)”.', open)
      throw new Oops('Expected “,” or “)” here.', this.here())
    }
    this.pos++
    this.loose--
    return out
  }

  private steps(sound: string | null): Expr {
    const at = this.pos
    const s = new Steps(this.text, at + 1, this.text.length, () => ++this.rolls)
    const node = s.sequence(']')
    if (this.text[s.pos] !== ']') throw new Oops('This “[” never gets its “]”.', [at, at + 1])
    this.pos = s.pos + 1
    const src: Src = [at, this.pos], id = this.id()
    this.ast.literals.push({ src, id, sound: sound && this.sounds[sound] ? sound : null })
    return { k: 'steps', node, src, id }
  }

  private primary(): Expr {
    this.sp()
    const at = this.pos, ch = this.text[at]
    if (this.done()) throw new Oops('Something is missing here.', [Math.max(0, at - 1), at])
    const num = this.re(NUMBER)
    if (num) {
      this.pos += num[0].length
      const percent = this.re(/\s*%(?=\s*(?:[),\n]|$))/y)
      if (percent) throw new Oops('There’s no percent sign here. 0.5 is half.', [at, this.pos + percent[0].length], String(Number((parseFloat(num[0]) / 100).toFixed(4))))
      return { k: 'num', x: parseFloat(num[0]) * (num[1] ? 1000 : 1), src: [at, this.pos], id: this.id() }
    }
    if (ch === '[') return this.steps(null)
    if (ch === '{') return this.block('')
    if (ch === '(') {
      const items = this.args()
      if (items.length === 1) return { ...items[0], src: [at, this.pos] }
      return { k: 'tuple', items, src: [at, this.pos], id: this.id() }
    }
    if (ch === '|') {
      this.pos++
      const params = this.params('|')
      const body = this.is('{') ? this.block('|…|') : this.expr()
      return { k: 'lambda', params, body, src: [at, body.src[1]], id: this.id() }
    }
    const w = this.word()
    if (!w) this.lost()
    if (w === 'if') return this.if()
    if (w === 'for') {
      this.pos += 3
      const name = this.word()
      if (!name || RESERVED.has(name)) throw new Oops('A loop looks like: for i in 0..4 { … }', this.here())
      this.pos += name.length
      if (!this.eatWord('in')) throw new Oops('Expected “in” here: for i in 0..4 { … }', this.here())
      const list = this.expr(), body = this.block('the thing to loop over')
      return { k: 'for', name, list, body, src: [at, this.pos], id: this.id() }
    }
    if (w === 'match') return this.match()
    if (w === 'true' || w === 'false') {
      this.pos += w.length
      return { k: 'bool', b: w === 'true', src: [at, this.pos], id: this.id() }
    }
    if (RESERVED.has(w)) throw new Oops(`“${w}” doesn’t belong here.`, this.here())
    this.pos += w.length
    return { k: 'name', name: w, src: [at, this.pos], id: this.id() }
  }

  private if(): Expr {
    const at = this.pos
    this.pos += 2
    const cond = this.expr()
    this.sp()
    if (this.re(/=(?!=)/y)) throw new Oops('To compare, use “==”.', this.here(), '==')
    const then = this.block('the condition')
    const back = this.pos
    this.nl()
    let other: Expr | null = null
    if (this.eatWord('else')) other = this.word() === 'if' ? this.if() : this.block('else')
    else if (this.word() === 'elif') throw new Oops('Write “else if”.', this.here(), 'else if')
    else this.pos = back
    return { k: 'if', cond, then, other, src: [at, this.pos], id: this.id() }
  }

  private match(): Expr {
    const at = this.pos
    this.pos += 5
    const on = this.expr()
    this.pos += this.re(/\s*/y)![0].length
    const open: Src = [this.pos, this.pos + 1]
    if (!this.eat('{')) throw new Oops('Expected “{” here: match bar { 0 => … }', this.here())
    const arms: { when: (Expr | null)[]; body: Expr }[] = []
    const loose = this.loose
    this.loose = 0
    for (;;) {
      this.pos += this.re(/[\s,;]*/y)![0].length
      if (this.done()) throw new Oops('This “{” never gets its “}”.', open)
      if (this.eat('}')) break
      const when: (Expr | null)[] = []
      do {
        if (this.word() === '_') { this.pos++; when.push(null) }
        else when.push(this.level(3))
      } while (this.eat('|'))
      if (!this.eat('=>')) throw new Oops('Expected “=>” here: 0..4 => kick[x...]', this.here())
      this.nlAfterOp()
      arms.push({ when, body: this.expr() })
    }
    this.loose = loose
    return { k: 'match', on, arms, src: [at, this.pos], id: this.id() }
  }
}
