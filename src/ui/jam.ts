// Jam: play the letter keys in time and the steps write themselves.
import type { EditorView } from '@codemirror/view'
import type { Transport } from '../audio/transport.ts'
import { degreeToMidi } from '../lang/theory.ts'
import { SOUNDS } from '../lang/words.ts'
import { scanOf } from './editor.ts'
import type { Literal } from './scan.ts'

const ROWS = ['zxcvbnm,.', 'asdfghjkl', 'qwertyuio']
export const JAM_KEYS = [...ROWS[1]].slice(0, 9)
const STEPS = 16

export class Jam {
  active = false
  tuned = true
  name = ''
  private view: EditorView
  private transport: Transport
  private compile: () => void
  private changed: () => void
  private from = 0
  private grid: string[][] = []
  private down = new Map<string, { bar: number; step: number; idx: number }>()
  private fresh: { t: number }[] = []

  constructor(view: EditorView, transport: Transport, compile: () => void, changed: () => void) {
    this.view = view; this.transport = transport; this.compile = compile; this.changed = changed
  }

  /** The steps the cursor is on, or the first on its line. */
  target(): Literal | null {
    const { state } = this.view, at = state.selection.main.head, line = state.doc.lineAt(at), s = scanOf(state)
    const usable = (l: Literal) => l.name && !['chords', 'rhythm'].includes(l.name) && !/=\s*$/.test(state.sliceDoc(Math.max(0, l.from - 3), l.from))
    return s.literals.find(l => usable(l) && at >= l.from && at <= l.to) ?? s.literals.find(l => usable(l) && l.from >= line.from && l.from <= line.to) ?? null
  }

  start() {
    let l = this.target()
    // Steps that don't fit the 16 grid stay as they are, and you get a new line to play on.
    const old = l && this.read(l)
    if (!l || !old) {
      const { state } = this.view, line = state.doc.lineAt(state.selection.main.head), blank = !line.text.trim()
      const insert = `${blank ? '' : '\n'}${l && SOUNDS[l.name] ? l.name : 'lead'}[${'.'.repeat(STEPS)}]`
      this.view.dispatch({ changes: { from: line.to, insert }, selection: { anchor: line.to + insert.length - 1 } })
      l = this.target()
    }
    if (!l) return
    this.name = l.name
    this.tuned = this.transport.program.sounds[l.name]?.kind !== 'drum' && (l.tuned || !!SOUNDS[l.name])
    this.grid = this.read(l) ?? [Array<string>(STEPS).fill('.')]
    this.from = l.from
    this.active = true
    this.view.contentDOM.blur()
    this.transport.skip = n => this.fresh.some(f => Math.abs(f.t - n.t) < 1 / 48) && n.src.some(s => s[0] > this.from && s[0] <= this.from + this.text().length + 1)
    if (!this.transport.playing) this.transport.play()
    this.changed()
  }

  stop() {
    this.active = false
    this.transport.skip = null
    this.down.clear()
    this.changed()
    this.view.focus()
  }

  /** The steps on a 16 grid, or null if they can't go on one. */
  private read(l: Literal): string[][] | null {
    const out: string[][] = [[]]
    let stacking = false
    for (const c of l.cells) {
      if (c.ch === '+' || stacking) { const b = out.at(-1)!; if (!b.length) return null; b[b.length - 1] += c.ch; stacking = !stacking; continue }
      if (c.kind === 'other') return null
      if (c.kind === 'bar') out.push([]); else out.at(-1)!.push(c.ch)
    }
    if (!out.every(b => b.length === 0 || STEPS % b.length === 0) || out.length > 8) return null
    return out.map(b => (b.length ? b.flatMap(ch => [ch, ...Array<string>(STEPS / b.length - 1).fill(this.tuned && ch !== '.' ? '_' : '.')]) : Array<string>(STEPS).fill('.')))
  }
  private text() { return this.grid.map(b => b.join('')).join(' | ') }
  private write() {
    const l = scanOf(this.view.state).literals.find(l => l.from === this.from)
    if (!l) return this.stop()
    this.view.dispatch({ changes: { from: l.from + 1, to: l.to - 1, insert: this.text() }, userEvent: 'input.jam' })
    this.compile()
  }

