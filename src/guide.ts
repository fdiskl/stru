// The guide. Every example in it is a whole program: the page can open it in
// the editor, the tests run it, and `pnpm run docs` writes it all to docs/.
import type { Sound } from './lang/words.ts'

/** A paragraph, or code to try. `code` in backticks. */
export type Block = string | { code: string }
export type Chapter = { id: string; title: string; about: string; blocks: Block[] }

export const GUIDE: Chapter[] = [
  {
    id: 'start', title: 'Your first beat', about: 'Four lines, and it’s already music.',
    blocks: [
      'Open this one. It starts playing, and it keeps playing while you change it.',
      { code: `tempo = 122

kick[x...x...x...x...]
clap[....x.......x...]
hat[..x...x...x...x.]
bass[1..1..5..1..3.1.]` },
      'Each line is a sound with its steps in `[ ]`. A step is one character: `x` hits, `.` rests. Click a step to switch it on or off, or hold the mouse down and paint along the row.',
      'On the bass line the numbers are notes. Drag one up or down to change it. Drag any other number, like the tempo, sideways.',
      'The dots on the left mute a line. Hold Shift and click one to hear that line alone. If something goes wrong, undo brings it back, whatever it was.',
      { code: `tempo = 122

kick[x...x...x...x...]
hat[xxxxxxxxxxxxxxxx].vol(0.4~0.8)
bass[1..1..5..1..3.1.].lowpass(900)
keys[x.....x...x.....].reverb(0.4)` },
      'What comes after a dot changes the sound. Chain as many as you like. Type a dot after a line and the editor lists them all.',
    ],
  },
  {
    id: 'steps', title: 'Steps', about: 'Everything that can go inside [ ].',
    blocks: [
      'The steps in `[ ]` share out one bar evenly, so 16 steps are sixteenths and 3 steps are a waltz against it. Spaces mean nothing: use them to see the beats.',
      { code: `kick[x... x... x... x...]
snare[.... X..o .o.. X...]
hat[x.xx x.xx x.xx x.xo].vol(0.5)
cowbell[x x x].vol(0.3)` },
      '`X` is loud and `o` is a ghost note. `_` holds the note before it, and `|` starts the next bar. `%` repeats the bar before, and `%3` repeats it three more times.',
      { code: `kick[x...x...x...x...]
bass[1___..5,.1...3... | % | 4___..1.4...6... | 5___..2.5...7...]
bell[5_______3_______ | %3].echo(0.4)` },
      'Square brackets inside squeeze several steps into one. `<135>` takes turns, a different one each bar, and `{135}` picks one at random.',
      { code: `kick[x...x...x...x...]
hat[x x [xx] x  x x [xxx] x].vol(0.6)
marimba[1 <3 5 8> [5 6] {2 4 9}].reverb(0.3)` },
      '`x*3` plays a step three times as fast, and `x/4` stretches it over four bars. `x?` plays half the time, `x?20%` more rarely. `3of8` spreads 3 hits evenly over 8 steps, which is most of the world’s dance rhythms.',
      { code: `tempo = 112

kick[3of8]
rim[5of16].vol(0.7)
hat[x x*2 x x*3 x? x x? x*4].vol(0.5)
conga[2of5+1].echo(0.2)` },
    ],
  },
  {
    id: 'notes', title: 'Notes, keys and chords', about: 'Numbers that fit whatever chord is playing.',
    blocks: [
      'Numbers count up the key: 1 is home, 8 is home again an octave higher. An apostrophe raises a note an octave and a comma lowers it. `3b` is flat, `4#` is sharp.',
      { code: `tempo = 100
key   = A minor

pluck[1 2 3 4 5 6 7 8].echo(0.3)
bass[1___5,___1___1'___]` },
      'Set `chords` and the numbers follow them. 1 becomes the root of the chord that’s playing, and 1, 3, 5 and 7 are always its notes. So a line you write once fits every chord.',
      { code: `tempo  = 100
chords = [Am7 | Fmaj7 | C | G]

kick[x...x...x...x...]
bass[1..1..5,.1..1.3..]
keys[x.....x...x.....].reverb(0.3)
pluck[1.3.5.3.8.5.3.5.].echo(0.4)` },
      'On `keys`, `pad` and the other sounds that play chords, `x` is the whole chord. You can also write chords as steps, stack notes with `+`, or give exact notes like `eb4`.',
      { code: `tempo = 88
key   = D dorian

keys[Dm9 . . Dm9 . . G7 .].strum(0.03)
piano[5+8 . 4+7 . 3+5 . . .].reverb(0.4)
sine[d5 f5 . a5 . . g5 .].echo(0.5).vol(0.5)` },
      'Keys: major, minor, dorian, phrygian, lydian, mixolydian, locrian, harmonic, melodic, spanish, pentatonic, blues and japanese. `.stay` makes a line count from the key and ignore the chords.',
      { code: `tempo  = 84
key    = A minor
chords = [Am | Dm | F | E].slow(2)

pad[x_______________].reverb(0.6)
// The same three notes the whole time, while the chords move under them.
bell[1.3.5...3.5.8...].stay.echo(0.5)
sub[1_______________]` },
    ],
  },
  {
    id: 'sound', title: 'Shaping the sound', about: 'Effects, and making them move.',
    blocks: [
      '`.lowpass` darkens, `.highpass` thins, `.res` makes the filter whistle, `.drive` adds grit. `.reverb` is a room and `.echo` keeps time with the song.',
      { code: `tempo = 126
key   = F minor

kick[x...x...x...x...]
saw[1.1.8.1.3.1.7.1.]
  .lowpass(900)
  .res(0.5)
  .drive(0.3)
  .echo(0.3)` },
      'Any of those numbers can move. `300~3000 over 4` swings between the two and back every four bars. `0..1 over 8` climbs for eight bars, then starts again.',
      { code: `tempo = 126
key   = F minor

kick[x...x...x...x...]
saw[1.1.8.1.3.1.7.1.].lowpass(300~3000 over 4).res(0.5)
noise[x_______________].highpass(500..9000 over 8).vol(0..0.4 over 8)
hat[xxxxxxxxxxxxxxxx].pan(-0.7~0.7 over 2).vol(0.5)` },
      'Several values share out the bar. `.echo(0, 0, 0, 0.8)` only throws the last beat into the echo.',
      { code: `tempo = 96

kick[x..x..x.x..x..x.]
snare[....x.......x...].echo(0, 0, 0, 0.8)
keys[x.x.x.x.x.x.x.x.].lowpass(400, 900, 2000, 5000)` },
      '`.duck` makes a sound dip whenever the kick hits, the pumping of a lot of dance music.',
      { code: `tempo  = 124
chords = [Am9 | Fmaj7]

kick[x...x...x...x...]
saw[x_______________].duck(0.9).lowpass(3000)
sub[1_______________].duck(0.7)` },
    ],
  },
  {
    id: 'time', title: 'Playing with time', about: 'Swing, odd lengths, fills and reversals.',
    blocks: [
      '`swing` leans on the off-beats, for the whole song or for one line. `.human` loosens the timing.',
      { code: `tempo = 92
swing = 0.3
kit   = dust

kick[x.....x...x.....]
snare[....x.......x...].human(0.4)
hat[x.x.x.x.x.x.x.xx].vol(0.5)` },
      '`.fast(2)` and `.slow(2)` squeeze and stretch. `.shift(1/16)` slides a line later. `.ratchet` splits hits.',
      { code: `tempo = 134

kick[x...x...x...x...]
hat[x.x.x.x.x.x.x.x.].ratchet(1, 1, 1, 3).vol(0.6)
pluck[1 5 8 3].fast(2)
bell[5 3 1].slow(2).shift(1/16).echo(0.5)` },
      'With `.grid(16)` every step is a sixteenth, however many there are. Seven steps then take 7 sixteenths, so the line drifts round the bar and meets the beat again later.',
      { code: `tempo = 120
key   = C minor

kick[x...x...x...x...]
marimba[1.3.5.8].grid(16)
bell[5..3.].grid(16).oct(1).echo(0.4)` },
      '`.rhythm` takes the notes from one line and the rhythm from another.',
      { code: `tempo = 118
key   = E minor

kick[x...x...x...x...]
square[1 5 8 7 3].rhythm[x..x..x..x..x.x.].lowpass(1500).echo(0.3)` },
      '`.every(4, …)` does something on every fourth bar. Give it the name of any effect, or write your own with `|x|`.',
      { code: `tempo = 122
key   = G minor

kick[x...x...x...x...].every(4, fast(2))
lead[5.3.1.3.5...8...].every(2, reverse).every(4, |x| x.up(12).echo(0.6))` },
      '`beats = 3` makes the bar three beats long. It can be any whole number.',
      { code: `tempo  = 144
beats  = 3
chords = [Dm | Gm | A | Dm]

kick[x.....]
hat[..x.x.].vol(0.6)
piano[1.3.5.].echo(0.2)
strings[x_____].vol(0.5)` },
    ],
  },
  {
    id: 'chance', title: 'Leaving it to chance', about: 'Dice that keep a song moving.',
    blocks: [
      '`.chance(0.6)` plays each hit six times out of ten. `.mutate(0.2)` keeps changing a few notes. `.sometimes(…)` does something on about half of the bars.',
      { code: `tempo = 116
key   = B minor

kick[x...x...x...x...]
rim[xxxxxxxxxxxxxxxx].chance(0.4).pan(-0.5~0.5)
pluck[1.3.5.8.7.5.3.2.].mutate(0.3).echo(0.4)
bass[1..1..1.1..1..5,.].sometimes(up(12))` },
      '`pick` chooses, `rand` gives a number and `drift` wanders smoothly. They roll once per bar. `chance(0.2)` on its own is a yes or no.',
      { code: `tempo = 108
key   = D minor

kick[x..x..x...x.x...]
sine[1.5.3.8.].oct(pick(0, 1, 2)).echo(0.5)
saw[1_______].lowpass(drift(200, 2000))
if chance(0.3) { crash[x].vol(0.4) }` },
      '`dice(7)` invents a whole pattern, and the 7 remembers which. Click the word `dice` for another. When you like one, put the cursor on it and press “Write out the steps”.',
      { code: `tempo  = 124
chords = [Fm9 | Dbmaj7 | Ab | Eb]

kick(dice(3))
hat(dice(12)).vol(0.5)
bass(dice(7)).duck(0.5)
marimba(dice(21)).echo(0.3)` },
      'It isn’t chaos: the same bar of the same song always rolls the same, so what you render is what you heard.',
    ],
  },
  {
    id: 'code', title: 'Thinking in bars', about: 'if, turn, match and for.',
    blocks: [
      'The whole program runs again for every bar, and `bar` says which one it is, counting from 0. So a drum fill is an `if`.',
      { code: `tempo = 126

kick[x...x...x...x...]
hat[..x...x...x...x.]

if bar % 4 == 3 {
  snare[..........x.xxxX]
}
if bar % 8 == 0 { crash[x].vol(0.5) }` },
      '`%` is what’s left after dividing. `bar % 4` counts 0, 1, 2, 3 and starts over, so `bar % 4 == 3` is true on the last bar of every four.',
      '`turn` gives a different value each bar. `turn(0, 5) over 8` shares eight bars out: four of 0, then four of 5.',
      { code: `tempo = 122

kick[x...x...x...x...]
saw[c3 . c3 eb3 . c3 g3 .].up(turn(0, 3, 5, 3) over 8).lowpass(1200)
hat[xxxxxxxx].ratchet(turn(1, 1, 2, 3)).vol(0.5)` },
      '`match` picks one of several, and `for` layers things up.',
      { code: `tempo  = 100
chords = [Em | C | G | D]

match bar % 8 {
  0..4 => kick[x...x...x...x...],
  4..7 => kick[x..x..x.x..x..x.],
  _    => kick[x x x x x x x*2 x*4],
}

for i in 0..4 {
  bell[1.5.8.5.].shift(i / 16).pan(i * 0.5 - 0.75).vol(0.6 - i * 0.12)
}` },
    ],
  },
  {
    id: 'names', title: 'Naming things', about: 'Patterns, effects and instruments of your own.',
    blocks: [
      'A pattern can have a name, and so can a chain of effects with nothing in front of it. Yours then work like the built-in ones.',
      { code: `tempo = 124
key   = C minor

riff = [1.1.5.1.3.1.7.5.]
dub  = echo(0.6).reverb(0.4).lowpass(1800)

kick[x...x...x...x...]
bass(riff)
pluck(riff + 2).oct(1).dub
rim[..x..x....x..x..].dub` },
      '`fn` makes an instrument or a whole part. Whatever plays inside it plays where you call it.',
      { code: `tempo = 172
key   = F minor

fn wobble(notes, speed = 1/4) {
  reese(notes).lowpass(140~1900 over speed).res(0.4).drive(0.5)
}

fn beat() {
  kick[x.........x.....]
  snare[....X..o.o..X...]
  hat[x.xxx.xxx.xxx.xo].vol(0.5)
}

beat()
wobble([1_______5,___7,___])
if bar % 2 == 1 { wobble([8___], 1/8).vol(0.5) }` },
      '`|x|` is a small function without a name. `x` is whatever it’s given.',
      { code: `tempo = 128
key   = A minor

wide = |x| x.pan(-0.8) + x.shift(1/64).pan(0.8)

kick[x...x...x...x...]
saw[1...3...5...3.2.].wide.lowpass(2500)` },
    ],
  },
  {
    id: 'scenes', title: 'A whole song', about: 'Scenes, their order, and launching them by hand.',
    blocks: [
      'A `scene` is a part of the song and how many bars it lasts. They play in the order you wrote them, or in the order you give `song`. Whatever is outside the scenes plays all the time.',
      { code: `tempo  = 124
chords = [Am | F | C | G]

song(intro, drop, rest, drop)

scene intro(4) {
  pad[x_______________].lowpass(300..3000 over 4)
  hat[..x...x...x...x.]
}

scene drop(8) {
  kick[x...x...x...x...]
  bass[1..1..1.5,..1.7,..].duck(0.6)
  saw[x..x..x...x..x..].duck(0.7).lowpass(3000)
  if bar == 0 { crash[x] }
  if bar == bars - 1 { snare[x x x x x*2 x*2 x*4 x*4].vol(0.3..0.9) }
}

scene rest(4) {
  piano[5.3.1.3.2...1...].reverb(0.5)
  riser[x/4].vol(0.5)
}` },
      'While it plays, click a scene’s name to jump to it on the next bar. It then repeats until you click another. Inside a scene `bar` counts from its start, and `bars` is its length.',
      '`mix` is everything at once, for the sweep before a drop.',
      { code: `tempo  = 126
chords = [Fm | Db | Ab | Eb]

kick[x...x...x...x...]
stab[..x..x..x..x..x.].echo(0.3)
bass[1.1.1.1.1.1.1.1.].duck(0.5)

if bar % 8 >= 6 { mix.highpass(40..1500 over 2) }` },
    ],
  },
  {
    id: 'samples', title: 'Recordings', about: 'Your own sounds, chopped and shuffled.',
    blocks: [
      'Drop an audio file anywhere on the page, or record one under Sounds. It gets a name and works like any other sound. A short one is a hit you can tune with numbers. A long one is cut into 8 slices, played with 1 to 8.',
      '`break` is a drum break that’s already cut.',
      { code: `tempo = 165

break[1.2.3.4.5.6.7.8.]
sub[1_____1___5,_____]` },
      { code: `tempo = 165

break[1.2.3.3.5.2*2 7.[88]. | 1.1.3.4*3 5.6.3.8.]
sub[1_____1___5,_____ | 3_______1_______]` },
      '`.chop(16)` cuts the whole recording into pieces, and what comes after works on the pieces: reverse them, drop some, or `.shuffle` them.',
      { code: `tempo = 160

// Click the word shuffle for another order. Without a number it changes every bar.
break[x].chop(16).shuffle(3)
break[x].chop(8).chance(0.4).echo(0.5).highpass(1500).vol(0.6)
sub[1___..1.5,_______]` },
      '`.shuffle` works on ordinary steps too. The rhythm stays, and the notes trade places.',
      { code: `tempo = 110
key   = E minor

kick[x...x...x...x...]
marimba[1.3.5.8..7.5.3..].shuffle.echo(0.3)` },
    ],
  },
  {
    id: 'live', title: 'Playing live', about: 'Sliders, jamming, effects to hold, and drawings.',
    blocks: [
      '`slider` and `toggle` put real controls in the code. Moving one changes the text, so undo and sharing just work.',
      { code: `tempo = 130
key   = G minor

cutoff = slider(900, 150, 8000)

kick[x...x...x...x...]
acid[1.1'.1.3.1.7,.1.1'.].lowpass(cutoff).res(0.7).glide(0.05)
if toggle(true) { clap[....x.......x...] }
if toggle(false) { ride[..x...x...x...x.] }` },
      '`mouse.x` and `mouse.y` follow the pointer, from 0 to 1.',
      { code: `tempo = 90
key   = D minor

pad[x_______________].lowpass(200 + mouse.x * 5000).res(mouse.y * 0.8)
bell[1.5.8.5.3.7.5.3.].vol(mouse.y).echo(0.6)` },
      'Put the cursor on a line and press Jam. The letter keys play notes in time, and what you play is written down as steps. A MIDI keyboard works too.',
      'Click outside the text and hold 1 to 8 for stutter, tape stop and the other effects, or hold the buttons at the bottom right. They bend the whole mix while you hold them and leave the code alone.',
      '`.scope`, `.spectrum` and `.notes` draw a line’s waveform, frequencies or notes under it.',
      { code: `tempo = 120
key   = C minor

kick[x...x...x...x...].scope
reese[1_______5,_______].lowpass(150~2500 over 2).spectrum
pluck[1.3.5.8.7.5.3.2.].echo(0.3).notes` },
    ],
  },
  {
    id: 'tools', title: 'Tidying up and writing out', about: 'Shorter code, or every step in full.',
    blocks: [
      'Tidy up rewrites your song so that whatever repeats is said once. It keeps a change only if the song still plays the same notes. Open this and press it.',
      { code: `tempo = 124
key   = C minor

scene verse(4) {
  kick[x...x...x...x... | x...x...x...x... | x...x...x...x... | x...x...x...x...]
  hat[..x...x...x...x.].vol(0.5)
  bass[1..1..1. | 4..4..4. | 5..5..5. | 1..1..1.].lowpass(700)
}

scene chorus(4) {
  kick[x...x...x...x... | x...x...x...x... | x...x...x...x... | x...x...x...x...]
  hat[..x...x...x...x.].vol(0.5)
  saw[c3 eb3 g3 eb3 | f3 ab3 c4 ab3 | g3 bb3 d4 bb3 | c3 eb3 g3 eb3].lowpass(2500)
}` },
      '“Write it out” does the opposite for one line. Put the cursor on the `saw` here and press it at the bottom left: every note of all four bars is then there to change.',
      { code: `tempo = 120

kick[x...x...x...x...]
saw[c3 eb3 g3 eb3].up(turn(0, 5, 7, 0)).lowpass(2500)` },
      '“Turn into numbers” swaps note names for numbers in the key. The line then moves when you change the key. In a song with chords it also adds `.stay`. Take that away and the line follows the chords.',
      { code: `tempo = 108

kick[x...x...x...x...]
lead[e4 g4 a4 . b4 a4 g4 e4 | d4 e4 g4 . e4 . . .].echo(0.3)
bass[e2 . . e2 . . b1 .]` },
      'If the code has a mistake, the last version that worked keeps playing. The message under the line says what’s wrong, and often has a button that fixes it.',
    ],
  },
  {
    id: 'recipes', title: 'Recipes', about: 'Small starts for a dozen styles.',
    blocks: [
      'House, with a stab that pumps.',
      { code: `// House
tempo  = 124
chords = [Dm9 | % | Bbmaj7 | C]

kick[x...x...x...x...]
clap[....x.......x...].reverb(0.2)
openhat[..x...x...x...x.].vol(0.5)
shaker[xoxoxoxoxoxoxoxo].vol(0.4)
stab[x..x..x...x..x..].duck(0.7).echo(0.25)
bass[1..1..1'...1.5,.7,.].duck(0.5)` },
      'Dub techno: one chord and a lot of echo.',
      { code: `// Dub techno
tempo = 118
key   = C minor

kick[x...x...x...x...].lowpass(2500)
hat[..x...x...x...x.].vol(0.4).echo(0.2)
stab[...Cm7...... ... .Cm7..]
  .lowpass(300~1800 over 7)
  .echo(0.8).feedback(0.75)
  .reverb(0.6)
sub[1.....1...1.....]
vinyl[x].vol(0.4)` },
      'Boom bap, late and dusty.',
      { code: `// Boom bap
tempo  = 88
kit    = dust
swing  = 0.3
chords = [Am9 | Dm9]

kick[x......x..x.....]
snare[....X.......X..o].human(0.3)
hat[x.x.x.x.x.x.x.x.].vol(0.5).human(0.5)
keys[x_____..x___....].chorus(0.5).lowpass(1500)
bass[1.....1.5,.1...3.].lowpass(600)
vinyl[x].vol(0.6)` },
      'Jungle: chop, shuffle, repeat.',
      { code: `// Jungle
tempo = 168
key   = E minor

break[x].chop(16).shuffle(pick(3, 11, 42)).every(4, reverse)
break[1...3...5...7...].lowpass(900).vol(0.6)
sub[1_____..5,___..3_ | 1_____..7,_______].drive(0.3)
pad[x_______________].reverb(0.7).vol(0.5)
if bar % 8 == 0 { crash[x].echo(0.4) }` },
      'Acid.',
      { code: `// Acid
tempo = 136
key   = A phrygian

kick[x...x...x...x...].drive(0.3)
openhat[..x...x...x...x.].vol(0.6)
acid[1.1'1.3!1.1.1'2b..7,1]
  .lowpass(slider(700, 120, 4000) * (0.6~1.8 over 8))
  .res(0.75).drive(0.5).glide(0.06)` },
      'Afrobeat, built from evenly spread hits.',
      { code: `// Afrobeat
tempo = 112
key   = G mixolydian
swing = 0.1

kick[x..x..x...x.x...]
rim[x..x..x...x.x...].vol(0.8)
conga[5.5 3 . 5 3 . 5.5 3 . 1 1 .].vol(0.8)
shaker[xoxxxoxxxoxxxoxx].vol(0.5)
guitar[8.5.6.5.8.9.8.5.].length(0.4).echo(0.15)
bass[1..1..5,.7,.1.....]` },
      'A waltz.',
      { code: `// Waltz
tempo  = 156
beats  = 3
chords = [Em | Am | D | G | C | Am | B7 | Em]

bass[1_____]
piano[..x.x.].length(0.6).reverb(0.3)
strings[5_____ | 8___7_ | 5_____ | 3_____].oct(1).vol(0.6).reverb(0.5)
bell[1.3.5.].chance(0.5).vol(0.4)` },
      'Ambient: loops of different lengths that never line up.',
      { code: `// Ambient
tempo = 66
key   = D lydian

pad[1+3+5_______________].slow(2).reverb(0.8).chorus(0.5)
bell[1...5..3.....].grid(8).echo(0.6).reverb(0.7).vol(0.5)
sine[8.....5......3....].grid(8).oct(1).echo(0.7).reverb(0.8).vol(0.3)
sub[1_______________].slow(2).vol(0.6)` },
      'Chiptune: chords as very fast runs.',
      { code: `// Chiptune
tempo  = 150
kit    = chip
chords = [Am | F | C | G]

kick[x...x...x...x...]
snare[....x.......x.x.]
hat[xxxxxxxxxxxxxxxx].vol(0.4)
chip[@_______________].arp(up, 32).vol(0.5).pan(-0.4)
square[1.1.1'.1.1.1.1'.1.].oct(-1)
chip[5.5.8.5.3.2.1.2.].pan(0.4).echo(0.3)` },
      'Trap hats: `.ratchet` does the rolls.',
      { code: `// Trap
tempo  = 142
kit    = trap
chords = [F#m | % | D | C#]

kick[x.....x...x.....]
clap[........x.......].reverb(0.3)
hat[x.x.x.x.x.x.x.x.].ratchet(1, turn(1, 2), 1, pick(2, 3, 4)).vol(0.6~1)
sub[1_____1___5,_....].drive(0.3).glide(0.06)
bell[5.3.1.3.8...7...].echo(0.4).vol(0.6)` },
      'Phasing: two copies of a line, one slightly longer.',
      { code: `// Phasing
tempo = 132
key   = B dorian

line = [1 5 8 9 3' 5 1 9 8 3' 5]

marimba(line).grid(16).pan(-0.6)
marimba[1 5 8 9 3' 5 1 9 8 3' 5 .].grid(16).pan(0.6)
sub[1_______________].slow(4).vol(0.5)` },
      'A build-up: everything climbs for eight bars, then drops.',
      { code: `// Build-up
tempo  = 128
chords = [Fm | Db | Ab | Eb]

scene build(8) {
  snare[xxxxxxxx].ratchet(if bar >= 6 { 4 } else if bar >= 4 { 2 } else { 1 }).vol(0.2..0.8 over 8)
  saw[x_x_x_x_x_x_x_x_].lowpass(200..6000 over 8)
  riser[x/8].vol(0.6)
  mix.highpass(30..500 over 8)
}

scene drop(8) {
  if bar == 0 { crash[x] boom[x] }
  kick[x...x...x...x...]
  openhat[..x...x...x...x.].vol(0.5)
  saw[x..x..x.x..x..x.].duck(0.9).lowpass(6000)
  bass[1.1'.1.1'1.5.1.7,..].duck(0.7)
}` },
    ],
  },
  {
    id: 'strudel', title: 'Coming from Strudel', about: 'What’s different, and how to bring your songs.',
    blocks: [
      'Paste a Strudel program under Import, or straight into the editor. The importer works out every note it plays and checks its translation against that. If the song links to samples, the ones it uses are downloaded.',
      '`$: s("bd*4, [~ cp]*2, hh*8")` is three lines here, one for each sound.',
      { code: `kick[x...x...x...x...]
clap[....x.......x...]
hat[xxxxxxxx]` },
      '`note("<c2 eb2>*4").s("sawtooth").lpf(sine.range(200, 2000).slow(4))` becomes this.',
      { code: `saw[c2 eb2 c2 eb2].lowpass(200~2000 over 4)` },
      '`n("0 2 4 7").scale("A:minor").every(4, x => x.rev())`: numbers start at 1, and the key is a setting.',
      { code: `key = A minor
sine[1 3 5 8].every(4, reverse, 0)` },
      '`<a b>*8` is where the two feel most different. In Strudel a cycle is a loop you speed up. Here you write the bar, and `|` gives you the next one.',
      { code: `bass[c2 c2 eb2 g2 | f2 f2 ab2 c3 | %].glide(0.05)` },
      'Random rolls and exact chord voicings come out different. The importer lists whatever it couldn’t carry over.',
    ],
  },
  {
    id: 'share', title: 'Keeping and sharing', about: 'Links, audio and MIDI.',
    blocks: [
      'Your code is saved in the browser as you type. When you open another song, yours goes to the top of Songs. “Keep a copy” there saves this version while you carry on. A short comment on the first line is the song’s name.',
      { code: `// Tuesday night
tempo = 118
key   = A minor

kick[x...x...x...x...]
bass[1..1..5,.1..1.3..]` },
      'Share gives you a link with the whole song inside it, so nothing is uploaded. Your own recordings don’t travel with the link.',
      'Save WAV renders the finished sound, usually much faster than playing it. Save MIDI writes just the notes, to carry on in another program.',
    ],
  },
]

