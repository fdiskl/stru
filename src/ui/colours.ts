// The colour of the room: which hue each chord gets, how strong it is and how
// fast it changes. Lightness isn't a choice, so the code stays readable
// whatever is picked here.
import { fifths, mod, type Chord } from '../lang/theory.ts'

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

export const PRESETS: { name: string; colours: Colours }[] = [
  { name: 'Classic', colours: CLASSIC },
  { name: 'Sunset', colours: { ...CLASSIC, start: 40, spread: 0.3, strength: 1.2 } },
  { name: 'Ocean', colours: { ...CLASSIC, start: 220, spread: 0.3 } },
  { name: 'Candy', colours: { ...CLASSIC, start: 350, strength: 1.5, minor: 0.5 } },
  { name: 'Slow drift', colours: { ...CLASSIC, strength: 0.8, fade: 2000 } },
  { name: 'Stay put', colours: { ...CLASSIC, start: 145, spread: 0, minor: 0 } },
  { name: 'Grey', colours: { ...CLASSIC, strength: 0 } },
]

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
