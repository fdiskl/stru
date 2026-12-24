// The stage behind the code. The music comes in from the right and lands on
// the line that plays it. The colour of the room is the harmony: unless you
// pick otherwise, one hue per step round the circle of fifths.
import type { EditorView } from '@codemirror/view'
import type { Transport } from '../audio/transport.ts'
import type { Src } from '../lang/pattern.ts'
import type { Bar, Note, Track } from '../lang/run.ts'
import type { Chord } from '../lang/theory.ts'
import { CLASSIC, field, type Colours } from '../lang/colours.ts'

export type Look = { dark: boolean }
const BARS = 2.2

const css = ([l, c, h]: number[], a = 1) => `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)}${a < 1 ? ` / ${a}` : ''})`

export class Stage {
  canvas: HTMLCanvasElement
  g: CanvasRenderingContext2D
  view: EditorView
  transport: Transport
  /** Program position → current text position, while the text has moved on. */
  map: (pos: number) => number = p => p
  dark = false
  colours: Colours = CLASSIC
  /** The colours were just changed by hand: show them at once, without a sweep. */
  private snap = false
  onActive: (srcs: Src[]) => void = () => {}
  onBar: (bar: number, b: Bar) => void = () => {}
  private hits: { x: number; y: number; at: number; size: number; drum: boolean }[] = []
  private seen = new Set<string>()
  private wipe = { from: [0.83, 0.12, 55], to: [0.83, 0.12, 55], at: -1e9 }
  private last = -1
  private lastBar = -1
  private wave = new Float32Array(1024)
  private calm = matchMedia('(prefers-reduced-motion: reduce)')

  constructor(canvas: HTMLCanvasElement, view: EditorView, transport: Transport) {
    this.canvas = canvas
    this.g = canvas.getContext('2d')!
    this.view = view
    this.transport = transport
    const loop = () => { this.draw(performance.now()); requestAnimationFrame(loop) }
    requestAnimationFrame(loop)
  }

  recolour(colours: Colours) { this.colours = colours; this.snap = true }

  /** Where a track's lane is on screen. */
  private lane(src: Src, cache: Map<string, [number, number] | null>): [number, number] | null {
    const key = src.join()
    let y = cache.get(key)
    if (y !== undefined) return y
    const { view } = this, len = view.state.doc.length, a = this.map(src[0]), b = this.map(src[1])
    if (a > len || b > len) y = null
    else {
      const top = view.lineBlockAt(a).top + view.documentTop
      const end = view.lineBlockAt(b), last = Array.isArray(end.type) ? end.type[0] : end
      y = [top, Math.max(top + 24, last.top + view.documentTop + view.defaultLineHeight)]
    }
    cache.set(key, y)
    return y
  }

  /** A note belongs to the line its steps are written on, even when the
   *  instrument that plays them is defined somewhere else. */
  private home(n: Note, b: Bar, cache: Map<string, [number, number] | null>): [number, number] | null {
    const track = b.tracks.find(t => t.id === n.track)
    if (!track) return null
    const lit = n.lit ? this.literals().get(n.lit) : undefined
    return this.lane(lit && (lit[0] < track.src[0] || lit[1] > track.src[1]) ? lit : track.src, cache)
  }
  private lits: { of: unknown; map: Map<number, Src> } = { of: null, map: new Map() }
  private literals() {
    const { ast } = this.transport.program
    if (this.lits.of !== ast) this.lits = { of: ast, map: new Map(ast.literals.map(l => [l.id, l.src])) }
    return this.lits.map
  }