  clear() { this.grid = this.grid.map(b => b.map(() => '.')); this.write() }
  /** Twice the room: the bars so far are copied, ready to be varied. */
  double() { if (this.grid.length < 8) { this.grid = [...this.grid, ...this.grid.map(b => [...b])]; this.write() } }

  symbol(key: string, shift: boolean): string | null {
    const k = key.toLowerCase()
    for (const [r, row] of ROWS.entries()) {
      const i = row.indexOf(k)
      if (i < 0) continue
      return this.tuned ? `${i + 1}${r === 0 ? ',' : r === 2 ? "'" : ''}` : shift ? 'X' : 'x'
    }
    return null
  }

  press(key: string, shift = false): boolean {
    const sym = this.symbol(key, shift)
    return sym ? this.put(key, sym) : false
  }

  /** A key on a MIDI keyboard: the number that plays that note over the chord that's sounding. */
  pressNote(midi: number, loud: boolean): boolean {
    if (!this.tuned) return this.put(`midi${midi}`, loud ? 'X' : 'x')
    const { transport } = this, t = Math.round(transport.position() * STEPS) / STEPS, bar = transport.program.bar(Math.floor(t)), centre = transport.program.sounds[this.name]?.centre ?? 60
    const x = t - Math.floor(t), chord = (bar.chords.findLast(c => c.t - Math.floor(t) <= x + 1e-6) ?? bar.chords[0])?.chord ?? null
    for (const acc of [0, -1, 1]) for (const oct of [0, 1, -1, 2, -2, 3, -3]) for (let n = 1; n <= 7; n++) {
      if (degreeToMidi(n, acc, oct, bar.key, chord, centre) === midi) return this.put(`midi${midi}`, `${n}${acc < 0 ? 'b' : acc > 0 ? '#' : ''}${(oct > 0 ? "'" : ',').repeat(Math.abs(oct))}`)
    }
    return false
  }

  private put(key: string, sym: string): boolean {
    if (this.down.has(key)) return true
    const { transport } = this, pos = transport.position(), at = Math.round(pos * STEPS)
    const bar = Math.floor(at / STEPS), step = ((at % STEPS) + STEPS) % STEPS
    // Inside a scene, bars count from the scene's start.
    const { scene, local } = transport.program.where(bar), inside = scene && this.from >= scene.src[0] && this.from <= scene.src[1]
    const idx = (inside ? local : bar) % this.grid.length
    // Keys held down together make a chord.
    const stack = this.tuned && [...this.down.values()].some(d => d.idx === idx && d.step === step) ? `${this.grid[idx][step]}+` : ''
    this.grid[idx][step] = stack + sym
    this.fresh = [...this.fresh.filter(f => f.t > pos - 0.1), { t: at / STEPS }]
    this.write()
    this.down.set(key, { bar, step, idx })
    const n = transport.program.bar(bar).notes.filter(n => Math.abs(n.t - at / STEPS) < 1 / 24 && n.src.some(s => s[0] > this.from && s[0] < this.from + this.text().length + 2))
    for (const x of n) transport.now({ ...x, d: Math.max(x.d, 1 / STEPS) })
    this.changed()
    return true
  }

  release(key: string) {
    const d = this.down.get(key)
    if (!d) return
    this.down.delete(key)
    // Held keys become held notes.
    const held = Math.min(STEPS - d.step - 1, Math.round(this.transport.position() * STEPS) - (d.bar * STEPS + d.step) - 1)
    if (this.tuned && held > 0) {
      for (let i = 1; i <= held; i++) { if (this.grid[d.idx][d.step + i] !== '.') break; this.grid[d.idx][d.step + i] = '_' }
      this.write()
    }
    this.changed()
  }
  isDown(key: string) { return this.down.has(key) }
}
