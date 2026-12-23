// Real-time playback: keeps a little ahead of the clock, bar after bar.
import type { Note, Program } from '../lang/run.ts'
import { Engine } from './engine.ts'
import { Performer } from './perform.ts'
import { byTime } from './render.ts'

const AHEAD = 0.13
const SLICE = 1 / 64

export class Transport {
  ctx: AudioContext | null = null
  engine!: Engine
  performer!: Performer
  program: Program
  playing = false
  onsets: (n: Note, time: number) => void = () => {}
  /** Steps just played by hand, which shouldn't sound a second time. */
  skip: ((n: Note) => boolean) | null = null
  private from = 0
  /** Stretches of constant tempo: bar position ↔ clock time. */
  private marks: { bar: number; time: number; seconds: number }[] = []
  private prepared = -1
  private clock: Worker | null = null

  constructor(program: Program) { this.program = program }

  /** Browsers only allow sound after a click or key press, so this waits for one. */
  open(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
      this.engine = new Engine(this.ctx)
      this.performer = new Performer(this.ctx, this.engine)
      // A worker's timer keeps going when the tab is in the background.
      const tick = 'setInterval(() => postMessage(0), 25)'
      try {
        this.clock = new Worker(URL.createObjectURL(new Blob([tick], { type: 'text/javascript' })))
        this.clock.onmessage = () => this.tick()
      } catch { setInterval(() => this.tick(), 25) }
    }
    if (this.ctx.state !== 'running') void this.ctx.resume()
    return this.ctx
  }

  play(from = this.from) {
    const ctx = this.open()
    if (this.playing) return
    this.from = from
    this.marks = [{ bar: from, time: ctx.currentTime + 0.09, seconds: this.program.bar(Math.floor(from)).seconds }]
    this.head = from
    this.prepared = -1
    this.playing = true
    this.warm(Math.floor(from), 4)
    this.tick()
  }

  stop(rewind = true) {
    if (!this.playing) { if (rewind) this.from = 0; return }
    this.from = rewind ? 0 : Math.floor(this.position())
    this.playing = false
    this.engine.hush()
  }

  /** Swap the music under the listener without missing a beat. */
  use(program: Program) {
    this.program = program
    this.prepared = -1
    if (!this.ctx || !this.playing) return
    const now = Math.floor(this.head), ids = new Set<string>()
    for (let b = now; b < now + 16; b++) for (const t of program.bar(b).tracks) if (!t.muted) ids.add(t.id)
    this.engine.prune(ids)
    this.warm(now, 2)
  }

  /** Position in bars, as heard right now. */
  position(at = this.ctx ? this.ctx.currentTime - (this.ctx.outputLatency || 0) : 0): number {
    if (!this.playing || !this.ctx) return this.from
    const m = this.marks.findLast(m => m.time <= at) ?? this.marks[0]
    return Math.max(this.from, m.bar + (at - m.time) / m.seconds)
  }
  get seconds() { return this.marks.at(-1)?.seconds ?? this.program.bar(Math.floor(this.from)).seconds }

  private head = 0
  private timeOf(bar: number) { const m = this.marks.at(-1)!; return m.time + (bar - m.bar) * m.seconds }

  private warm(from: number, bars: number) {
    for (let b = from; b < from + bars; b++) for (const n of this.program.bar(b).notes) this.engine.warm(n)
  }

  private tick() {
    if (!this.playing || !this.ctx) return
    const { ctx, engine } = this
    // After a long stall, skip ahead instead of rushing through what was missed.
    if (this.timeOf(this.head) < ctx.currentTime - 0.25) {
      const late = (ctx.currentTime - this.timeOf(this.head)) / this.seconds
      this.head = Math.ceil((this.head + late) / SLICE) * SLICE
    }
    while (this.timeOf(this.head) < ctx.currentTime + AHEAD) {
      const c = Math.floor(this.head + 1e-9), bar = this.program.bar(c)
      const last = this.marks.at(-1)!
      if (Math.abs(bar.seconds - last.seconds) > 1e-6) {
        this.marks.push({ bar: this.head, time: this.timeOf(this.head), seconds: bar.seconds })
        if (this.marks.length > 200) this.marks.splice(0, 100)
      }
      if (this.prepared !== c) {
        engine.sounds = this.program.sounds
        engine.prepare(bar)
        this.warm(c + 1, 1)
        this.prepared = c
      }
      const a = this.head, b = a + SLICE
      const due = [c - 1, c, c + 1].flatMap(k => (k < 0 ? [] : this.program.bar(k).notes)).filter(n => n.t >= a - 1e-9 && n.t < b - 1e-9).sort(byTime)
      for (const n of due) {
        if (this.skip?.(n)) continue
        const time = this.timeOf(n.t)
        engine.play(n, time, bar.seconds)
        this.onsets(n, time)
      }
      engine.setMix(bar.mix, a, this.timeOf(a))
      this.head = b
    }
  }

  /** Play one note right away, through its track's own effects. */
  now(n: Note) {
    const ctx = this.open()
    this.engine.sounds = this.program.sounds
    this.engine.play(n, ctx.currentTime + 0.003, this.seconds)
  }
}