  private draw(now: number) {
    const { canvas, g, transport } = this, dpr = Math.min(2, devicePixelRatio || 1)
    const W = innerWidth, H = innerHeight
    if (canvas.width !== W * dpr || canvas.height !== H * dpr) { canvas.width = W * dpr; canvas.height = H * dpr }
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    const { program } = transport, pos = transport.position(), c = Math.floor(pos)
    const code = this.view.scrollDOM.getBoundingClientRect()
    const wide = W > 820
    const x0 = wide ? Math.round(code.right) : W + 1, perBar = Math.max(1, (W - x0) / BARS)
    const X = (t: number) => x0 + (t - pos) * perBar
    const bar = program.bar(c)

    // ── the room ──
    // A song may bring its own colours, and change them from scene to scene.
    const changes = [c - 1, c, c + 1, c + 2, c + 3].flatMap(b => (b < 0 ? [] : program.bar(b).chords.map(ch => ({ ...ch, colours: program.bar(b).colours ?? this.colours }))))
    const colours = bar.colours ?? this.colours
    const paint = (ch: Chord | null, with_: Colours = colours) => field(ch, bar.key.root, this.dark, with_)
    const current = changes.findLast(ch => ch.t <= pos + 1e-6) ?? null
    const target = paint(current?.chord ?? null)
    if (this.snap) { this.wipe = { from: target, to: target, at: -1e9 }; this.snap = false }
    else if (target.join() !== this.wipe.to.join()) this.wipe = { from: this.wipe.to, to: target, at: now }
    const k = colours.fade ? Math.min(1, (now - this.wipe.at) / colours.fade) : 1, ease = 1 - (1 - k) ** 3
    g.fillStyle = css(this.wipe.from)
    g.fillRect(0, 0, W, H)
    if (this.calm.matches || !wide) { g.globalAlpha = ease; g.fillStyle = css(this.wipe.to); g.fillRect(0, 0, W, H); g.globalAlpha = 1 }
    else { g.fillStyle = css(this.wipe.to); g.fillRect(x0 * (1 - ease), 0, W, H) }
    const ink = this.dark ? '#fff' : '#17112b', light = this.dark ? css([0.86, 0.11 * Math.min(1, colours.strength), target[2]]) : '#fff'

    const cache = new Map<string, [number, number] | null>()
    if (wide) {
      g.fillStyle = css(target)
      g.fillRect(x0, 0, W - x0, H)
      for (const ch of changes) if (ch.t > pos) {
        const x = X(ch.t)
        if (x > W) continue
        g.fillStyle = css(paint(ch.chord, ch.colours))
        g.fillRect(x, 0, W - x, H)
      }
      g.save()
      g.beginPath(); g.rect(x0, 0, W - x0, H); g.clip()
      // Beats, then bars.
      g.fillStyle = ink
      for (let b = c; b < pos + BARS + 1; b++) for (let i = 0; i < bar.beats; i++) {
        const x = X(b + i / bar.beats)
        if (x < x0 || x > W) continue
        g.globalAlpha = i ? 0.07 : 0.22
        g.fillRect(Math.round(x), 0, 1, H)
      }
      g.globalAlpha = 1
      // Chord names travel with their colour.
      const top = 82
      g.textBaseline = 'alphabetic'
      g.font = '700 26px "Recursive Variable", sans-serif'
      let label = ''
      for (const ch of changes) {
        const name = ch.chord.name, next = changes.find(o => o.t > ch.t)
        const x = Math.max(X(ch.t) + 12, x0 + 16)
        if ((next && X(next.t) < x + 20) || name === label && X(ch.t) > x0 && c % 4 !== 0 || X(ch.t) > W) { label = name; continue }
        g.fillStyle = ink
        g.globalAlpha = ch === current ? 1 : 0.8
        g.save()
        if (next) { g.beginPath(); g.rect(x0, 0, X(next.t) - x0 - 8, H); g.clip() }
        g.fillText(name.replace(/([A-G])b/g, '$1♭').replace(/#/g, '♯'), x, top)
        g.restore()
        label = name
      }
      g.globalAlpha = 1
      for (let b = c; b < pos + BARS + 1; b++) {
        const q = program.bar(b)
        if (!q.sceneStart || (b === c && pos - c > 0.6) || b === 0) continue
        const x = Math.max(X(b), x0 + 4)
        g.font = '800 15px "Recursive Variable", sans-serif'
        const w = g.measureText(q.scene).width + 20
        g.fillStyle = ink; g.fillRect(x, H - 128, w, 28)
        g.fillStyle = light; if (!this.dark) g.fillStyle = '#fff'
        if (this.dark) g.fillStyle = '#17112b'
        g.fillText(q.scene, x + 10, H - 109)
      }
      g.beginPath(); g.rect(x0, 94, W - x0, H); g.clip()
      for (let b = Math.max(0, c - 1); b < pos + BARS + 1; b++) this.notes(program.bar(b), x0, W, X, ink, light, cache)
      g.restore()
    }

    // ── impacts ──
    const srcs: Src[] = []
    if (transport.playing) {
      for (const b of c ? [c - 1, c] : [c]) for (const n of program.bar(b).notes) {
        if (n.t > pos || n.t < pos - 1.5) continue
        const hold = Math.max(0.09 / transport.seconds, Math.min(n.d, 1) * 0.96)
        if (pos < n.t + (n.sound === 'vinyl' ? 0.05 : hold)) srcs.push(...n.src)
        if (n.t > this.last && this.last >= 0 && wide) {
          const y = this.home(n, program.bar(b), cache)
          if (y && y[0] > 60) this.hits.push({ x: x0, y: this.noteY(n, y), at: now, size: 10 + 16 * Math.min(1.3, n.vel), drum: n.midi === null })
        }
      }
    }
    this.last = transport.playing ? pos : -1
    this.active(srcs)
    this.hits = this.hits.filter(h => now - h.at < 340).slice(-60)
    if (!this.calm.matches) for (const h of this.hits) {
      const p = (now - h.at) / 340
      g.globalAlpha = (1 - p) ** 1.5
      g.strokeStyle = h.drum ? ink : light
      g.lineWidth = 3.5 * (1 - p) + 0.5
      g.beginPath(); g.arc(h.x, h.y, 4 + h.size * (1 - (1 - p) ** 3), 0, 7); g.stroke()
    }
    g.globalAlpha = 1

    // ── the needle: a live waveform where the music meets the code ──
    if (wide) {
      g.strokeStyle = ink; g.lineWidth = 2.5; g.lineJoin = 'round'
      // It starts below the menu, so it never crosses the words there.
      const y0 = 60
      g.beginPath()
      if (transport.playing) {
        transport.engine.meter.getFloatTimeDomainData(this.wave)
        const n = 180
        for (let i = 0; i <= n; i++) {
          const v = this.wave[Math.floor((i / n) * 1000)], edge = Math.sin((Math.PI * i) / n)
          g.lineTo(x0 + v * 30 * edge, y0 + (i / n) * (H - y0))
        }
      } else { g.moveTo(x0, y0); g.lineTo(x0, H) }
      g.stroke()
    }

    this.dots(pos, program.bar(c))
    this.movers(pos, ink)
    this.drawings(pos, bar, ink, light)
    if (c !== this.lastBar) { this.lastBar = c; this.onBar(c, bar) }
  }

  private noteY(n: Note, [top, bottom]: [number, number]): number {
    const h = bottom - top
    if (n.midi === null || this.transport.program.sounds[n.sound]?.kind === 'drum') return n.midi === null ? (top + bottom) / 2 : bottom - 6 - ((n.midi - 58) / 20) * (h - 12)
    const [lo, hi] = this.reach(n.track)
    // Melodies get the whole height of their line, so their shape can be read.
    return bottom - 1 - Math.min(1, Math.max(0, (n.midi - lo) / (hi - lo))) * (h - 2)
  }

  /** The lowest and highest note of a track, so each lane is zoomed to what it plays. */
  private reaches: { of: unknown; map: Map<string, [number, number]> } = { of: null, map: new Map() }
  private reach(track: string): [number, number] {
    const { program } = this.transport
    if (this.reaches.of !== program) this.reaches = { of: program, map: new Map() }
    let r = this.reaches.map.get(track)
    if (!r) {
      let lo = 127, hi = 0
      const from = Math.floor(this.transport.position())
      for (let b = from; b < from + 8; b++) for (const n of program.bar(b).notes) if (n.track === track && n.midi !== null) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi) }
      const room = Math.max(0, 9 - (hi - lo)) / 2
      r = [lo - room, hi + room]
      this.reaches.map.set(track, r)
    }
    return r
  }