/** One thing that can go in [ ]: what to write, what it does, and a song to try it in. */
export const STEP_HELP: [string, string, string][] = [
  ['x X o', 'A hit, an accent, a ghost note. On keys and pads, x is the whole chord.', 'snare[x.o.X.o.x.o.X.oo]'],
  ['.', 'A rest.', 'kick[x..x..x.]'],
  ['1 to 9', 'Notes. 1 is the root, and 1 3 5 always belong to the chord.', 'chords = [Am | F]\nlead[1 3 5 8 9 7 5 3]'],
  ["5' 5,", 'The same note an octave up or down.', "bass[5 5' 5 5,]"],
  ['3b 4#', 'Flat and sharp.', 'key = C major\nkeys[1 3b 4# 5]'],
  ['_', 'Hold the note before.', 'lead[1___5_3_]'],
  ['|', 'The next bar.', 'bass[1.1. | 4.4. | 5.5. | 1...]'],
  ['% %3', 'The same bar again, or 3 more times.', 'bass[1.1.1.1. | %2 | 5.5.4.2.]'],
  ['[13]', 'Two steps in the space of one.', 'marimba[1 [35] 8 [5 3 1]]'],
  ['<135>', 'Take turns, one each bar.', 'keys[1 5 <3 5 8> 5]'],
  ['{135}', 'Pick one at random.', 'pluck[1 {3 5 8} 5 {2 4 6}]'],
  ['1+3+5', 'Together.', 'piano[1+3+5 . 2+4+6 .]'],
  ['x*3 x/4', 'Three times as fast. Once every four bars.', 'hat[x x x x*3]\ncrash[x/4]'],
  ['x? x?20%', 'Maybe.', 'kick[x...x...]\nrim[x? x? x?20% x?]'],
  ['5!', 'Accent.', 'acid[1 1 5! 1 1 3! 1 1]'],
  ['3of8', 'Spread 3 hits evenly over 8 steps.', 'kick[x...x...]\nconga[3of8]'],
  ['1-8', 'A run.', 'bell[1-8]'],
  ['c4 eb3', 'Exact notes, if you prefer. Without the number, c d e f g a b sit in the sound’s own octave.', 'saw[c4 eb3 g f#4]'],
  ['Am7 F', 'Chords. @ is whichever chord is playing.', 'chords = [Am7 | F]\nkeys[@ . Am7 . @ . F .]'],
]

