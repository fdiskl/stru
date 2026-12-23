// Notes, keys and chords. Everything here works in semitones / MIDI numbers.

export type Chord = { root: number; tones: number[]; bass?: number; name: string }
export type Key = { root: number; scale: number[]; name: string }

export const SCALES: Record<string, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
  melodic: [0, 2, 3, 5, 7, 9, 11],
  spanish: [0, 1, 4, 5, 7, 8, 10],
  pentatonic: [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
  japanese: [0, 2, 3, 7, 8],
}

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const LETTERS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
export const mod = (a: number, n: number) => ((a % n) + n) % n
export const noteName = (midi: number) => NAMES[mod(midi, 12)]

export function pitchClass(s: string): number {
  const acc = s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0
  return mod(LETTERS[s[0].toLowerCase()] + acc, 12)
}

/** c4 → 60. Without an octave, notes sit in octave 4. */
export function parseNote(s: string): number {
  const m = /^([a-gA-G])([#b]?)(-?\d)?$/.exec(s)!
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0
  return 12 * (Number(m[3] ?? 4) + 1) + LETTERS[m[1].toLowerCase()] + acc
}

export function parseChord(s: string): Chord | null {
  const m = /^([A-G][#b]?)(maj|min|m|M|dim|aug|sus2|sus4|sus)?(maj|M)?(6|7|9|11|13|5)?((?:sus2|sus4|add9|b5|#5|b9|#9)*)(?:\/([A-G][#b]?))?$/.exec(s)
  if (!m) return null
  const [, root, qual = '', maj2, num, ext, bass] = m
  const minor = qual === 'm' || qual === 'min'
  let tones = minor ? [0, 3, 7] : qual === 'dim' ? [0, 3, 6] : qual === 'aug' ? [0, 4, 8]
    : qual === 'sus2' ? [0, 2, 7] : qual === 'sus' || qual === 'sus4' ? [0, 5, 7] : [0, 4, 7]
  const major7 = qual === 'maj' || qual === 'M' || !!maj2
  const seventh = qual === 'dim' ? 9 : major7 ? 11 : 10
  if (num === '5') tones = [0, 7]
  if (num === '6') tones.push(9)
  if (num === '7' || num === '9' || num === '11' || num === '13') tones.push(seventh)
  if (num === '9' || num === '11' || num === '13') tones.push(14)
  if (num === '11') tones.push(17)
  if (num === '13') tones.push(21)
  for (const e of ext.match(/sus2|sus4|add9|b5|#5|b9|#9/g) ?? []) {
    if (e === 'sus2') tones[1] = 2
    if (e === 'sus4') tones[1] = 5
    if (e === 'add9') tones.push(14)
    if (e === 'b5') tones[2] = 6
    if (e === '#5') tones[2] = 8
    if (e === 'b9') tones.push(13)
    if (e === '#9') tones.push(15)
  }
  return { root: pitchClass(root), tones, bass: bass ? pitchClass(bass) : undefined, name: s }
}

export function parseKey(s: string): Key | null {
  const m = /^([a-gA-G][#b]?)(m)?(?:\s+([a-z]+))?$/.exec(s.trim())
  if (!m) return null
  const name = m[3] ?? (m[2] ? 'minor' : 'major')
  const scale = SCALES[name]
  if (!scale) return null
  const root = pitchClass(m[1])
  return { root, scale, name: `${NAMES[root]} ${name}` }
}

export function keyFromChord(c: Chord): Key {
  const minor = c.tones.includes(3)
  return { root: c.root, scale: minor ? SCALES.minor : SCALES.major, name: `${NAMES[c.root]} ${minor ? 'minor' : 'major'}` }
}

/** The triad that lives on a scale degree. */
export function diatonic(key: Key, degree: number): Chord {
  const s = key.scale.length === 7 ? key.scale : key.scale.includes(4) ? SCALES.major : SCALES.minor
  const at = (i: number) => s[mod(i, 7)] + 12 * Math.floor(i / 7)
  const r = at(degree - 1)
  const root = mod(key.root + r, 12)
  const tones = [0, at(degree + 1) - r, at(degree + 3) - r]
  const name = NAMES[root] + (tones[1] === 3 ? (tones[2] === 6 ? 'dim' : 'm') : '')
  return { root, tones, name }
}

export const near = (pc: number, centre: number) => centre - 5 + mod(pc - (centre - 5), 12)

/**
 * Turn a scale degree into a pitch. With a chord, 1 is the chord's root and
 * 1 3 5 7 are always its tones; 2 4 6 are filled in from the key. That is why
 * a line written once keeps sounding right while the chords move under it.
 */
export function degreeToMidi(n: number, acc: number, oct: number, key: Key, chord: Chord | null, centre: number): number {
  const i = n - 1
  if (!chord) {
    const s = key.scale
    return near(key.root, centre) + s[mod(i, s.length)] + 12 * (Math.floor(i / s.length) + oct) + acc
  }
  const inKey = (semi: number) => key.scale.includes(mod(chord.root + semi - key.root, 12))
  const pick = (a: number, b: number) => (inKey(a) || !inKey(b) ? a : b)
  const t = chord.tones
  const third = t.includes(4) ? 4 : t.includes(3) ? 3 : pick(4, 3)
  const fifth = t.includes(7) ? 7 : t.includes(6) ? 6 : t.includes(8) ? 8 : 7
  const seventh = t.includes(10) ? 10 : t.includes(11) ? 11 : pick(10, 11)
  const scale = [0, pick(2, 1), third, pick(5, 6), fifth, pick(9, 8), seventh]
  return near(chord.root, centre) + scale[mod(i, 7)] + 12 * (Math.floor(i / 7) + oct) + acc
}

/** Close voicing around a centre: neighbouring chords move by small steps. */
export function voice(chord: Chord, centre: number): number[] {
  const v = [...new Set(chord.tones.map(t => near(chord.root + t, centre)))].sort((a, b) => a - b)
  if (chord.bass !== undefined) v.unshift(near(chord.bass, centre - 14))
  return v
}

/** Position on the circle of fifths, 0–11. Related chords are neighbours. */
export const fifths = (pc: number) => mod(pc * 7, 12)
