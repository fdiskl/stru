// "Surprise me": writes a whole new song, in ordinary code you can keep editing.
import { dice, rng } from './lang/dice.ts'
import { SOUNDS } from './lang/words.ts'

const PROGRESSIONS = [
  'Am7 | Fmaj7 | C | G6', 'Dm9 | G13 | Cmaj9 | Am7', 'Fm9 | Dbmaj7 | Ab | Eb', 'Em | C | G | D', 'Cm9 | Abmaj7 | Ebmaj7 | Bb',
  'Bm7 | Gmaj7 | D | A', 'Ebmaj9 | Cm7 | Fm9 | Bb7', 'Gm7 | Ebmaj7 | Bb | F', 'C#m7 | A | E | B', 'Am9 | % | Fmaj9 | Em7', 'Dbmaj9 | Bbm9 | Gbmaj9 | Ab6', 'Dm | Bb | F | C',
]
type Style = { name: string; tempo: [number, number]; kit: string; swing: number; kick: string[]; back: string[]; tops: string[]; bass: string[]; chords: string[]; lead: string[]; busy: number }
const STYLES: Style[] = [
  { name: 'house', tempo: [118, 128], kit: 'club', swing: 0.1, busy: 0.5, kick: ['x...x...x...x...'], back: ['clap[....x.......x...].reverb(0.25)'], tops: ['openhat[..x...x...x...x.].vol(0.6)\nshaker[xoxoxoxoxoxoxoxo].vol(0.5)', 'hat[xxxxxxxxxxxxxxxx].vol(0.4~0.8)\nrim[5of16].echo(0.3)'], bass: ['bass', 'bass', 'sub'], chords: ['keys', 'stab', 'saw', 'organ'], lead: ['pluck', 'marimba', 'lead'] },
  { name: 'techno', tempo: [130, 140], kit: 'club', swing: 0, busy: 0.7, kick: ['x...x...x...x...'], back: ['clap[....x.......x...]', 'rim[7of16].echo(0.4).pan(-0.5~0.5 over 3)'], tops: ['openhat[..x...x...x...x.].vol(0.7)', 'ride[..x...x...x...x.].vol(0.6)\nhat[xxxxxxxxxxxxxxxx].vol(0.5)'], bass: ['acid', 'reese', 'acid'], chords: ['stab', 'pad'], lead: ['square', 'bell'] },
  { name: 'lo-fi', tempo: [72, 88], kit: 'dust', swing: 0.26, busy: 0.4, kick: ['x.....x...x.....', 'x..x......x.....'], back: ['snare[....x.......x..o].human(0.4)'], tops: ['vinyl[x]\nhat[x.xox.x.x.xox.x.].vol(0.5).human(0.6)'], bass: ['bass', 'sub'], chords: ['keys', 'piano', 'guitar'], lead: ['piano', 'marimba', 'guitar'] },
  { name: 'trap', tempo: [134, 150], kit: 'trap', swing: 0, busy: 0.45, kick: ['x.....x...x.....', 'x......x..x..x..'], back: ['clap[........x.......].reverb(0.3)'], tops: ['hat[x.x.x.x.x.x.x.x.].ratchet(1, 1, turn(2, 3), pick(1, 4, 6)).vol(0.7~1)'], bass: ['sub'], chords: ['choir', 'pad', 'strings'], lead: ['bell', 'marimba', 'piano'] },
  { name: 'drum and bass', tempo: [168, 176], kit: 'club', swing: 0, busy: 0.5, kick: ['x.........x.....', 'x..x......x.....'], back: ['snare[....X..o.o..X...]'], tops: ['hat[x.xxx.xxx.xxx.xo].vol(0.5).human(0.4)', 'break[1.2.3.4.5.6.7.8.].highpass(500).vol(0.6)'], bass: ['reese', 'reese', 'sub'], chords: ['pad', 'stab', 'keys'], lead: ['bell', 'pluck', 'choir'] },
  { name: 'chiptune', tempo: [138, 160], kit: 'chip', swing: 0, busy: 0.75, kick: ['x..x..x.x..x..x.', 'x...x...x...x...'], back: ['snare[....x.......x.xx]'], tops: ['hat[xxxxxxxxxxxxxxxx].vol(0.5)'], bass: ['square'], chords: ['chip'], lead: ['chip', 'square'] },
]

export function surprise(seed = Math.floor(Math.random() * 1e6)): string {
  const r = rng(seed), pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]
  const s = pick(STYLES), roll = (sound: string, busy = s.busy) => dice(Math.floor(r() * 1e6), sound, SOUNDS[sound].kind, busy)
  const bass = pick(s.bass), pad = pick(s.chords), lead = pick(s.lead), chip = s.kit === 'chip'
  const f = (lo: number, hi: number) => (lo + r() * (hi - lo)).toFixed(1)
  const lines = [
    `// ${s.name[0].toUpperCase() + s.name.slice(1)}, number ${seed}`,
    `tempo  = ${Math.round(s.tempo[0] + r() * (s.tempo[1] - s.tempo[0]))}`,
    ...(s.kit !== 'club' ? [`kit    = ${s.kit}`] : []),
    ...(s.swing ? [`swing  = ${s.swing}`] : []),
    `chords = [${pick(PROGRESSIONS)}]`,
    '',
    `kick[${pick(s.kick)}]`,
    pick(s.back),
    ...pick(s.tops).split('\n'),
    '',
  ]
  const low = roll(bass)
  if (bass === 'acid') lines.push(`acid[${low}]`, `  .lowpass(slider(${Math.round(400 + r() * 900)}, 120, 4000) * (0.6~1.7 over ${pick([4, 8])}))`, `  .res(${f(0.5, 0.8)})`, '  .glide(0.05)', '  .drive(0.4)')
  else if (bass === 'reese') lines.push(`reese[${low}]`, `  .lowpass(${pick([150, 200])}~${pick([1200, 1800, 2400])} over ${pick(['1/4', '1/3', '1/2', '2'])})`, '  .drive(0.5)', '  .duck(0.6)')
  else lines.push(`${bass}[${low}]${chip ? '.oct(-2).length(0.6)' : '.duck(0.6)'}`)
  if (chip) lines.push('chip[@_______________].arp(up, 16).pan(-0.4).vol(0.7)')
  else {
    const long = ['pad', 'choir', 'strings'].includes(pad)
    lines.push(`${pad}[${long ? 'x_______________' : pick(['x..x..x.....x...', 'x_____x___x_____', '..x...x...x...x.', 'x..x..x..x..x.x.'])}]`, `  .reverb(${f(0.3, 0.6)})`, ...(pad === 'saw' ? ['  .lowpass(400~4000 over 8)'] : []), `  .duck(${f(0.3, 0.6)})`)
  }
  lines.push('', `${lead}[${roll(lead, 0.4)}]`, `  .echo(${f(0.3, 0.6)})`, ...(chip ? [] : [`  .reverb(${f(0.2, 0.5)})`]))
  if (r() < 0.5) lines.push(`  .every(4, ${pick(['reverse', 'fast(2)', '|x| x.up(12)', 'ratchet(2)'])})`)
  else lines.push(`  .mutate(${f(0.1, 0.3)})`)
  lines.push('  .vol(0.7)', '', ...pick([
    ['if bar % 4 == 3 {', '  snare[..........x.xxxX].vol(0.6)', '}'],
    ['if bar % 8 == 7 {', '  tom[5.5.3.3.1.1.1.1.].reverb(0.3)', '}'],
    ['if bar % 8 == 0 {', '  crash[x].vol(0.6)', '}'],
  ]), '')
  return lines.join('\n')
}