  private notes(b: Bar, x0: number, W: number, X: (t: number) => number, ink: string, light: string, cache: Map<string, [number, number] | null>) {
    const { g } = this
    for (const n of b.notes) {
      const a = X(n.t), z = X(n.t + n.d)
      if (z < x0 - 30 || a > W + 30) continue
      const y = this.home(n, b, cache)
      if (!y) continue
      this.shape(n, a, z, this.noteY(n, y), x0, ink, light)
    }
    g.globalAlpha = 1
  }

  /** Every instrument has its own mark, so you can tell what's coming. */
  private shape(n: Note, a: number, z: number, y: number, x0: number, ink: string, light: string) {
    const { g } = this, v = Math.min(1.25, Math.max(0.35, n.vel)), kind = this.transport.program.sounds[n.sound]?.kind
    if (kind === 'drum' && n.sound !== 'noise' && n.sound !== 'riser' && n.sound !== 'vinyl') {
      if (a < x0 - 2) return
      g.fillStyle = g.strokeStyle = ink
      const r = 9 * v
      switch (n.sound) {
        case 'kick': case 'boom': g.beginPath(); g.arc(a, y, n.sound === 'boom' ? 13 : r, 0, 7); g.fill(); break
        case 'snare': g.fillRect(a - r * 0.75, y - r * 0.75, r * 1.5, r * 1.5); break
        case 'clap': for (const [dx, dy] of [[-4, -4], [4, -1], [-1, 5]]) { g.beginPath(); g.arc(a + dx * v, y + dy * v, 3 * v, 0, 7); g.fill() } break
        case 'tom': case 'conga': g.beginPath(); g.moveTo(a - r * 0.7, y - r * 0.7); g.lineTo(a + r * 0.7, y - r * 0.7); g.lineTo(a, y + r * 0.7); g.fill(); break
        case 'openhat': case 'crash': case 'ride': {
          const h = n.sound === 'crash' ? 14 : 8
          g.beginPath(); g.moveTo(a, y - h * v); g.lineTo(a + h * 2.2 * v, y); g.lineTo(a, y + h * v); g.fill()
          break
        }
        default: g.fillRect(a - 1.5, y - r * 0.8, 3, r * 1.6)
      }
      return
    }
    const from = Math.max(a, x0), w = Math.max(3, z - 2 - from), thick = kind === 'slice' || kind === 'drum' ? 12 : 6.5 * (0.7 + v * 0.4)
    if (z - 2 < x0) return
    const moving = typeof n.p.vol === 'function' || n.sound === 'riser'
    // Low sounds are dark, so a bass line never gets lost among the chords above it.
    const dark = kind === 'slice' || kind === 'drum' || (this.transport.program.sounds[n.sound]?.centre ?? 60) < 48
    g.fillStyle = dark ? ink : light
    g.globalAlpha = n.sound === 'vinyl' ? 0.25 : 0.55 + 0.4 * Math.min(1, v)
    if (moving && n.sound === 'riser') { g.beginPath(); g.moveTo(a, y); g.lineTo(z, y - 10); g.lineTo(z, y + 10); g.fill() }
    else {
      g.beginPath(); g.roundRect(from, y - thick / 2, w, thick, thick / 2); g.fill()
      // White on a bright room needs an edge.
      if (!this.dark && !dark) { g.strokeStyle = ink; g.lineWidth = 1.5; g.stroke() }
    }
    g.globalAlpha = 1
  }

