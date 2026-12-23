// Tidying up: finding what a song says more than once, and saying it once.
// Every change is tried on a copy and kept only if the song still plays exactly
// the same notes, so a rule here can be bold without ever breaking anything.
import type { Expr, Stmt } from './lang/ast.ts'
import type { Src } from './lang/pattern.ts'
import { Program, type Note } from './lang/run.ts'
import { FUNCS, KEYWORDS, MODS, SETTINGS, SOUNDS, VALUES, type Sound } from './lang/words.ts'
import { again, lines, midi, setting } from './hear.ts'

type Edit = { from: number; to: number; text: string }
export type Tidied = { code: string; /** How much shorter it got, 0 to 1. */ saved: number }

const ROLLS = /\b(chance|rand|pick|drift|dice|sometimes|mutate|human|slider|toggle)\b/
const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim()
const size = (s: string) => s.replace(/\s/g, '').length
const apply = (s: string, edits: Edit[]) => [...edits].sort((a, b) => b.from - a.from).reduce((s, e) => s.slice(0, e.from) + e.text + s.slice(e.to), s)

/** Say the same thing in fewer words. Stops looking after `ms`. */
export function tidy(source: string, sounds: Record<string, Sound> = SOUNDS, ms = 2500): Tidied {
  const until = performance.now() + ms, first = new Program(source, sounds), plays = listener(first, source, sounds)
  const done = (code: string) => ({ code, saved: 1 - size(code) / Math.max(1, size(source)) })
  if (first.problems.length) return done(source)
  let code = source
  const failed = new Set<string>()
  const works = (next: string) => {
    if (failed.has(next) || performance.now() > until) return false
    if (plays(next)) return true
    failed.add(next)
    return false
  }
  for (const pass of [literals, ifs, grooves, patterns, effects]) for (let better = true; better;) {
    better = false
    const ideas = pass(new Program(code, sounds), code, sounds)
    // Changes in different places usually all work, so try the first for each place together.
    let end = 0
    const apart = ideas.filter(i => i.length === 1).sort((a, b) => a[0].from - b[0].from).filter(([e]) => e.from >= end && (end = e.to))
    for (const idea of apart.length > 1 ? [apart.flat(), ...ideas] : ideas) {
      const next = apply(code, idea)
      if (works(next)) { code = next; better = true; break }
    }
  }
  return done(code)
}

/** Tells whether other code plays exactly what this program plays. */
export function listener(first: Program, source: string, sounds: Record<string, Sound>): (code: string) => boolean {
  // Long enough to hear every “bar % 64” come round.
  const rounds = [...source.matchAll(/%\s*(\d+)|\bover\s+(\d+)/g)].map(m => Number(m[1] ?? m[2])), bars = Math.min(256, Math.max(64, first.songBars, ...rounds))
  const wanted: string[] = []
  return code => {
    let p: Program
    try { p = new Program(code, sounds) } catch { return false }
    if (p.problems.length) return false
    for (let b = 0; b < bars; b++) if (print(p, b) !== (wanted[b] ??= print(first, b))) return false
    return true
  }
}

/** Everything about a bar that can be heard. */
function print(p: Program, b: number): string {
  const bar = p.bar(b), at = (v: unknown, t: number) => (typeof v === 'function' ? (v as (t: number) => number)(t).toFixed(4) : typeof v === 'number' ? v.toFixed(4) : String(v))
  const note = (n: Note) => [n.t.toFixed(4), n.d.toFixed(4), n.sound, n.midi === null ? '' : n.midi.toFixed(3), n.slice, n.cut?.map(x => x.toFixed(4)) ?? '', n.vel.toFixed(4), ...Object.keys(n.p).sort().flatMap(k => {
    // These have already had their say in which note it is.
    if (n.midi !== null && /^(up|oct|stay)$/.test(k)) return []
    return [k, at(n.p[k], n.t), typeof n.p[k] === 'function' ? at(n.p[k], n.t + n.d * 0.6) : '']
  })].join()
  return [bar.tempo, bar.beats, bar.key.name, bar.scene, bar.chords.map(c => `${c.t.toFixed(3)}${c.chord.root}`).join(), ...Object.keys(bar.mix).sort().map(k => `${k}${at(bar.mix[k], b + 0.1)}${at(bar.mix[k], b + 0.7)}`), ...bar.notes.map(note).sort()].join('\n')
}

