// The whole vocabulary, in one place. The parser, autocomplete, hover help and
// the reference panel are all generated from these tables.

export type SoundKind = 'drum' | 'mono' | 'poly' | 'slice'
export type Sound = { kind: SoundKind; centre: number; about: string }

const s = (kind: SoundKind, centre: number, about: string): Sound => ({ kind, centre, about })

export const SOUNDS: Record<string, Sound> = {
  kick: s('drum', 60, 'The thump. Also what `.duck` listens to.'),
  snare: s('drum', 60, 'Crack on 2 and 4.'),
  clap: s('drum', 60, 'Several hands, one moment.'),
  rim: s('drum', 60, 'Dry little click.'),
  hat: s('drum', 60, 'Closed hi-hat.'),
  openhat: s('drum', 60, 'Open hi-hat. A `hat` cuts it off.'),
  shaker: s('drum', 60, 'Soft sixteenth-note glue.'),
  ride: s('drum', 60, 'Long shimmering cymbal.'),
  crash: s('drum', 60, 'Big cymbal for the first beat of something.'),
  tom: s('drum', 60, 'Tuned drum. Give it numbers for fills.'),
  conga: s('drum', 60, 'Hand drum, also happy with numbers.'),
  cowbell: s('drum', 60, 'More of it.'),
  block: s('drum', 60, 'Wood block.'),
  break: s('slice', 60, 'A drum break cut in 8. Play the slices: [12345678].'),

  bass: s('mono', 36, 'Round, plucky bass.'),
  sub: s('mono', 33, 'Clean low sine you feel more than hear.'),
  acid: s('mono', 40, 'Squelchy 303. Accents (!) bite, `.glide` slides.'),
  reese: s('mono', 33, 'Wide growling detuned bass.'),
  lead: s('mono', 72, 'Singing solo synth.'),
  saw: s('poly', 60, 'Seven detuned saws. Big.'),
  square: s('mono', 60, 'Hollow and simple.'),
  sine: s('mono', 60, 'Pure tone.'),
  chip: s('mono', 72, 'Handheld console pulse wave.'),
  pluck: s('poly', 72, 'Short and bright.'),
  stab: s('poly', 62, 'One punchy chord hit.'),
  keys: s('poly', 62, 'Warm electric piano.'),
  piano: s('poly', 62, 'Upright piano.'),
  organ: s('poly', 62, 'Drawbars out.'),
  pad: s('poly', 62, 'Slow, soft and wide.'),
  strings: s('poly', 64, 'String section.'),
  choir: s('poly', 62, 'Voices. Change what they sing with `.vowel`.'),
  bell: s('poly', 76, 'Glassy metal bell.'),
  marimba: s('poly', 69, 'Wooden bars.'),
  guitar: s('poly', 57, 'Plucked steel string.'),

  noise: s('drum', 60, 'White noise as long as the step. Filter it.'),
  riser: s('drum', 60, 'Sweeps up over its step: [x/4] takes four bars.'),
  boom: s('drum', 60, 'Low impact for landing a drop.'),
  vinyl: s('drum', 60, 'Record crackle, one bar at a time.'),
}

export type Mod = {
  about: string
  eg: string
  group: 'tone' | 'space' | 'time' | 'pitch' | 'chance' | 'track' | 'see'
  /** Words it accepts as arguments. */
  words?: string[]
  /** Value when called bare, e.g. just `.echo`. */
  def?: number | string
  range?: [number, number]
  /** Changes when things happen, so it works on bare patterns too. */
  shapes?: true
}

export const VOWELS = ['a', 'e', 'i', 'o', 'u']
export const KITS = ['club', 'trap', 'dust', 'chip']
export const ARPS = ['up', 'down', 'bounce', 'random']

