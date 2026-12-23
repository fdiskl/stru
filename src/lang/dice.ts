// `dice 7`: invent a pattern that suits the sound. The same seed always gives
// the same pattern, and the result is ordinary pattern text you can write out.
import type { SoundKind } from './words.ts'

export function rng(seed: number) {
  let a = Math.imul(seed + 1, 0x9e3779b1) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
type R = () => number
const pick = <T>(r: R, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]

/** Spread k hits over n steps as evenly as possible. */
const spread = (k: number, n: number, rot = 0) =>
  Array.from({ length: n }, (_, i) => (((i + rot) * k) % n < k ? 'x' : '.'))

const DRUMS: Record<string, string[]> = {
  kick: ['x...x...x...x...', 'x..x..x...x.....', 'x.....x...x.....', 'x..x......xx....', 'x......x..x.....'],
  snare: ['....x.......x...', '....x.......x..o', '....x..o.o..x...', '........x.......'],
  clap: ['....x.......x...', '....x.......x.x.', '...x..x.....x...'],
  hat: ['..x...x...x...x.', 'x.x.x.x.x.x.x.x.', 'xoxoxoxoxoxoxoxo', 'x.xxx.xxx.xxx.xx', 'xooxooxooxooxoxo'],
  openhat: ['..x...x...x...x.', '......x.......x.', '..........x.....'],
  shaker: ['oxxooxxooxxooxxo', 'xoxoxoxoxoxoxoxo'],
  crash: ['x...............|................|................|................'],
  break: ['1.2.3.4.5.6.7.8.', '1.2.1.2.5.6.3.4.', '1.1.3.4.1.6.6.8.', '1.2.3.3.5.5.7.4.'],
}

export function dice(seed: number, sound: string, kind: SoundKind, busy = 0.5): string {
  const r = rng(seed * 31 + sound.length * 7 + sound.charCodeAt(0))
  if (kind === 'drum' || kind === 'slice') {
    const known = DRUMS[sound]
    let steps = known ? [...pick(r, known)] : spread(pick(r, [3, 5, 5, 7, 7, 9]), 16, Math.floor(r() * 16))
    if (kind === 'drum') steps = steps.map((s, i) => {
      if (s === '|') return s
      if (s === '.' && r() < (busy - 0.35) * 0.22 * (i % 2 ? 1 : 1.5)) return sound === 'kick' ? 'x' : pick(r, ['x', 'o'])
      if (s !== '.' && i > 0 && r() < (0.5 - busy) * 0.8) return '.'
      return s === 'x' && i % 8 === 4 && r() < 0.3 ? 'X' : s
    })
    else steps = steps.map(s => (s !== '.' && r() < busy * 0.35 ? pick(r, [...'12345678']) : s))
    return steps.join('')
  }
  if (kind === 'poly') {
    const chords = ['x_______________', 'x..x..x.....x...', 'x..x..x..x..x.x.', '..x...x...x...x.', 'x.....x.........', 'x_____x___x_____']
    if (r() < 0.55) return pick(r, chords)
    // Otherwise a rolling figure out of chord tones.
    const cell = Array.from({ length: pick(r, [3, 4, 4, 8]) }, () => pick(r, ['1', '3', '5', '5', "1'", "3'", '7']))
    return Array.from({ length: 16 }, (_, i) => (r() < 0.45 + busy * 0.6 ? cell[i % cell.length] : '.')).join('')
  }

  const low = ['bass', 'sub', 'acid', 'reese'].includes(sound)
  const hits = Math.round(3 + busy * (sound === 'acid' ? 14 : 8) + r() * 2)
  const rhythm = spread(Math.min(hits, 16), 16, pick(r, [0, 0, 2, 3, 5]))
  if (low) rhythm[0] = 'x'
  let at = pick(r, [1, 3, 5])
  const phrase = (from: string[] | null): string[] => rhythm.map((h, i) => {
    if (from && i < 10) return from[i]
    if (h === '.') return i && r() < 0.25 ? '_' : '.'
    if (low) return i === 0 ? '1' : pick(r, ['1', '1', '1', "1'", '5,', '5', '3', '7,', ...(sound === 'acid' ? ['1!', "1'!", '2b'] : [])])
    // Melodies mostly walk, sometimes leap, and come home.
    at += r() < 0.75 ? pick(r, [-1, -1, 1, 1, 2]) : pick(r, [-3, 3, 4])
    if (at < 1) at += 4
    if (at > 9) at -= 4
    return String(at)
  })
  const a = phrase(null)
  if (low && r() < 0.5) return a.join('')
  return `${a.join('')} | ${phrase(a).join('')}`
}
