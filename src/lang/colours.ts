// The colour of the room: which hue each chord gets, how strong it is and how
// fast it changes. Lightness isn't a choice, so the code stays readable
// whatever is picked here.
import { fifths, mod, type Chord } from './theory.ts'

export type Colours = {
  /** The hue of C, 0–359. Everything else is measured from it. */
  start: number
  /** How far other chords move from it: 0 is one colour, 1 is the whole wheel. */
  spread: number
  /** Grey at 0, as designed at 1. */
  strength: number
  /** How much deeper minor chords sit than major ones. */
  minor: number
  /** Milliseconds a change of chord takes to sweep across. */
  fade: number
  /** Hues picked by hand, by the chord's root: 0 is C, 1 is C#. */
  own: (number | null)[]
}

export const CLASSIC: Colours = { start: 55, spread: 1, strength: 1, minor: 1, fade: 260, own: [] }

/** `word` is what a song calls it: colours = ocean */
export const PRESETS: { name: string; word: string; colours: Colours }[] = [
  { name: 'Classic', word: 'classic', colours: CLASSIC },
  { name: 'Sunset', word: 'sunset', colours: { ...CLASSIC, start: 40, spread: 0.3, strength: 1.2 } },
  { name: 'Ocean', word: 'ocean', colours: { ...CLASSIC, start: 220, spread: 0.3 } },
  { name: 'Candy', word: 'candy', colours: { ...CLASSIC, start: 350, strength: 1.5, minor: 0.5 } },
  { name: 'Slow drift', word: 'gentle', colours: { ...CLASSIC, strength: 0.8, fade: 2000 } },
  { name: 'Stay put', word: 'still', colours: { ...CLASSIC, start: 145, spread: 0, minor: 0 } },
  { name: 'Grey', word: 'grey', colours: { ...CLASSIC, strength: 0 } },
]

export const DIALS = ['start', 'spread', 'strength', 'minor', 'fade'] as const
/** A song counts the fade in seconds. */
export const inCode = (k: typeof DIALS[number], x: number) => +(k === 'fade' ? x / 1000 : x).toFixed(3)
/** How the roots are spelt after a dot: .A(300), .Fs(20), .Bb(90). */
const SPELT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Fs', 'G', 'Ab', 'A', 'Bb', 'B']
export function rootOf(word: string): number | null {
  const m = /^([A-G])(s|b)?$/.exec(word)
  return m ? mod([9, 11, 0, 2, 4, 5, 7]['ABCDEFG'.indexOf(m[1])] + (m[2] === 's' ? 1 : m[2] ? -1 : 0), 12) : null
}

/** The line of code that gives these colours, starting from whichever preset is nearest. */
export function writeColours(c: Colours): string {
  const off = (p: Colours) => DIALS.filter(k => p[k] !== c[k])
  const base = PRESETS.reduce((best, p) => (off(p.colours).length < off(best.colours).length ? p : best))
  const dials = off(base.colours).map(k => `.${k}(${inCode(k, c[k])})`)
  const own = SPELT.flatMap((name, i) => (typeof c.own[i] === 'number' ? [`.${name}(${Math.round(c.own[i]!)})`] : []))
  return `colours = ${base.word}${dials.join('')}${own.join('')}`
}

export const LIMITS = { start: [0, 359], spread: [0, 1], strength: [0, 1.6], minor: [0, 2], fade: [0, 3000] } as const

export function hue(root: number, c: Colours): number {
  const own = c.own[root]
  if (typeof own === 'number') return own
  // Round the circle of fifths from C, taking the short way, so related chords stay neighbours.
  const turn = mod(fifths(root) * 30 + 180, 360) - 180
  return mod(c.start + turn * c.spread, 360)
}

export function field(chord: Chord | null, fallback: number, dark: boolean, colours: Colours = CLASSIC): [l: number, c: number, h: number] {
  const root = chord?.root ?? fallback, deeper = chord?.tones.includes(3) ? colours.minor : 0
  const l = dark ? 0.28 - 0.04 * deeper : 0.83 - 0.07 * deeper
  const k = dark ? 0.075 : 0.125 - 0.01 * deeper
  return [+l.toFixed(3), +(k * colours.strength).toFixed(3), hue(root, colours)]
}

/** What was saved, with anything missing or odd put right. */
export function readColours(saved: string | null): Colours {
  let got: Partial<Colours> = {}
  try { got = Object(JSON.parse(saved ?? '{}')) } catch { /* start again */ }
  const out = { ...CLASSIC }
  for (const [k, [lo, hi]] of Object.entries(LIMITS) as [keyof typeof LIMITS, readonly [number, number]][]) {
    const x = got[k]
    if (typeof x === 'number' && Number.isFinite(x)) out[k] = Math.min(hi, Math.max(lo, x))
  }
  if (Array.isArray(got.own)) out.own = got.own.slice(0, 12).map(x => (typeof x === 'number' && Number.isFinite(x) ? mod(x, 360) : null))
  return out
}