export const MODS: Record<string, Mod> = {
  lowpass: { group: 'tone', about: 'Darken: cut everything above this many Hz.', eg: '.lowpass(300~3000 over 4)', def: 800, range: [40, 18000] },
  highpass: { group: 'tone', about: 'Thin out: cut everything below this many Hz.', eg: '.highpass(400)', def: 400, range: [20, 12000] },
  res: { group: 'tone', about: 'Make the filter whistle, 0 to 1.', eg: '.res(0.6)', def: 0.5, range: [0, 1] },
  vowel: { group: 'tone', about: 'Make any sound talk: a e i o u.', eg: '.vowel(a, e, o)', words: VOWELS, def: 'a' },
  drive: { group: 'tone', about: 'Warmth, then grit, then damage. 0 to 1.', eg: '.drive(0.4)', def: 0.4, range: [0, 1] },
  crush: { group: 'tone', about: 'Reduce to this many bits. 4 is crunchy.', eg: '.crush(4)', def: 5, range: [1, 12] },
  chorus: { group: 'tone', about: 'Widen and shimmer, 0 to 1.', eg: '.chorus(0.5)', def: 0.5, range: [0, 1] },
  attack: { group: 'tone', about: 'Fade-in time in seconds.', eg: '.attack(0.2)', def: 0.1, range: [0, 4] },
  decay: { group: 'tone', about: 'Die away over this many seconds from the start, however long the note is. Short is plucky.', eg: '.decay(0.15)', def: 0.2, range: [0.01, 6] },
  release: { group: 'tone', about: 'Fade-out time in seconds.', eg: '.release(1)', def: 0.6, range: [0.01, 6] },
  length: { group: 'tone', about: 'How much of its step a note fills. 0.5 is short, 2 overlaps.', eg: '.length(0.5)', def: 0.5, range: [0.05, 8] },

  vol: { group: 'space', about: 'Loudness. 1 is normal.', eg: '.vol(0.7)', def: 1, range: [0, 2] },
  pan: { group: 'space', about: 'Left is -1, right is 1.', eg: '.pan(-0.6~0.6)', def: 0, range: [-1, 1] },
  echo: { group: 'space', about: 'Tempo-synced echoes, 0 to 1. (0, 0, 0, 0.8) throws only the last beat.', eg: '.echo(0.4)', def: 0.4, range: [0, 1] },
  echotime: { group: 'space', about: 'Echo spacing, as a fraction of the bar.', eg: '.echotime(1/8)', def: 0.1875, range: [0.01, 1] },
  feedback: { group: 'space', about: 'How long echoes keep going, 0 to 0.95.', eg: '.feedback(0.7)', def: 0.5, range: [0, 0.95] },
  reverb: { group: 'space', about: 'Put it in a hall, 0 to 1.', eg: '.reverb(0.5)', def: 0.4, range: [0, 1] },
  duck: { group: 'space', about: 'Dip out of the way of every kick. Instant pump.', eg: '.duck(0.7)', def: 0.7, range: [0, 1] },

  fast: { group: 'time', about: 'Squeeze: play it this many times per bar.', eg: '.fast(2)', def: 2, range: [0.0625, 32], shapes: true },
  slow: { group: 'time', about: 'Stretch it over this many bars.', eg: '.slow(2)', def: 2, range: [0.0625, 64], shapes: true },
  shift: { group: 'time', about: 'Slide later by a fraction of a bar. Negative is earlier.', eg: '.shift(1/16)', def: 0.0625, range: [-1, 1], shapes: true },
  grid: { group: 'time', about: 'Every step is one 16th (or 8th…), so odd lengths drift around the bar.', eg: '.grid(16)', def: 16, range: [1, 64], shapes: true },
  swing: { group: 'time', about: 'Lean on the off-beats. 0.33 is a triplet feel. A second number says which notes: 8 for 8ths, 16 for 16ths.', eg: '.swing(0.2)', def: 0.2, range: [0, 0.7] },
  rhythm: { group: 'time', about: 'Keep the notes, borrow another rhythm. Notes cycle through the hits.', eg: '.rhythm[x..x..x.]', shapes: true },
  reverse: { group: 'time', about: 'Backwards.', eg: '.reverse', shapes: true },
  every: { group: 'time', about: 'On every 4th bar (or any number), do something to it. A third number says which bar, from 0.', eg: '.every(4, reverse)', shapes: true },
  ratchet: { group: 'time', about: 'Split each hit into this many. (1, 1, 1, 3) splits only the last beat.', eg: '.ratchet(1, 1, 1, 3)', def: 2, range: [1, 16], shapes: true },
  chop: { group: 'time', about: 'Cut a recording into this many pieces, played in order. What comes after works on the pieces: .chop(8).reverse, .chop(16).chance(0.7)', eg: '.chop(8)', def: 8, range: [1, 128], shapes: true },
  shuffle: { group: 'time', about: 'Swap the hits, notes or chopped pieces around: a new order every bar. With a number the order stays the same; try others until one grooves.', eg: '.chop(8).shuffle(3)', def: 0, range: [0, 999], shapes: true },
  human: { group: 'time', about: 'Loosen timing and loudness, 0 to 1.', eg: '.human(0.3)', def: 0.3, range: [0, 1] },

  oct: { group: 'pitch', about: 'Move by octaves.', eg: '.oct(-1)', def: 1, range: [-4, 4] },
  up: { group: 'pitch', about: 'Move by semitones.', eg: '.up(7)', def: 12, range: [-36, 36] },
  harmony: { group: 'pitch', about: 'Add a second voice, a third or a fifth away.', eg: '.harmony(3)', def: 3, range: [-9, 9] },
  arp: { group: 'pitch', about: 'Break chords into runs: up, down, bounce or random. Add a number for notes per bar.', eg: '.arp(up, 16)', words: ARPS, def: 'up' },
  strum: { group: 'pitch', about: 'Spread chord notes by this many seconds.', eg: '.strum(0.03)', def: 0.03, range: [0, 0.3] },
  open: { group: 'pitch', about: 'Spread chord voicings wide.', eg: '.open' },
  glide: { group: 'pitch', about: 'Slide from the previous note, in seconds.', eg: '.glide(0.08)', def: 0.08, range: [0, 1] },
  stay: { group: 'pitch', about: 'Count numbers from the key instead of following the chords.', eg: '.stay' },

  chance: { group: 'chance', about: 'Each hit plays with this probability.', eg: '.chance(0.7)', def: 0.5, range: [0, 1], shapes: true },
  sometimes: { group: 'chance', about: 'On about half of the bars, do something to it.', eg: '.sometimes(fast(2))', shapes: true },
  mutate: { group: 'chance', about: 'Keep changing a little, 0 to 1.', eg: '.mutate(0.2)', def: 0.2, range: [0, 1], shapes: true },

  scope: { group: 'see', about: 'Draw its waveform under the line.', eg: '.scope' },
  spectrum: { group: 'see', about: 'Draw its frequencies under the line, low to high.', eg: '.spectrum' },
  notes: { group: 'see', about: 'Draw its notes under the line, large.', eg: '.notes' },

  kit: { group: 'track', about: 'Which drum machine: club, trap, dust or chip.', eg: '.kit(dust)', words: KITS, def: 'club' },
  mute: { group: 'track', about: 'Silence it.', eg: '.mute' },
  solo: { group: 'track', about: 'Hear only this.', eg: '.solo' },
}

