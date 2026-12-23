// Going the other way from tidying: writing one line out in full, so that any
// single step of it can be changed. Also turning exact notes into numbers that
// know the key. Both only happen if the song plays exactly the same afterwards.
import type { Expr } from './lang/ast.ts'
import type { Ev, Src } from './lang/pattern.ts'
import { Program, type Track } from './lang/run.ts'
import { degreeToMidi, mod, near, noteName, parseNote, SCALES, type Key } from './lang/theory.ts'
import { MODS, SOUNDS, type Sound } from './lang/words.ts'
import { listener } from './tidy.ts'

export type Line = { sound: string; call: Extract<Expr, { k: 'call' }>; calls: { name: string; src: Src }[]; src: Src }

/** The sound and everything chained onto it, where the cursor is. */
export function lineAt(p: Program, code: string, at: number): Line | null {
  const from = code.lastIndexOf('\n', at - 1) + 1, nl = code.indexOf('\n', at), to = nl < 0 ? code.length : nl, found: Line[] = []
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk)
    if (!x || typeof x !== 'object') return
    let e = x as Expr
    if (e.k === 'steps') return
    const calls: Line['calls'] = [], { src } = e
    for (; e.k === 'method'; e = e.on) calls.unshift({ name: e.name, src: [e.on.src[1], e.src[1]] })
    if (e.k === 'call' && e.f.k === 'name' && p.sounds[e.f.name] && e.args.length === 1) { found.push({ sound: e.f.name, call: e, calls, src }); return }
    Object.values(x).forEach(walk)
  }
  walk(p.ast.body); walk(p.ast.scenes)
  const here = found.filter(l => l.src[0] <= to && l.src[1] >= from)
  return here.find(l => l.src[0] <= at && l.src[1] >= at) ?? here[0] ?? null
}