  private shown = ''
  private active(srcs: Src[]) {
    const mapped = srcs.map((s): Src => [this.map(s[0]), this.map(s[1])]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
    const out: Src[] = []
    for (const s of mapped) if (!out.length || s[0] >= out.at(-1)![1]) out.push(s)
    const key = out.join(';')
    if (key === this.shown) return
    this.shown = key
    this.onActive(out)
  }

  /** The margin dots beat in time with their track. */
  private dots(pos: number, b: Bar) {
    const els = this.view.dom.querySelectorAll<HTMLElement>('.dot.live, .dot.solo')
    if (!els.length) return
    const level = new Map<string, number>()
    if (this.transport.playing) for (const n of b.notes) if (n.t <= pos) level.set(n.track, Math.max(level.get(n.track) ?? 0, Math.exp(-(pos - n.t) * this.transport.seconds * 7) * n.vel))
    for (const el of els) el.style.setProperty('--beat', (level.get(el.dataset.id!) ?? 0).toFixed(2))
  }

  private span = new Map<string, [number, number]>()
  private movers(pos: number, ink: string) {
    for (const el of this.view.dom.querySelectorAll<HTMLCanvasElement>('.w-mover')) {
      const m = this.transport.program.movers.find(m => m.src.join() === el.dataset.key), g = el.getContext('2d')!
      if (!m) continue
      const id = `${this.transport.program.source.length}/${el.dataset.key}`
      let span = this.span.get(id)
      const log = (x: number) => (span && span[0] >= 20 ? Math.log(x) : x)
      if (!span) {
        const xs = Array.from({ length: 400 }, (_, i) => m.f(i * 0.081)), lo = Math.min(...xs), hi = Math.max(...xs)
        span = [lo, hi === lo ? lo + 1 : hi]
        if (this.span.size > 200) this.span.clear()
        this.span.set(id, span)
      }
      const [lo, hi] = span, y = (v: number) => 28 - ((log(v) - log(lo)) / (log(hi) - log(lo))) * 24
      g.clearRect(0, 0, 88, 32)
      g.strokeStyle = g.fillStyle = ink; g.lineWidth = 3; g.globalAlpha = 0.45
      g.beginPath()
      for (let x = 0; x <= 88; x += 2) g.lineTo(x, y(m.f(Math.max(0, pos + (x - 30) / 58))))
      g.stroke()
      g.globalAlpha = 1
      g.beginPath(); g.arc(30, y(m.f(pos)), 5, 0, 7); g.fill()
    }
  }

  private buf = new Float32Array(2048)
  private bins = new Uint8Array(1024)
  /** `.scope`, `.spectrum` and `.notes` draw under their line. */
  private drawings(pos: number, bar: Bar, ink: string, light: string) {
    const { transport } = this
    for (const el of this.view.dom.querySelectorAll<HTMLCanvasElement>('.w-drawing')) {
      const w = el.clientWidth, h = el.clientHeight, dpr = Math.min(2, devicePixelRatio || 1)
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr) }
      const g = el.getContext('2d')!
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, w, h)
      const { what, id } = el.dataset
      if (what === 'notes') {
        const c = Math.floor(pos), from = c - (c % 2), all = [from, from + 1].flatMap(b => transport.program.bar(b).notes.filter(n => n.track === id))
        const ps = all.map(n => n.midi ?? 60), lo = Math.min(...ps) - 1, hi = Math.max(...ps) + 1, row = h / (hi - lo + 1)
        g.fillStyle = ink
        for (let i = 0; i <= 8; i++) { g.globalAlpha = i % 4 ? 0.08 : 0.25; g.fillRect((i / 8) * (w - 1), 0, 1, h) }
        for (const n of all) {
          const x = ((n.t - from) / 2) * w, on = transport.playing && pos >= n.t && pos < n.t + n.d
          g.globalAlpha = on ? 1 : 0.8
          g.fillStyle = on ? light : ink
          g.beginPath(); g.roundRect(x + 1, h - ((n.midi ?? 60) - lo + 1) * row, Math.max(4, (n.d / 2) * w - 2), Math.max(3, Math.min(14, row) - 1), 3); g.fill()
        }
        g.globalAlpha = 1
        g.fillStyle = ink
        g.fillRect(((pos - from) / 2) * w, 0, 2, h)
        continue
      }
      const probe = transport.ctx ? (id === 'mix' ? transport.engine.meter : transport.engine.probe(id!)) : null
      g.strokeStyle = g.fillStyle = ink
      g.lineWidth = 2.5; g.lineJoin = 'round'
      if (what === 'scope') {
        g.beginPath()
        if (!probe || !transport.playing) { g.moveTo(0, h / 2); g.lineTo(w, h / 2) }
        else {
          const size = probe.fftSize
          probe.getFloatTimeDomainData(this.buf)
          // Start on a rising zero crossing so the wave stands still.
          let s = 0
          while (s < size / 2 && !(this.buf[s] <= 0 && this.buf[s + 1] > 0)) s++
          const len = Math.min(size - s, size / 2)
          let peak = 0.12
          for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(this.buf[s + i]))
          for (let x = 0; x <= w; x += 2) g.lineTo(x, h / 2 - (this.buf[s + Math.floor((x / w) * (len - 1))] / peak) * (h / 2 - 4))
        }
        g.stroke()
      } else {
        if (probe && transport.playing) probe.getByteFrequencyData(this.bins)
        else this.bins.fill(0)
        const n = Math.floor(w / 12), rate = transport.ctx?.sampleRate ?? 44100, size = (probe?.fftSize ?? 1024) / 2
        for (let i = 0; i < n; i++) {
          const f0 = 35 * 400 ** (i / n), f1 = 35 * 400 ** ((i + 1) / n), a = Math.floor((f0 / (rate / 2)) * size), b = Math.max(a + 1, Math.ceil((f1 / (rate / 2)) * size))
          let v = 0
          for (let j = a; j < b && j < size; j++) v = Math.max(v, this.bins[j])
          const y = Math.max(2, (v / 255) ** 1.6 * h)
          g.fillRect(i * 12, h - y, 9, y)
        }
      }
    }
    void bar
  }
}

/** Which tracks ask to be drawn, and where. */
export function viewsOf(tracks: Track[], mix: Bar): { at: number; what: string; id: string }[] {
  const out: { at: number; what: string; id: string }[] = []
  for (const t of tracks) for (const what of ['scope', 'spectrum', 'notes']) if (t.uses.has(what)) out.push({ at: t.src[1], what, id: t.id })
  for (const what of ['scope', 'spectrum']) if (mix.mix[what]) out.push({ at: mix.mixSrc[1], what, id: 'mix' })
  return out
}