/** A whole program around every word there is. */
export const TRY: Record<string, string> = {
  lowpass: 'saw[1.5.3.8.].lowpass(300~3000 over 4)', highpass: 'break[12345678].highpass(400~4000 over 4)', res: 'saw[1.1.5.1.].lowpass(300~2000 over 2).res(0.8)',
  vowel: 'saw[1___5___].vowel(a, e, o)', drive: 'bass[1.1.5,.1.].drive(0.7)', crush: 'keys[x..x..x.].crush(4)', chorus: 'keys[x___x___].chorus(0.8)', attack: 'saw[1___5___].attack(0.4)',
  decay: 'keys[1.3.5.8.].decay(turn(0.15, 0.5))', release: 'pluck[1...5...].release(3)', length: 'saw[1.1.5.1.].length(turn(0.3, 1, 2))',
  vol: 'hat[xxxxxxxxxxxxxxxx].vol(0.2~1)', pan: 'hat[xxxxxxxx].pan(-1~1 over 2)', echo: 'snare[..x.....].echo(0.6)', echotime: 'pluck[1...5...].echo(0.7).echotime(1/8)', feedback: 'rim[x...............].echo(0.8).feedback(0.85)',
  reverb: 'clap[x...x...].reverb(0.8)', duck: 'kick[x...x...x...x...]\nsaw[1_______________].duck(0.9)',
  fast: 'bell[1 3 5 8].fast(2)', slow: 'bell[1 3 5 8].slow(2)', shift: 'kick[x...x...]\nrim[x...x...].shift(1/16)', grid: 'kick[x...x...x...x...]\nmarimba[1.3.5.8].grid(16)', swing: 'hat[xxxxxxxxxxxxxxxx].swing(0.33)\nkick[x...x...]',
  rhythm: 'pluck[1 3 5].rhythm[x..x..x.]', reverse: 'bell[1.3.5.8.].reverse', every: 'bell[1.3.5.8.].every(4, reverse)', ratchet: 'hat[x.x.x.x.].ratchet(1, 1, 1, 3)', chop: 'break[x].chop(8).reverse', shuffle: 'break[x].chop(8).shuffle(3)',
  human: 'hat[xxxxxxxxxxxxxxxx].human(0.8)\nkick[x...x...]', oct: 'bell[1.3.5.8.].oct(turn(0, -1, 1))', up: 'saw[1.3.5.3.].up(turn(0, 7, 5, 7))', harmony: 'lead[1.2.3.5.].harmony(3)', arp: 'keys[Am7___F___].arp(up, 16)',
  strum: 'guitar[Am...F...].strum(0.08)', open: 'piano[Am7...Fmaj7...].open', glide: "acid[1.8.1.5'.].glide(0.12)", stay: 'chords = [Am | F | C | G]\npad[x___]\nbell[1.3.5.3.].stay',
  chance: 'kick[x...x...]\nif chance(0.5) { crash[x] }\nhat[xxxxxxxxxxxxxxxx].chance(0.6)', sometimes: 'bell[1.3.5.8.].sometimes(fast(2))', mutate: 'marimba[1.3.5.3.8.5.3.2.].mutate(0.4)',
  scope: 'saw[1...5...].lowpass(300~3000 over 2).scope', spectrum: 'saw[1...5...].lowpass(300~5000 over 2).spectrum', notes: 'pluck[1.3.5.8.7.5.3.2.].notes',
  kit: 'kick[x...x...].kit(dust)\nsnare[..x...x.].kit(trap)', mute: 'kick[x...x...]\nhat[..x...x.].mute', solo: 'kick[x...x...]\nhat[..x...x.].solo',
  tempo: 'tempo = 160\nkick[x...x...x...x...]\nhat[..x...x...x...x.]', key: 'key = D japanese\nbell[1 2 3 4 5 6 5 3]', chords: 'chords = [Am | F | C | G]\nkeys[x..x..x.]\nbass[1.1.5,.1.]', colours: 'colours = ocean.A(300)\nchords = [Am | F | C | G]\nkeys[x..x..x.]', beats: 'beats = 3\ntempo = 140\nkick[x..]\nhat[.xx]',
  bar: 'kick[x...x...x...x...]\nif bar % 4 == 3 { snare[xxxx] }', bars: 'scene drop(4) {\n  kick[x...x...x...x...]\n  if bar == bars - 1 { snare[xxxxxxxx] }\n}', mix: 'kick[x...x...]\nsaw[1.5.3.8.]\nmix.lowpass(300..12000 over 4)', mouse: 'saw[1.5.3.8.].lowpass(200 + mouse.x * 5000)',
  dice: 'kick[x...x...x...x...]\nbass(dice(7))', turn: 'saw[c3 e3 g3 e3].up(turn(0, 5) over 4)', pick: 'pluck[1.3.5.3.].oct(pick(-1, 0, 1))', rand: 'saw[1.1.1.1.].lowpass(rand(200, 4000))', drift: 'saw[1_______].lowpass(drift(200, 4000))',
  slider: 'saw[1.5.3.8.].lowpass(slider(800, 100, 8000))', toggle: 'kick[x...x...]\nif toggle(true) { clap[..x...x.] }', song: 'song(a_part, b_part, a_part)\nscene a_part(2) { kick[x...x...] }\nscene b_part(2) { snare[x.xx] }',
  floor: 'saw[c3 g3 c4 g3].up(floor(bar / 2) % 4 * 2)', min: 'hat[xxxxxxxx].vol(min(bar / 8, 1))', max: 'hat[xxxxxxxx].vol(max(1 - bar / 8, 0.2))',
  fn: 'fn wub(notes) { saw(notes).lowpass(200~2k over 1/4) }\nwub([1___5,___])', scene: 'scene one(2) { kick[x...x...] }\nscene two(2) { kick[xxxx] snare[..x.] }', if: 'kick[x...x...]\nif bar % 2 == 0 { hat[xxxx] } else { hat[xxxxxxxx] }', else: 'if bar % 4 < 2 { bell[1.3.] } else { bell[5.8.] }',
  for: 'for i in 0..3 { bell[1.5.].shift(i/16).oct(i - 1) }', match: 'match bar % 4 {\n  3 => snare[xxxx],\n  _ => snare[.x.x],\n}\nkick[x.x.]',
}

/** Something to try a sound with. */
export const trySound = (name: string, s: Sound) => `${name}[${s.kind === 'drum' ? (/^(riser|vinyl|noise|crash|boom)$/.test(name) ? 'x_______________' : 'x...x...x..x..x.') : s.kind === 'slice' ? '1.2.3.4.5.6.7.8.' : s.kind === 'poly' ? 'x_____x___x_____' : '1..1..5.3.1.8...'}]`
/** Examples of a line or two get a beat and a key, if they don't bring their own. */
export function whole(word: string, code: string): string {
  const about = `// ${word}`, set = (name: string) => new RegExp(`^${name}\\s*=`, 'm').test(code)
  return `${about}\n${set('tempo') ? '' : 'tempo = 112\n'}${set('key') || set('chords') ? '' : 'key = A minor\n'}\n${code}\n`
}
