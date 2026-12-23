import { acceptCompletion, autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, snippetCompletion, type Completion, type CompletionContext } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentLess, insertNewline, toggleComment } from '@codemirror/commands'
import { EditorSelection, EditorState, Prec, RangeSetBuilder, StateEffect, StateField, type Extension, type Range } from '@codemirror/state'
import { Decoration, EditorView, gutter, GutterMarker, hoverTooltip, keymap, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import type { Problem } from '../lang/ast.ts'
import type { Src } from '../lang/pattern.ts'
import type { Track } from '../lang/run.ts'
import { FUNCS, KEYWORDS, MODS, SETTINGS, VALUES, type Sound } from '../lang/words.ts'
import { scan, type Cell, type Literal, type Scan } from './scan.ts'

export type Host = {
  sounds: () => Record<string, Sound>
  preview: (sound: string) => void
  toggle: () => void
  stop: () => void
  launch: (scene: string) => void
}

// ───────── shared state ─────────

export const setProblems = StateEffect.define<Problem[]>()
export const setActive = StateEffect.define<Src[]>()
export const setTracks = StateEffect.define<{ tracks: Track[]; movers: Src[]; views: { at: number; what: string; id: string }[] }>()
export const setScene = StateEffect.define<{ now: string; next: string }>()

let host: Host

const scanField = StateField.define<Scan>({
  create: s => scan(s.doc.toString(), host.sounds()),
  update: (v, tr) => (tr.docChanged ? scan(tr.state.doc.toString(), host.sounds()) : v),
})
export const scanOf = (s: EditorState) => s.field(scanField)

// ───────── colouring and step buttons ─────────

class SliderWidget extends WidgetType {
  x: number; lo: number; hi: number
  constructor(x: number, lo: number, hi: number) { super(); this.x = x; this.lo = lo; this.hi = hi }
  eq(o: SliderWidget) { return o.x === this.x && o.lo === this.lo && o.hi === this.hi }
  // Wide ranges feel right on a log scale, just like the filters they drive.
  get log() { return this.lo > 0 && this.hi / this.lo > 12 }
  toPos(x: number) { return this.log ? Math.log(x / this.lo) / Math.log(this.hi / this.lo) : (x - this.lo) / (this.hi - this.lo) }
  toValue(p: number) { return this.log ? this.lo * (this.hi / this.lo) ** p : this.lo + (this.hi - this.lo) * p }
  toDOM(view: EditorView) {
    const el = document.createElement('input')
    el.type = 'range'; el.min = '0'; el.max = '1'; el.step = '0.001'
    el.className = 'w-slider'
    el.setAttribute('aria-label', 'Slider')
    this.sync(el)
    el.addEventListener('input', () => {
      const w = (el as unknown as { w: SliderWidget }).w
      const at = view.posAtDOM(el), s = scanOf(view.state).sliders.find(s => s.to === at)
      if (!s) return
      const span = Math.abs(w.hi - w.lo)
      view.dispatch({ changes: { from: s.value[0], to: s.value[1], insert: tidy(w.toValue(Number(el.value)), span) }, userEvent: 'input.slide' })
    })
    return el
  }
  sync(el: HTMLInputElement) {
    ;(el as unknown as { w: SliderWidget }).w = this
    const p = Math.min(1, Math.max(0, this.toPos(this.x)))
    if (document.activeElement !== el || Math.abs(Number(el.value) - p) > 0.02) el.value = String(p)
    el.style.setProperty('--p', String(p))
  }
  updateDOM(dom: HTMLElement) { this.sync(dom as HTMLInputElement); return true }
  ignoreEvent() { return true }
}

class SwitchWidget extends WidgetType {
  on: boolean
  constructor(on: boolean) { super(); this.on = on }
  eq(o: SwitchWidget) { return o.on === this.on }
  toDOM(view: EditorView) {
    const el = document.createElement('button')
    el.className = 'w-switch'
    el.setAttribute('role', 'switch')
    el.setAttribute('aria-checked', String(this.on))
    el.setAttribute('aria-label', 'Switch')
    el.onclick = () => {
      const at = view.posAtDOM(el), t = scanOf(view.state).toggles.find(t => t.to === at)
      if (t) view.dispatch({ changes: { from: t.from, to: t.to, insert: `toggle(${!t.on})` }, userEvent: 'input.toggle' })
    }
    return el
  }
  updateDOM(dom: HTMLElement) { dom.setAttribute('aria-checked', String(this.on)); return true }
  ignoreEvent() { return true }
}

/** A tiny live graph of a value that moves. The stage draws into it. */
class MoverWidget extends WidgetType {
  key: string
  constructor(key: string) { super(); this.key = key }
  eq(o: MoverWidget) { return o.key === this.key }
  toDOM() {
    const c = document.createElement('canvas')
    c.className = 'w-mover'; c.width = 88; c.height = 32
    c.dataset.key = this.key
    return c
  }
  updateDOM(dom: HTMLElement) { dom.dataset.key = this.key; return true }
}

class CountWidget extends WidgetType {
  text: string; odd: boolean
  constructor(text: string, odd: boolean) { super(); this.text = text; this.odd = odd }
  eq(o: CountWidget) { return o.text === this.text && o.odd === this.odd }
  toDOM() {
    const s = document.createElement('span')
    s.className = this.odd ? 'w-count odd' : 'w-count'
    s.textContent = this.text
    return s
  }
}

const cellClass: Record<Cell['kind'], string> = { hit: 'st hit', accent: 'st accent', ghost: 'st ghost', rest: 'st rest', note: 'st note', hold: 'st hold', bar: 'st bar', other: '' }

function decorate(state: EditorState, scene: { now: string; next: string }): DecorationSet {
  const s = scanOf(state), out: Range<Decoration>[] = []
  const mark = (from: number, to: number, cls: string, attributes?: Record<string, string>) => { if (to > from) out.push(Decoration.mark({ class: cls, attributes }).range(from, to)) }
  for (const t of s.tokens) {
    let cls = t.cls
    if (cls === 'tk-scene') {
      const name = state.sliceDoc(t.from, t.to)
      if (name === scene.now) cls += ' now'
      if (name === scene.next) cls += ' next'
    }
    mark(t.from, t.to, cls, cls.startsWith('tk-scene') ? { title: 'Launch this scene' } : cls === 'tk-dice' ? { title: state.sliceDoc(t.from, t.to) === 'dice' ? 'Roll again' : 'Try another order' } : undefined)
  }
  const cursor = state.selection.main.head
  for (const l of s.literals) {
    let inBar = 0
    for (const c of l.cells) {
      if (c.kind === 'bar') inBar = -1
      const beat = l.bars.every(b => b % 4 === 0 && b > 4) && inBar % 4 === 0 && c.kind !== 'bar' && c.kind !== 'other' ? ' beat' : ''
      const cls = cellClass[c.kind]
      if (cls) mark(c.from, c.to, cls + beat, c.kind === 'note' ? { style: `--n:${noteHeight(c.ch)}` } : undefined)
      inBar++
    }
    // Counting to 16 is a computer's job.
    const odd = l.bars.some(b => b >= 7 && b % 2 === 1) && !/[<{]/.test(state.sliceDoc(l.from, l.to))
    const here = cursor > l.from && cursor < l.to
    if (here || (odd && l.bars.some(b => b === 15 || b === 17))) {
      const text = l.bars.length > 6 && new Set(l.bars).size === 1 ? `${l.bars.length} bars of ${l.bars[0]}` : l.bars.join(' | ')
      out.push(Decoration.widget({ widget: new CountWidget(`${text}${l.bars.length === 1 ? (l.bars[0] === 1 ? ' step' : ' steps') : ''}`, odd), side: 1 }).range(l.to))
    }
  }
  for (const w of s.sliders) out.push(Decoration.widget({ widget: new SliderWidget(w.x, w.lo, w.hi), side: 1 }).range(w.to))
  for (const w of s.toggles) out.push(Decoration.widget({ widget: new SwitchWidget(w.on), side: 1 }).range(w.to))
  return Decoration.set(out, true)
}

/** 0–1: how high up its cell a note sits. */
function noteHeight(ch: string): string {
  const n = Number(ch[0]) + (ch.match(/'/g)?.length ?? 0) * 7 - (ch.match(/,/g)?.length ?? 0) * 7
  return (Math.min(14, Math.max(-5, n) + 5) / 19).toFixed(2)
}

const sceneField = StateField.define<{ now: string; next: string }>({
  create: () => ({ now: '', next: '' }),
  update: (v, tr) => { for (const e of tr.effects) if (e.is(setScene)) v = e.value; return v },
})
const paint = StateField.define<DecorationSet>({
  create: s => decorate(s, s.field(sceneField)),
  update: (v, tr) => (tr.docChanged || tr.selection || tr.effects.some(e => e.is(setScene)) ? decorate(tr.state, tr.state.field(sceneField)) : v),
  provide: f => EditorView.decorations.from(f),
})

// ───────── what is sounding now ─────────

const on = Decoration.mark({ class: 'on' })
const activeField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(v, tr) {
    v = v.map(tr.changes)
    for (const e of tr.effects) if (e.is(setActive)) {
      const b = new RangeSetBuilder<Decoration>(), len = tr.state.doc.length
      let last = -1
      for (const [from, to] of e.value) if (from >= last && to <= len && to > from) { b.add(from, to, on); last = to }
      v = b.finish()
    }
    return v
  },
  provide: f => EditorView.decorations.from(f),
})

// ───────── problems and drawings, under the line ─────────

class ProblemWidget extends WidgetType {
  p: Problem
  constructor(p: Problem) { super(); this.p = p }
  eq(o: ProblemWidget) { return o.p.msg === this.p.msg && o.p.fix === this.p.fix }
  toDOM(view: EditorView) {
    // The editor can't see margins, so spacing is padding on a wrapper.
    const box = document.createElement('div'), el = document.createElement('div')
    box.className = 'w-pad'
    el.className = 'w-problem'
    box.append(el)
    const msg = document.createElement('span')
    msg.textContent = this.p.msg
    el.append(msg)
    if (this.p.fix !== undefined) {
      const b = document.createElement('button')
      b.textContent = this.p.fix ? `Change to ${this.p.fix}` : 'Remove it'
      b.onmousedown = e => {
        e.preventDefault()
        let hit: Src | null = null
        view.state.field(problemField).marks.between(0, view.state.doc.length, (from, to) => { hit ??= [from, to] })
        if (hit) view.dispatch({ changes: { from: hit[0], to: hit[1], insert: this.p.fix } })
        view.focus()
      }
      el.append(b)
    }
    return box
  }
}

class DrawingWidget extends WidgetType {
  what: string; id: string
  constructor(what: string, id: string) { super(); this.what = what; this.id = id }
  eq(o: DrawingWidget) { return o.what === this.what && o.id === this.id }
  toDOM() {
    const c = document.createElement('canvas')
    c.className = `w-drawing ${this.what}`
    c.dataset.what = this.what
    c.dataset.id = this.id
    const box = document.createElement('div')
    box.className = 'w-pad'
    box.append(c)
    return box
  }
  get estimatedHeight() { return this.what === 'notes' ? 132 : 76 }
}

const problemField = StateField.define<{ marks: DecorationSet; blocks: DecorationSet }>({
  create: () => ({ marks: Decoration.none, blocks: Decoration.none }),
  update(v, tr) {
    v = { marks: v.marks.map(tr.changes), blocks: v.blocks.map(tr.changes) }
    for (const e of tr.effects) if (e.is(setProblems)) {
      const len = tr.state.doc.length
      const ps = e.value.slice(0, 3).map(p => {
        const from = Math.min(p.src[0], len), to = Math.min(len, Math.max(p.src[1], from + 1))
        return { p, from: Math.min(from, Math.max(0, to - 1)), to }
      }).sort((a, b) => a.from - b.from)
      v = {
        marks: Decoration.set(ps.filter(x => x.to > x.from).map(x => Decoration.mark({ class: 'bad' }).range(x.from, x.to)), true),
        blocks: Decoration.set(ps.map(x => Decoration.widget({ widget: new ProblemWidget(x.p), block: true, side: 1 }).range(tr.state.doc.lineAt(x.from).to)), true),
      }
    }
    return v
  },
  provide: f => [EditorView.decorations.from(f, v => v.marks), EditorView.decorations.from(f, v => v.blocks)],
})

type Margin = { line: number; tracks: Track[] }
const trackField = StateField.define<{ margin: Margin[]; blocks: DecorationSet; movers: DecorationSet }>({
  create: () => ({ margin: [], blocks: Decoration.none, movers: Decoration.none }),
  update(v, tr) {
    if (tr.docChanged) v = {
      margin: v.margin.map(m => ({ ...m, line: tr.changes.mapPos(m.line) })),
      blocks: v.blocks.map(tr.changes), movers: v.movers.map(tr.changes),
    }
    for (const e of tr.effects) if (e.is(setTracks)) {
      const { doc } = tr.state, lines = new Map<number, Track[]>()
      for (const t of e.value.tracks) if (t.src[0] <= doc.length) { const l = doc.lineAt(t.src[0]).from; lines.set(l, [...(lines.get(l) ?? []), t]) }
      v = {
        margin: [...lines].map(([line, tracks]) => ({ line, tracks })),
        blocks: Decoration.set(e.value.views.filter(x => x.at <= doc.length).map(x => Decoration.widget({ widget: new DrawingWidget(x.what, x.id), block: true, side: 2 }).range(doc.lineAt(x.at).to)), true),
        movers: Decoration.set(e.value.movers.filter(m => m[1] <= doc.length).map(m => Decoration.widget({ widget: new MoverWidget(m.join()), side: 1 }).range(m[1])), true),
      }
    }
    return v
  },
  provide: f => [EditorView.decorations.from(f, v => v.blocks), EditorView.decorations.from(f, v => v.movers)],
})

// ───────── margin: one dot per line that sounds ─────────

class Dot extends GutterMarker {
  state: string; id: string
  constructor(state: string, id: string) { super(); this.state = state; this.id = id }
  eq(o: Dot) { return o.state === this.state && o.id === this.id }
  toDOM() {
    const b = document.createElement('button')
    b.className = `dot ${this.state}`
    b.dataset.id = this.id
    b.tabIndex = -1
    b.title = this.state === 'off' ? 'Unmute' : 'Mute (Shift-click for solo)'
    b.setAttribute('aria-label', b.title)
    return b
  }
}
const margin = gutter({
  class: 'margin',
  lineMarker(view, line) {
    const m = view.state.field(trackField).margin.find(m => m.line === line.from)
    if (!m) return null
    return new Dot(m.tracks.every(t => t.mute) ? 'off' : m.tracks.some(t => t.solo) ? 'solo' : m.tracks.every(t => t.muted) ? 'hushed' : 'live', m.tracks[0].id)
  },
  lineMarkerChange: u => u.docChanged || u.transactions.some(t => t.effects.some(e => e.is(setTracks))),
  domEventHandlers: {
    mousedown(view, line, event) {
      const m = view.state.field(trackField).margin.find(m => m.line === line.from)
      if (!m) return false
      event.preventDefault()
      switchTracks(view, line.from, (event as MouseEvent).shiftKey ? 'solo' : 'mute')
      return true
    },
  },
})

/** Mute and solo live in the code, so undo and sharing just work. */
export function switchTracks(view: EditorView, line: number, word: 'mute' | 'solo') {
  const m = view.state.field(trackField).margin.find(m => m.line === line)
  if (!m) return
  const text = view.state.doc.toString(), off = m.tracks.every(t => t[word])
  const changes = m.tracks.flatMap((t): { from: number; to?: number; insert?: string }[] => {
    let end = t.src[1]
    // Walk along the chain that hangs off this sound.
    for (;;) {
      const next = /^\s*\.[A-Za-z_]\w*/.exec(text.slice(end))
      if (!next) break
      if (off && next[0].trim() === `.${word}`) return [{ from: end, to: end + next[0].length + (text.slice(end + next[0].length).startsWith('()') ? 2 : 0) }]
      end += next[0].length
      if (text[end] === '(' || text[end] === '[') end = closing(text, end) + 1
    }
    return off ? [] : [{ from: t.src[1], insert: `.${word}` }]
  })
  if (changes.length) view.dispatch({ changes, userEvent: 'input' })
}

function closing(text: string, at: number): number {
  let d = 0
  for (let i = at; i < text.length; i++) {
    if ('([{'.includes(text[i])) d++
    if (')]}'.includes(text[i]) && --d === 0) return i
  }
  return text.length - 1
}

// ───────── hands on the code ─────────

/** Format a number with a sensible amount of precision for how it's being used. */
export function tidy(x: number, span: number): string {
  const digits = span >= 50 ? 0 : span >= 5 ? 1 : span > 1 ? 2 : 3
  return String(Number(x.toFixed(digits)))
}

function nudge(text: string, steps: number, fine = false): string {
  const k = text.endsWith('k'), body = k ? text.slice(0, -1) : text, x = parseFloat(body)
  const places = body.includes('.') ? body.split('.')[1].length : 0
  if (!places && !k && x >= 20 && !fine) {
    // Big whole numbers are mostly frequencies: move by proportion.
    const next = Math.round(x * 1.03 ** steps)
    return String(Math.max(1, next === x ? x + Math.sign(steps) : next))
  }
  const unit = places ? 10 ** -Math.min(places, 2) : 1
  const next = x + steps * unit
  return `${Number(Math.max(0, next).toFixed(Math.max(places, places ? 1 : 0)))}${k ? 'k' : ''}`
}

export function reroll(view: EditorView, d: Scan['dice'][number]) {
  if (!d.seed) return
  const n = String(1 + Math.floor(Math.random() * 999))
  view.dispatch({ changes: { from: d.seed[0], to: d.seed[1], insert: d.what === 'bare' ? `(${n})` : n }, userEvent: 'input.roll' })
}

const hands = ViewPlugin.define(() => ({}), {
  eventHandlers: {
    mousedown(e, view) {
      if (e.button || e.altKey || e.metaKey || e.ctrlKey || e.detail > 1) return
      const el = e.target as HTMLElement
      // Shift selects text as usual, except on a drum step, where it means loud.
      if (e.shiftKey && !el.closest('.st.hit, .st.rest, .st.accent, .st.ghost')) return
      if (el.closest('.w-slider, .w-switch, .w-problem')) return
      const s = scanOf(view.state)
      const rect = (a: number, b: number) => { const p = view.coordsAtPos(a, 1), q = view.coordsAtPos(b, -1); return p && q && e.clientX >= p.left && e.clientX < q.right && e.clientY >= p.top && e.clientY <= p.bottom }
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
      if (pos === null) return

      if (el.closest('.tk-dice')) {
        const d = s.dice.find(d => pos >= d.from && pos <= d.to)
        if (d) { e.preventDefault(); reroll(view, d) }
        return
      }
      if (el.closest('.tk-scene')) {
        const d = s.scenes.find(d => pos >= d.from && pos <= d.to)
        if (d) { e.preventDefault(); host.launch(d.name) }
        return
      }
      for (const l of s.literals) {
        if (pos < l.from || pos > l.to) continue
        const cell = l.cells.find(c => c.kind !== 'bar' && c.kind !== 'other' && rect(c.from, c.to))
        if (cell && e.shiftKey && l.tuned) return
        if (cell) return l.tuned ? drawNotes(view, e, l, cell) : paintHits(view, e, l, cell)
      }
      const n = s.numbers.find(n => rect(n[0], n[1]))
      if (n) scrub(view, e, n)
    },
  },
})

let gesture = false
/** CodeMirror only merges unnamed changes into one undo step, so only the first of a drag gets a name. */
const as = (event: string) => (gesture ? {} : { userEvent: event })

function drag(e: MouseEvent, move: (e: MouseEvent) => void, up?: (moved: boolean) => void) {
  let moved = false
  const onMove = (m: MouseEvent) => { if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 3) moved = true; if (moved) { move(m); gesture = true } }
  const onUp = () => { removeEventListener('mousemove', onMove); removeEventListener('mouseup', onUp); document.body.classList.remove('dragging'); gesture = false; up?.(moved) }
  addEventListener('mousemove', onMove)
  addEventListener('mouseup', onUp)
}

/** Click a step to switch it; keep the button down to paint along the row. */
function paintHits(view: EditorView, e: MouseEvent, l: Literal, cell: Cell) {
  if (cell.kind === 'hold') return
  e.preventDefault()
  const loud = e.shiftKey, brush = loud ? (cell.kind === 'accent' ? 'x' : 'X') : cell.kind === 'rest' ? 'x' : '.'
  const put = (c: Cell, ch: string) => view.dispatch({ changes: { from: c.from, to: c.to, insert: ch }, selection: EditorSelection.cursor(c.from + 1), ...as('input.step') })
  put(cell, brush)
  view.focus()
  const seen = new Set([cell.from])
  gesture = true
  drag(e, m => {
    const lit = scanOf(view.state).literals.find(x => x.from === l.from)
    for (const c of lit?.cells ?? []) {
      if (seen.has(c.from) || !['hit', 'accent', 'ghost', 'rest'].includes(c.kind)) continue
      const p = view.coordsAtPos(c.from, 1), q = view.coordsAtPos(c.to, -1)
      if (p && q && m.clientX >= p.left && m.clientX < q.right && Math.abs(m.clientY - (p.top + p.bottom) / 2) < 40) { seen.add(c.from); if (c.ch !== brush) put(c, brush) }
    }
  })
}

/** Drag a note up or down to change it. Drag off the bottom to clear it. */
function drawNotes(view: EditorView, e: MouseEvent, l: Literal, cell: Cell) {
  e.preventDefault()
  view.focus()
  view.dispatch({ selection: EditorSelection.cursor(cell.to) })
  const start = cell.kind === 'note' ? Number(cell.ch[0]) : 0, tail = cell.kind === 'note' ? cell.ch.slice(1) : ''
  let shown = cell.ch
  const put = (n: number) => {
    const next = n < 1 ? '.' : `${Math.min(9, n)}${tail}`
    if (next === shown) return
    view.dispatch({ changes: { from: cell.from, to: cell.from + shown.length, insert: next }, selection: EditorSelection.cursor(cell.from + next.length), ...as('input.step') })
    shown = next
  }
  if (cell.kind === 'rest') put(near(l, cell))
  const base = cell.kind === 'rest' ? Number(shown) : start
  document.body.classList.add('dragging')
  drag(e, m => put(base + Math.round((e.clientY - m.clientY) / 11)), () => document.body.classList.remove('dragging'))
}

/** A rest you click takes the pitch of the note before it. */
function near(l: Literal, cell: Cell): number {
  const before = l.cells.filter(c => c.kind === 'note' && c.from < cell.from).at(-1) ?? l.cells.find(c => c.kind === 'note')
  return before ? Number(before.ch[0]) || 1 : 1
}

function scrub(view: EditorView, e: MouseEvent, n: Src) {
  const from = n[0], original = view.state.sliceDoc(...n)
  let shown = original
  drag(e, m => {
    document.body.classList.add('dragging')
    const next = nudge(original, Math.round((m.clientX - e.clientX + e.clientY - m.clientY) / 5))
    if (next === shown) return
    view.dispatch({ changes: { from, to: from + shown.length, insert: next }, selection: EditorSelection.range(from, from + next.length), ...as('input.scrub') })
    shown = next
  })
}

const nudgeAtCursor = (dir: number) => (view: EditorView) => {
  const at = view.state.selection.main.head, s = scanOf(view.state)
  const n = s.numbers.find(n => at >= n[0] && at <= n[1])
  const cell = n ? null : s.literals.flatMap(l => l.cells).find(c => c.kind === 'note' && at >= c.from && at <= c.to)
  const src: Src | null = n ?? (cell ? [cell.from, cell.from + 1] : null)
  if (!src) return false
  const old = view.state.sliceDoc(...src), next = cell ? String(Math.min(9, Math.max(1, Number(old) + dir))) : nudge(old, dir)
  view.dispatch({ changes: { from: src[0], to: src[1], insert: next }, selection: EditorSelection.cursor(src[0] + next.length), userEvent: 'input.nudge' })
  return true
}

// ───────── completion and help ─────────

const plain = (s: string) => s.replace(/`/g, '')
function info(about: string, eg: string) {
  return () => {
    const el = document.createElement('div')
    el.className = 'tip'
    const p = document.createElement('p'), c = document.createElement('code')
    p.textContent = plain(about); c.textContent = eg
    el.append(p, c)
    return el
  }
}

function complete(ctx: CompletionContext) {
  const word = ctx.matchBefore(/[A-Za-z_]\w*/), from = word?.from ?? ctx.pos
  const before = ctx.state.sliceDoc(Math.max(0, from - 1), from), s = scanOf(ctx.state)
  if (s.tokens.some(t => t.cls === 'tk-comment' && ctx.pos > t.from && ctx.pos <= t.to)) return null
  const lit = s.literals.find(l => ctx.pos > l.from && ctx.pos < l.to)
  if (lit) {
    if (!word || /^[xXo]+$/.test(word.text)) return null
    const options = s.names.filter(n => n.kind === 'value').map((n): Completion => ({ label: n.name, type: 'own' }))
    return options.length ? { from, options } : null
  }
  const own = s.names.map((n): Completion => ({ label: n.name, type: 'own', detail: n.kind === 'fn' ? 'yours' : 'your value', apply: undefined }))
  if (before === '.' && ctx.state.sliceDoc(from - 2, from - 1) !== '.') {
    const options = Object.entries(MODS).map(([k, m]) => {
      const args = m.eg.slice(1 + k.length)
      const template = args ? `${k}${args.replace(/^([([])(.*)([)\]])$/, (_, a, b, c) => `${a}\${${b.replace(/[{}]/g, '')}}${c}`)}` : k
      return snippetCompletion(template, { label: k, type: m.group, info: info(m.about, m.eg) })
    })
    return { from, options: [...options, ...own.filter(o => o.detail === 'yours')], validFor: /^\w*$/ }
  }
  if (!word && !ctx.explicit) return null
  const sound = Object.entries(host.sounds()).map(([k, v]) => snippetCompletion(`${k}[\${}]`, {
    label: k, type: 'sound', detail: 'sound',
    // Hearing it is the best description.
    info: () => { host.preview(k); return info(v.about, `${k}[${v.kind === 'drum' ? 'x...x...' : v.kind === 'slice' ? '12345678' : '1.3.5.3.'}]`)() },
  }))
  const other = [SETTINGS, FUNCS, VALUES, KEYWORDS].flatMap((g, i) => Object.entries(g).map(([k, w]): Completion => {
    const c: Completion = { label: k, type: 'word', info: info(w.about, w.eg) }
    if (i === 0) return snippetCompletion(`${k} = \${}`, c)
    if (i === 1) return snippetCompletion(k === 'slider' ? 'slider(${0.5}, 0, 1)' : k === 'toggle' ? 'toggle(true)' : k === 'dice' ? 'dice(${1})' : `${k}(\${})`, c)
    if (k === 'fn') return snippetCompletion('fn ${name}(notes) {\n  saw(notes)${}\n}', c)
    if (k === 'scene') return snippetCompletion('scene ${name}(8) {\n  ${}\n}', c)
    if (k === 'if') return snippetCompletion('if bar % 4 == 3 {\n  ${}\n}', c)
    if (k === 'for') return snippetCompletion('for i in 0..${4} {\n  ${}\n}', c)
    return c
  }))
  return { from, options: [...sound, ...own, ...other], validFor: /^\w*$/ }
}

const help = hoverTooltip((view, pos) => {
  const t = scanOf(view.state).tokens.find(t => pos >= t.from && pos <= t.to)
  if (!t || t.cls === 'tk-num') return null
  const w = view.state.sliceDoc(t.from, t.to), sound = host.sounds()[w]
  const found = t.cls === 'tk-mod' && MODS[w] ? MODS[w] : sound ? { about: sound.about, eg: `${w}[${sound.kind === 'drum' ? 'x...x...' : '1.3.5.3.'}]` }
    : MODS[w] ?? SETTINGS[w] ?? FUNCS[w] ?? VALUES[w] ?? KEYWORDS[w] ?? (w === 'over' ? { about: 'How many bars a movement takes.', eg: '200~2k over 4' } : null)
  return found ? { pos: t.from, end: t.to, above: true, create: () => ({ dom: info(found.about, found.eg)() }) } : null
}, { hoverTime: 450 })

function newline(view: EditorView): boolean {
  const { state } = view, at = state.selection.main
  if (!at.empty) return insertNewline(view)
  const line = state.doc.lineAt(at.head), before = line.text.slice(0, at.head - line.from), after = line.text.slice(at.head - line.from)
  const indent = /^\s*/.exec(before)![0], opens = /[{(]\s*$/.test(before), closes = /^\s*[})]/.test(after)
  const inner = opens ? `${indent}  ` : indent
  view.dispatch({ changes: { from: at.head, insert: `\n${inner}${opens && closes ? `\n${indent}` : ''}` }, selection: EditorSelection.cursor(at.head + 1 + inner.length), scrollIntoView: true, userEvent: 'input' })
  return true
}

export function createEditor(parent: HTMLElement, doc: string, h: Host, onUpdate: (u: ViewUpdate) => void): EditorView {
  host = h
  const keys = Prec.highest(keymap.of([
    { key: 'Mod-Enter', run: () => (h.toggle(), true) },
    { key: 'Mod-.', run: () => (h.stop(), true) },
    { key: 'Alt-ArrowUp', run: nudgeAtCursor(1) },
    { key: 'Alt-ArrowDown', run: nudgeAtCursor(-1) },
    { key: 'Mod-/', run: toggleComment },
    { key: 'Alt-m', run: v => (switchTracks(v, v.state.doc.lineAt(v.state.selection.main.head).from, 'mute'), true) },
    { key: 'Alt-s', run: v => (switchTracks(v, v.state.doc.lineAt(v.state.selection.main.head).from, 'solo'), true) },
    { key: 'Tab', run: acceptCompletion },
    { key: 'Tab', run: v => { v.dispatch(v.state.replaceSelection('  ')); return true }, shift: indentLess },
  ]))
  const extensions: Extension[] = [
    keys, scanField, sceneField, Prec.highest(activeField), paint, problemField, trackField, margin, hands, help,
    EditorState.languageData.of(() => [{ commentTokens: { line: '//' }, closeBrackets: { brackets: ['(', '[', '{'] } }]),
    // Painting a row or dragging a number is one thing to undo.
    history({ joinToEvent: (_tr, adjacent) => adjacent || gesture }), closeBrackets(), autocompletion({ override: [complete], icons: false }),
    keymap.of([{ key: 'Enter', run: newline }]),
    keymap.of([...closeBracketsKeymap, ...completionKeymap, ...defaultKeymap, ...historyKeymap]),
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off', 'aria-label': 'Code' }),
    EditorView.updateListener.of(onUpdate),
  ]
  return new EditorView({ parent, state: EditorState.create({ doc, extensions }) })
}