export type Word = { about: string; eg: string }

/** Variables that already mean something. Set them like any other. */
export const SETTINGS: Record<string, Word> = {
  tempo: { about: 'Beats per minute. It can change as the song goes, with if, turn or 100..140 over 8.', eg: 'tempo = 124' },
  key: { about: 'The notes that numbers pick from.', eg: 'key = A minor' },
  chords: { about: 'The harmony. Every numbered part follows it.', eg: 'chords = [Am | F | C | G]' },
  swing: { about: 'Swing for everything.', eg: 'swing = 0.2' },
  kit: { about: 'Drum machine for everything: club, trap, dust or chip.', eg: 'kit = dust' },
  beats: { about: 'Beats per bar. 4 unless you say so.', eg: 'beats = 3' },
  colours: { about: 'The background: classic, sunset, ocean, candy, gentle, still or grey. Then .start(220), .spread(0.3), .strength(1), .minor(1), .fade(2), or .A(300) for the colour of one chord.', eg: 'colours = ocean.A(300)' },
}

export const VALUES: Record<string, Word> = {
  bar: { about: 'Which bar this is, counting from 0. Your code runs once per bar, so just ask.', eg: 'if bar % 4 == 3 { snare[xxxx] }' },
  bars: { about: 'How many bars this scene lasts.', eg: 'scene drop(8) { if bar == bars - 1 { crash[x] } }' },
  mix: { about: 'Everything at once. Takes lowpass, highpass, vol, scope and spectrum.', eg: 'mix.lowpass(300..18000 over 8)' },
  mouse: { about: 'mouse.x and mouse.y, 0 to 1 across the window.', eg: '.lowpass(200 + mouse.x * 4000)' },
}