/** Whether a line says anything in short that could be written out. */
export function folded(code: string, l: Line): boolean {
  const arg = l.call.args[0]
  if (arg.k !== 'steps') return !/^\s*dice\b/.test(code.slice(...arg.src))
  return l.calls.some(c => MODS[c.name]?.shapes || ((c.name === 'up' || c.name === 'oct') && /\bturn\b/.test(code.slice(...c.src)))) || /%|[<{]|\dof\d|[*/]\d|\d-\d|\[.*\[/s.test(code.slice(...arg.src))
}

const GRIDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96]
type Out = { code: string } | { why: string }

/** Write a line out step by step. */
export function unfold(code: string, at: number, sounds: Record<string, Sound> = SOUNDS): Out {
  const p = new Program(code, sounds)
  if (p.problems.length) return { why: 'Fix the underlined part first, then write it out.' }
  const l = lineAt(p, code, at)
  if (!l) return { why: 'There is no sound with steps on this line.' }
  const plays = listener(p, code, sounds), heard = new Map<number, Track>()
  for (let b = 0; b < 128; b++) for (const t of p.bar(b).tracks) if (t.pat && t.src[0] === l.call.src[0] && !heard.has(t.at)) heard.set(t.at, t)
  if (!heard.size) return { why: 'This line doesn’t play in the first 128 bars.' }
  const shapes = l.calls.filter(c => MODS[c.name]?.shapes), moves = l.calls.filter(c => c.name === 'up' || c.name === 'oct')
  // Taking the moves in as well is what makes single notes editable, but numbers can only move by octaves.
  const home: Home | null = p.sounds[l.sound].kind === 'drum' || p.sounds[l.sound].kind === 'slice' || p.bar(0).chords.length ? null : { key: p.bar(0).key, centre: p.sounds[l.sound].centre }
  for (const inside of moves.length ? [true, false] : [false]) {
    const bars = new Map([...heard].map(([b, t]) => [b, t.pat!.q(b).map(e => (inside ? moved(e, t, home) : e))] as const))
    // All names or all numbers, never a mix.
    if (inside && home && [...bars].some(([b, evs]) => evs.some((e, i) => e?.v.k === 'note' && heard.get(b)!.pat!.q(b)[i].v.k === 'deg'))) for (const evs of bars.values()) evs.forEach((e, i) => { if (e?.v.k === 'deg') evs[i] = { ...e, v: noteOf(e.v, 0, home) } })
    const key = (evs: (Ev | null)[]) => evs.map(e => (e ? `${e.t.toFixed(5)} ${e.d.toFixed(5)} ${e.vel.toFixed(3)} ${e.cut} ${JSON.stringify(e.v)}` : '!')).sort().join()
    const keys = new Map([...bars].map(([b, evs]) => [b, key(evs)]))
    for (let n = 1; n <= 32; n++) {
      // The shortest loop that agrees with every bar we know about.
      const loop: string[] = [], pick: number[] = []
      if (![...keys].every(([b, k]) => { const i = b % n; if (loop[i] === undefined) { loop[i] = k; pick[i] = b } return loop[i] === k })) continue
      const text = write(Array.from({ length: n }, (_, i) => (pick[i] === undefined ? [] : bars.get(pick[i])!)))
      if (text === null) break
      const cuts = [...shapes, ...(inside ? moves : [])].map(c => tight(code, c.src)), pad = /^[^\S\n]*/.exec(code.slice(code.lastIndexOf('\n', l.src[0] - 1) + 1))![0]
      let out = code
      for (const [a, b] of cuts.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + out.slice(b)
      out = `${out.slice(0, l.call.src[0])}${l.sound}[${text.replace(/\n/g, `\n${pad}`)}]${out.slice(l.call.src[1])}`
      if (out === code) return { why: moves.some(c => /turn/.test(code.slice(...c.src))) ? '.up moves by semitones and these numbers follow the chords, so there’s no single way to write it out.' : 'This line is already written out.' }
      // A pattern that nothing else uses any more has done its job.
      const arg = l.call.args[0]
      if (arg.k === 'name' && plays(out)) {
        const less = out.replace(new RegExp(`^[^\\S\\n]*${arg.name}\\s*=\\s*\\[[^\\]]*\\][^\\S\\n]*\\n+`, 'm'), '')
        if (!new RegExp(`\\b${arg.name}\\b`).test(less) && plays(less)) out = less
      }
      if (plays(out)) return { code: out }
      break
    }
  }
  return { why: /\b(chance|sometimes|mutate|pick|rand)\b|\?|\{/.test(code.slice(...l.src)) ? 'This line rolls dice, so it never repeats and can’t be written out.' : l.calls.some(c => c.name === 'chop') ? 'Chopped recordings have no steps to write out.' : 'This one can’t be written as plain steps.' }
}

/** A call without any comment that stands between it and what it hangs off. */
function tight(code: string, [a, b]: Src): Src {
  const gap = /^(?:\s|\/\/.*)*/.exec(code.slice(a, b))![0], note = gap.lastIndexOf('//')
  return note < 0 ? [a, b] : [a + Math.max(gap.indexOf('\n', note), 0), b]
}

/** An event with .up and .oct already added in, or null if there's no way to write that. */
const noteOf = (v: { n: number; acc: number; oct: number }, by: number, home: Home) => ({ k: 'note' as const, midi: degreeToMidi(v.n, v.acc, v.oct, home.key, null, home.centre) + by })
type Home = { key: Key; centre: number }
function moved(e: Ev, t: Track, home: Home | null): Ev | null {
  let by = 0
  for (const { word, vals } of t.moves) {
    const v = vals[Math.min(vals.length - 1, Math.floor(e.t * vals.length + 1e-6))]
    if (typeof v !== 'number') return null
    by += word === 'oct' ? v * 12 : v
  }
  if (!by) return e
  if (e.v.k === 'note' && !e.v.loose) return { ...e, v: { k: 'note', midi: e.v.midi + by } }
  if (e.v.k === 'deg' && by % 12 === 0) return { ...e, v: { ...e.v, oct: e.v.oct + by / 12 } }
  // Without chords to follow, a number is just one note, so it can be named.
  if (e.v.k === 'deg' && home) return { ...e, v: noteOf(e.v, by, home) }
  return null
}

function word(e: Ev): string | null {
  const { v } = e, loud = Math.abs(e.vel - 1.35) < 0.01, soft = Math.abs(e.vel - 0.45) < 0.01
  if (v.k === 'hit') return loud ? 'X' : soft ? 'o' : Math.abs(e.vel - 1) < 0.01 ? 'x' : null
  if (!loud && Math.abs(e.vel - 1) > 0.01) return null
  const marks = (n: number) => (n > 0 ? "'" : ',').repeat(Math.abs(n)), end = loud ? '!' : ''
  if (v.k === 'note') return Number.isInteger(v.midi) ? `${pitch(v.midi, !v.loose)}${end}` : null
  if (v.k === 'chord') return v.chord.name + end
  if (v.k === 'now') return `@${end}`
  // Sums like [1 3] + 8 can leave the 1 to 9 there are characters for.
  const over = v.n > 9 || v.n < 1 ? Math.floor((v.n - 1) / 7) : 0
  return `${v.n - over * 7}${v.acc > 0 ? '#' : v.acc < 0 ? 'b' : ''}${marks(v.oct + over)}${end}`
}
const pitch = (midi: number, octave: boolean) => `${noteName(midi).toLowerCase()}${octave ? Math.floor(midi / 12) - 1 : ''}`

/** Bars of events as steps, or null if steps can't say it. */
function write(bars: (Ev | null)[][]): string | null {
  const whole = (x: number) => Math.abs(x - Math.round(x)) < 1e-4
  let carry = 0
  const out: string[] = []
  // Twice round: a note held over the end of the last bar begins the first.
  for (let round = 0; round < 2; round++) for (const [i, evs] of bars.entries()) {
    if (evs.some(e => !e || e.cut)) return null
    const steps = new Map<number, Ev[]>()
    for (const e of evs as Ev[]) { const k = Math.round(e.t * 1e6); steps.set(k, [...(steps.get(k) ?? []), e]) }
    const row = [...steps.values()].sort((a, b) => a[0].t - b[0].t)
    if (row.some(es => es.some(e => Math.abs(e.d - es[0].d) > 1e-5 || e.vel !== es[0].vel))) return null
    const size = GRIDS.find(n => whole(carry * n) && row.every(([e]) => whole(e.t * n) && whole(e.d * n)))
    if (!size) return null
    const cells: string[] = Array(size).fill('.')
    for (let s = 0; s < Math.min(size, Math.round(carry * size)); s++) cells[s] = '_'
    let next = Math.max(0, carry - 1)
    for (const es of row) {
      const at = Math.round(es[0].t * size), len = Math.round(es[0].d * size), words = es.map(word)
      if (at >= size || cells[at] !== '.' || words.includes(null) || len < 1) return null
      cells[at] = words.map((w, k) => (k < words.length - 1 ? w!.replace('!', '') : w)).join('+')
      for (let s = at + 1; s < Math.min(size, at + len); s++) cells[s] = '_'
      if (at + len > size) next = (at + len - size) / size
    }
    carry = next
    const wide = cells.some(c => /^[A-Za-z]{2}|^[a-gA-G]\W?-?\d|^[a-gA-G]\b|\+/.test(c))
    out[i] = wide ? cells.join(' ').replace(/ (?=_)/g, '').replace(/\. (?=\.)/g, '.') : cells.join('')
  }
  const flat = out.join(' | ')
  if (flat.length <= 76) return flat
  // As many bars to a row as fit, in twos, fours or eights. No “%”: every bar is there to be changed.
  const wide = Math.max(...out.map(s => s.length)), per = [8, 4, 2, 1].find(n => n * (wide + 3) <= 80) ?? 1
  return `\n${Array.from({ length: Math.ceil(out.length / per) }, (_, i) => `  ${out.slice(i * per, i * per + per).join(' | ')}`).join(' |\n')}\n`
}

const NOTE = /(?<![A-Za-z\d#'])[a-g](?:#|b(?![a-z]))?(?:-?\d)?(?![\w#'])/g

/** Whether a line has notes with names. */
export const named = (code: string, l: Line, sounds: Record<string, Sound>) => l.call.args[0].k === 'steps' && !/drum|slice/.test(sounds[l.sound].kind) && !!code.slice(...l.call.args[0].src).match(NOTE)

/** Swap a line's exact notes for numbers in the key. */
export function toNumbers(code: string, at: number, sounds: Record<string, Sound> = SOUNDS): { code: string; key: string; chords: boolean } | { why: string } {
  const p = new Program(code, sounds)
  if (p.problems.length) return { why: 'Fix the underlined part first, then try again.' }
  const l = lineAt(p, code, at)
  if (!l || !named(code, l, sounds)) return { why: 'There are no notes with names on this line.' }
  const plays = listener(p, code, sounds), { centre } = sounds[l.sound], arg = l.call.args[0].src, set = p.ast.body.some(s => s.k === 'set' && s.name === 'key'), now = p.bar(0).key
  const chords = p.bar(0).chords.length > 0, has = l.calls.some(c => c.name === 'stay')
  // Without a key in the song, find the one its notes fit best, and say so in the code.
  const guess = set ? null : bestKey(p)
  for (const key of guess ? [guess, now] : [now]) {
    const root = near(key.root, centre)
    const steps = code.slice(...arg).replace(NOTE, s => {
      const m = /\d/.test(s) ? parseNote(s) : near(0, centre) + mod(parseNote(s), 12), up = m - root, oct = Math.floor(up / 12), semi = mod(up, 12)
      const i = key.scale.indexOf(semi), flat = key.scale.indexOf(semi + 1), sharp = key.scale.indexOf(semi - 1)
      const n = i >= 0 ? [i, 0] : flat >= 0 ? [flat, -1] : sharp >= 0 ? [sharp, 1] : null
      if (!n || degreeToMidi(n[0] + 1, n[1], oct, key, null, centre) !== m) return s
      return `${n[0] + 1}${n[1] < 0 ? 'b' : n[1] > 0 ? '#' : ''}${(oct > 0 ? "'" : ',').repeat(Math.abs(oct))}`
    })
    let out = `${code.slice(0, arg[0])}${steps}${chords && !has ? '.stay' : ''}${code.slice(arg[1])}`
    if (key === guess) {
      const first = p.ast.body.find(s => s.k === 'set' && s.name === 'tempo'), at = first ? (code.indexOf('\n', first.src[1]) + 1 || code.length) : 0
      out = `${out.slice(0, at)}key = ${key.name}\n${out.slice(at)}`
    }
    if (out !== code && plays(out)) return { code: out, key: key.name, chords: chords && !has }
  }
  return { why: 'I couldn’t find numbers that play the same notes.' }
}

function bestKey(p: Program): Key {
  const seen = Array<number>(12).fill(0)
  let low = { midi: 999, t: 0 }
  for (let b = 0; b < 16; b++) for (const n of p.bar(b).notes) if (n.midi !== null && !/drum|slice/.test(p.sounds[n.sound].kind)) {
    seen[mod(Math.round(n.midi), 12)] += n.d + 0.05
    if (b === 0 && n.midi < low.midi) low = { midi: n.midi, t: n.t }
  }
  let best: Key | null = null, top = -Infinity
  for (const name of ['minor', 'major']) for (let root = 0; root < 12; root++) {
    const scale = SCALES[name], fits = seen.reduce((s, w, i) => s + (scale.includes(mod(i - root, 12)) ? w : -w), 0)
    // Home is where the bass starts, and the notes heard most.
    const score = fits + 0.35 * seen[root] + 0.15 * seen[(root + 7) % 12] + (mod(Math.round(low.midi), 12) === root ? 0.12 * seen.reduce((a, b) => a + b, 0) : 0)
    if (score > top) { top = score; best = { root, scale, name: `${noteName(root)} ${name}` } }
  }
  return best!
}