// ───────── finding things in the program ─────────

/** Every list of statements: the top, scenes, and what is inside { }. */
function lists(p: Program): Stmt[][] {
  const out: Stmt[][] = [p.ast.body]
  const walk = (x: unknown) => {
    if (Array.isArray(x)) return x.forEach(walk)
    if (!x || typeof x !== 'object') return
    const e = x as Expr
    if (e.k === 'steps') return
    if (e.k === 'block') out.push(e.body)
    Object.values(x).forEach(walk)
  }
  walk(p.ast.body); walk(p.ast.scenes)
  return out
}
/** The text with comments blanked out, so they're never mistaken for code. */
const bare = (code: string) => code.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, '\u0001'))
function fresh(base: string, code: string, sounds: Record<string, Sound>): string {
  const words = new Set(code.match(/[A-Za-z_]\w*/g))
  for (let i = 1; ; i++) { const n = i === 1 ? base : `${base}${i}`; if (!words.has(n) && !sounds[n] && !MODS[n] && !FUNCS[n] && !KEYWORDS[n] && !VALUES[n] && !SETTINGS[n]) return n }
}
/** New names go under the settings, above the first thing that plays. */
function define(p: Program, code: string, text: string): Edit {
  const starts = [...p.ast.body, ...p.ast.scenes, ...p.ast.song].map(s => s.src[0]).sort((a, b) => a - b)
  let last: Stmt | null = null
  for (const s of p.ast.body) { if (s.k !== 'set' || s.src[0] !== starts[p.ast.body.indexOf(s)]) break; last = s }
  if (last && last.k === 'set') {
    const nl = code.indexOf('\n', last.src[1]), at = nl < 0 ? code.length : nl
    return { from: at, to: at, text: `${SETTINGS[last.name] || text.startsWith('fn') ? '\n' : ''}\n${text}` }
  }
  // Notes written right above the first line belong to it.
  let at = code.lastIndexOf('\n', (starts[0] ?? 0) - 1) + 1
  while (at > 0) { const up = code.lastIndexOf('\n', at - 2) + 1; if (!/^\s*\/\//.test(code.slice(up, at))) break; at = up }
  return { from: at, to: at, text: `${text}\n\n` }
}
const indentAt = (code: string, at: number) => /^[^\S\n]*/.exec(code.slice(code.lastIndexOf('\n', at - 1) + 1))![0]
/** Lines of code moved to another depth. */
function reindent(text: string, to: string): string {
  const rows = text.replace(/^\s*\n|\s+$/g, '').split('\n'), depth = Math.min(...rows.slice(rows[0].startsWith(' ') ? 0 : 1).filter(r => r.trim()).map(r => /^\s*/.exec(r)![0].length), 99)
  return rows.map((r, i) => (r.trim() ? to + (i === 0 ? r.trimStart() : r.slice(Math.min(depth, /^\s*/.exec(r)![0].length))) : '')).join('\n')
}

// ───────── the rules ─────────

/** The bars of some steps, with each % filled in. null if there are dice or turns in them. */
function barsOf(text: string): string[] | null {
  if (/[<>{}?\u0001]/.test(text)) return null
  const out: string[] = []
  for (const x of text.split('|').map(squeeze)) {
    const m = /^%(\d*)$/.exec(x)
    if (m) { if (!out.length) return null; for (let i = 0; i < Number(m[1] || 1); i++) out.push(out.at(-1)!) } else out.push(x || '.')
  }
  return out.length <= 256 ? out : null
}
const NOTE = /(?<![A-Za-z\d#'])[a-g][#b]?\d(?![\w#'])/g
const DEGREE = /(?<![\w#',*/%])\d[#b]?(?:'+|,+)?(?![\d#%])/g
function literals(p: Program, code: string): Edit[][] {
  const text = bare(code), out: Edit[][] = []
  for (const { src: [from, to], sound } of p.ast.literals) {
    const bars = barsOf(text.slice(from + 1, to - 1))
    if (!bars || bars.length < 2) continue
    const pad = indentAt(code, from), tries: string[] = []
    const write = (xs: string[]) => { const flat = again(xs).join(' | '); return `[${flat.length > 76 || (xs.length > 8 && flat.length > 60) ? lines(xs).replace(/\n/g, `\n${pad}`) : flat}]` }
    let loop = bars
    for (let n = 1; n < bars.length; n++) if (bars.length % n === 0 && bars.every((x, i) => x === bars[i % n])) { loop = bars.slice(0, n); break }
    tries.push(write(loop))
    if (sound && loop.length > 1) {
      for (let w = 1; w <= loop.length / 2; w++) {
        if (loop.length % w) continue
        // The same riff on different roots.
        const parts = Array.from({ length: loop.length / w }, (_, i) => loop.slice(i * w, i * w + w).join(' | ')), low = parts.map(x => midi(x.match(NOTE)?.[0]))
        if (low.includes(null)) continue
        if (new Set(parts.map((x, i) => x.replace(NOTE, n => `<${midi(n)! - low[i]!}>`))).size > 1 || parts[0].match(NOTE)!.length < 2) continue
        const all = Array.from({ length: Math.max(64, loop.length * 2) }, (_, t) => ({ t, x: low[Math.floor((t % loop.length) / w)]! - low[0]! })), up = setting(all)
        if (up) tries.push(`${write(loop.slice(0, w))}.up(${up})`)
      }
      // One note a bar, always in the same rhythm.
      const tones = loop.map(x => [...new Set(x.match(NOTE) ?? x.match(DEGREE) ?? [])]), beats = loop.map((x, i) => (tones[i].length === 1 ? x.replace(x.match(NOTE) ? NOTE : DEGREE, 'x').replace(/ /g, '') : ''))
      if (loop.length > 2 && beats[0] && new Set(beats).size === 1 && beats[0].split('x').length > 3) tries.push(`${write(tones.map(t => t[0]))}.rhythm[${beats[0]}]`)
    }
    const old = squeeze(code.slice(from, to)).length
    for (const t of tries.filter(t => squeeze(t).length < old * 0.8 && old - squeeze(t).length > 7).sort((a, b) => a.length - b.length)) out.push([{ from, to, text: t }])
  }
  // One idea for each place, best first; if that one fails, the others get a turn.
  return out
}

/** Two ifs in a row that ask the same thing. */
function ifs(p: Program, code: string): Edit[][] {
  const out: Edit[][] = []
  for (const list of lists(p)) for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i]
    if (a.k !== 'expr' || b.k !== 'expr' || a.e.k !== 'if' || b.e.k !== 'if' || a.e.other || b.e.other || a.e.then.k !== 'block' || b.e.then.k !== 'block') continue
    const cond = code.slice(...a.e.cond.src)
    if (squeeze(cond) !== squeeze(code.slice(...b.e.cond.src)) || code.slice(a.src[1], b.src[0]).trim()) continue
    const pad = indentAt(code, a.src[0]), inside = (s: Src) => reindent(code.slice(s[0] + 1, s[1] - 1), `${pad}  `)
    const row = `if ${cond} { ${code.slice(a.e.then.src[0] + 1, a.e.then.src[1] - 1).trim()}; ${code.slice(b.e.then.src[0] + 1, b.e.then.src[1] - 1).trim()} }`
    if (!/\n|\/\//.test(row) && row.length < 90) { out.push([{ from: a.src[0], to: b.src[1], text: row }]); continue }
    out.push([{ from: a.src[0], to: b.src[1], text: `if ${cond} {\n${inside(a.e.then.src)}\n${inside(b.e.then.src)}\n${pad}}` }])
  }
  return out
}

/** Lines that turn up together in several scenes become a function. */
function grooves(p: Program, code: string, sounds: Record<string, Sound>): Edit[][] {
  const seen = new Map<string, Src[]>(), text = bare(code)
  for (const list of lists(p)) for (let i = 0; i < list.length; i++) {
    let key = ''
    for (let j = i; j < Math.min(list.length, i + 24); j++) {
      if (list[j].k !== 'expr' || (j > i && text.slice(list[j - 1].src[1], list[j].src[0]).trim())) break
      // A slider in each scene is two sliders, even if they read the same.
      if (/\u0001|\b(slider|toggle)\b/.test(text.slice(...list[j].src))) break
      key += `${squeeze(text.slice(...list[j].src))}\n`
      if (j > i || key.length > 70) { const at = seen.get(key) ?? []; if (!at.some(s => s[1] > list[i].src[0] && s[0] < list[j].src[1])) at.push([list[i].src[0], list[j].src[1]]); seen.set(key, at) }
    }
  }
  const name = fresh('groove', code, sounds), gain = ([key, at]: [string, Src[]]) => (at.length - 1) * key.length - 24 - at.length * (name.length + 2)
  return [...seen].filter(x => x[1].length > 1 && gain(x) > 15).sort((a, b) => gain(b) - gain(a)).slice(0, 8).map(([, at]) => {
    const [from, to] = at[0], start = code.lastIndexOf('\n', from - 1) + 1
    return [define(p, code, `fn ${name}() {\n${reindent(code.slice(/\S/.test(code.slice(start, from)) ? from : start, to), '  ')}\n}`), ...at.map(([from, to]) => ({ from, to, text: `${name}()` }))]
  })
}

/** The same steps in several places get a name. */
function patterns(p: Program, code: string, sounds: Record<string, Sound>): Edit[][] {
  const seen = new Map<string, { src: Src; sound: string | null }[]>(), text = bare(code)
  for (const l of p.ast.literals) {
    const key = squeeze(text.slice(...l.src))
    // Only steps that follow a word can become (name).
    if (key.includes('\u0001') || key.length < 14 || !/\w$/.test(text.slice(0, l.src[0]))) continue
    seen.set(key, [...(seen.get(key) ?? []), l])
  }
  const gain = ([key, at]: [string, unknown[]]) => (at.length - 1) * key.length - 8 - at.length * 6
  return [...seen].filter(x => x[1].length > 1 && gain(x) > 8).sort((a, b) => gain(b) - gain(a)).slice(0, 8).map(([, at]) => {
    const drum = at.every(l => !l.sound || sounds[l.sound].kind === 'drum'), name = fresh(drum ? 'beat' : 'riff', code, sounds)
    return [define(p, code, `${name} = ${reindent(code.slice(...at[0].src), '')}`), ...at.map(l => ({ from: l.src[0], to: l.src[1], text: `(${name})` }))]
  })
}

/** Settings that several lines share become one effect. */
function effects(p: Program, code: string, sounds: Record<string, Sound>): Edit[][] {
  type Line = { sound: string; calls: { key: string; src: Src }[] }
  const text = bare(code), found: Line[] = []
  for (const list of lists(p)) for (const s of list) if (s.k === 'expr') {
    const calls: Line['calls'] = []
    let e = s.e
    for (; e.k === 'method'; e = e.on) {
      const src: Src = [e.on.src[1], e.src[1]], key = squeeze(text.slice(...src))
      if (MODS[e.name] && !MODS[e.name].shapes && /tone|space/.test(MODS[e.name].group) && !ROLLS.test(key) && !key.includes('\u0001')) calls.unshift({ key, src })
    }
    if (calls.length > 1 && e.k === 'call' && e.f.k === 'name') found.push({ sound: e.f.name, calls })
  }
  const sets = new Map<string, { keys: string[]; at: Line[] }>()
  found.forEach((a, i) => found.slice(i + 1).forEach(b => {
    const keys = a.calls.map(c => c.key).filter(k => b.calls.some(c => c.key === k))
    if (keys.length > 1 && new Set(keys).size === keys.length) sets.set([...keys].sort().join(), { keys, at: found.filter(l => keys.every(k => l.calls.some(c => c.key === k))) })
  }))
  const gain = ({ keys, at }: { keys: string[]; at: Line[] }) => (at.length - 1) * keys.join('').length - 6 - at.length * 7
  return [...sets.values()].filter(s => gain(s) > 8).sort((a, b) => gain(b) - gain(a)).slice(0, 8).map(({ keys, at }) => {
    const name = fresh(new Set(at.map(l => l.sound)).size === 1 && sounds[at[0].sound] ? `${at[0].sound}fx` : 'fx', code, sounds)
    return [define(p, code, `${name} = ${keys.join('').slice(1)}`), ...at.flatMap(l => keys.map(k => l.calls.find(c => c.key === k)!.src).sort((a, b) => a[0] - b[0]).map((src, i): Edit => ({ from: src[0], to: src[1], text: i ? '' : `${/^\s*/.exec(code.slice(...src))![0]}.${name}` })))]
  })
}