export const FUNCS: Record<string, Word> = {
  dice: { about: 'Invent a pattern. Click the word for another; the number remembers it.', eg: 'bass(dice(7))' },
  turn: { about: 'Take turns: a different one each bar. Add “over 16” to share 16 bars out between them.', eg: '.up(turn(0, 5) over 8)' },
  pick: { about: 'Choose one at random each bar.', eg: 'pick(3, 5, 8)' },
  chance: { about: 'True this often, 0 to 1.', eg: 'if chance(0.3) { crash[x] }' },
  rand: { about: 'A random number each bar, 0 to 1 or between two numbers.', eg: 'rand(200, 800)' },
  drift: { about: 'Wander smoothly between two numbers.', eg: '.lowpass(drift(300, 2000))' },
  slider: { about: 'A slider, right there in the code. Give it a value, a low end and a high end.', eg: '.lowpass(slider(800, 100, 8000))' },
  toggle: { about: 'A switch, right there in the code.', eg: 'if toggle(true) { clap[.x.x] }' },
  song: { about: 'The order to play scenes in.', eg: 'song(intro, drop, intro, drop)' },
  floor: { about: 'Round down.', eg: 'floor(bar / 4)' },
  min: { about: 'The smallest.', eg: 'min(bar, 8)' },
  max: { about: 'The largest.', eg: 'max(1, bar)' },
}

export const KEYWORDS: Record<string, Word> = {
  fn: { about: 'Make your own instrument, effect or part.', eg: 'fn wub(notes) { saw(notes).lowpass(200~2k over 1/4) }' },
  scene: { about: 'A part of the song, with how many bars it lasts. Click its name to launch it.', eg: 'scene drop(8) { kick[x...] }' },
  if: { about: 'Only on some bars.', eg: 'if bar % 2 == 0 { hat[xxxx] } else { hat[xx] }' },
  else: { about: 'Otherwise.', eg: 'if bar < 4 { … } else { … }' },
  for: { about: 'Layer things up.', eg: 'for i in 0..3 { bell[1.5.].shift(i/16) }' },
  match: { about: 'Choose by value.', eg: 'match bar % 4 { 3 => snare[xxxx], _ => snare[.x.x] }' },
}

/** What other music languages call things. */
const ALIASES: Record<string, string> = {
  gain: 'vol', volume: 'vol', velocity: 'vol', lpf: 'lowpass', cutoff: 'lowpass', filter: 'lowpass', hpf: 'highpass', lpq: 'res', resonance: 'res', delay: 'echo', room: 'reverb', transpose: 'up', note: 'up', octave: 'oct',
  rev: 'reverse', scramble: 'shuffle', distort: 'drive', shape: 'drive', dist: 'drive', struct: 'rhythm', legato: 'length', clip: 'length', sustain: 'length', degradeBy: 'chance', degrade: 'chance', ply: 'ratchet', stutter: 'ratchet', late: 'shift', nudge: 'shift', sidechain: 'duck', bitcrush: 'crush', portamento: 'glide',
  bd: 'kick', sd: 'snare', hh: 'hat', oh: 'openhat', cp: 'clap', sawtooth: 'saw', triangle: 'sine', supersaw: 'saw', epiano: 'keys', rhodes: 'keys', violin: 'strings', bpm: 'tempo', cpm: 'tempo', cps: 'tempo', scale: 'key', chord: 'chords', drums: 'kit', colors: 'colours', color: 'colours',
}
export function closest(word: string, options: Iterable<string>): string | null {
  options = [...options]
  const known = ALIASES[word]
  if (known && (options as string[]).includes(known)) return known
  let best: string | null = null, score = Infinity
  for (const o of options) {
    const d = distance(word.toLowerCase(), o) - (o.startsWith(word.toLowerCase()) && word.length > 1 ? 2 : 0)
    if (d < score) { score = d; best = o }
  }
  return score <= Math.max(1, Math.floor(word.length / 2.5)) ? best : null
}

/** Edit distance where swapping two neighbours counts as one slip. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)))
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[a.length][b.length]
}
