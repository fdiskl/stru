// Songs to open, take apart and break.
export type Song = { name: string; about: string; code: string }

export const SONGS: Song[] = [
  {
    name: 'First light',
    about: 'House. Start here.',
    code: `// Press play. Then change anything: it keeps going while you type.
tempo  = 122
chords = [Am7 | Fmaj7 | C | G6]

kick[x...x...x...x...]
clap[....x.......x...].reverb(0.25)
hat[..x...x...x...x.].vol(0.6)
shaker[xoxoxoxoxoxoxoxo].vol(0.5)

// Numbers are notes. They follow the chords by themselves.
bass[1..1..1'.5,..1.7,..].duck(0.6)
keys[x..x..x.....x...].duck(0.4).reverb(0.35)

lead[5__3__1'_____7_5_ | 3_______........ | 3__5__8_____7_5_ | 2_______........]
  .vol(0.5)
  .lowpass(slider(1800, 300, 6000))
  .echo(0.5)
  .reverb(0.4)

// The whole program runs again every bar, so a fill is just an if.
if bar % 4 == 3 {
  snare[..........x.xxxX].vol(0.6)
}
`,
  },
  {
    name: 'Pressure drop',
    about: 'Drum and bass, in scenes. Click a scene name to launch it.',
    code: `tempo  = 172
key    = F minor
chords = [Fm9 | % | Dbmaj7 | Eb]

fn wobble(notes, speed) {
  reese(notes)
    .lowpass(140~1900 over speed)
    .res(0.45)
    .drive(0.55)
    .duck(0.6)
}

fn beat() {
  kick[x.........x.....]
  snare[....X..o.o..X...].reverb(0.12)
  hat[x.xxx.xxx.xxx.xo].vol(0.5).human(0.4)
}

scene intro(8) {
  pad[x_______________].lowpass(300..3000 over 8).reverb(0.7)
  break[1.2.3.4.5.6.7.8.].highpass(1200).vol(0.5)
  bell[5..3..1'..5..3.2.].echo(0.6).vol(0.5)
  if bar >= 6 { snare[x*8 x*8].vol(0.1..0.7) }
}

scene drop(16) {
  beat()
  if bar == 0 { crash[x] boom[x] }
  // Two bars of question, two bars of answer.
  if bar % 4 < 2 {
    wobble([1_______5,___7,___], 1/4)
  } else {
    wobble([1_____1_3___5___], turn(1/3, 1/6, 1/8))
  }
  stab[...x......x.....].echo(0.5).vol(0.7).every(4, reverse)
  if bar == bars - 1 { snare[x.x.xxxx x*2 x*2 x*2 x*2 x*2 x*2 x*2 x*2].vol(0.3..1) }
}

scene breathe(8) {
  choir[x_______________].vowel(turn(a, o)).reverb(0.8)
  sub[1_______________]
  bell[5..3..1'..5..3.2.].echo(0.7)
  if bar >= 4 { riser[x/4].vol(0.7) }
}
`,
  },
  {
    name: 'Rain on tape',
    about: 'Lo-fi hip hop. Dusty and late.',
    code: `tempo  = 78
kit    = dust
swing  = 0.28
chords = [Dm9 | G13 | Cmaj9 | Am9]

vinyl[x].vol(0.7)

kick[x.....x...x.....]
snare[....x.......x..o].human(0.4)
hat[x.xox.x.x.xox.x.].vol(0.5).human(0.6)

keys[x_____x___x_____]
  .strum(0.025)
  .chorus(0.5)
  .lowpass(1400)
  .reverb(0.3)

bass[1_____1.5,_..1'...].lowpass(500)

// A melody that never quite repeats.
piano[5.3.....2.1..... | ....5.6.8___5_..]
  .mutate(0.25)
  .human(0.5)
  .echo(0.35)
  .reverb(0.4)
  .vol(0.8)
`,
  },
  {
    name: 'Acid rain',
    about: 'Techno. Drag the slider while it plays.',
    code: `tempo = 134
key   = A phrygian

squelch = slider(700, 120, 4000)

kick[x...x...x...x...].drive(0.3)
openhat[..x...x...x...x.].vol(0.7)
clap[....x.......x...].reverb(0.2)
rim[5of16].pan(-0.5~0.5 over 2).echo(0.3)

acid[1.1'1.3!1.1.1'2b..7,1]
  .lowpass(squelch * (0.6~1.8 over 8))
  .res(0.75)
  .drive(0.5)
  .glide(0.06)
  .echo(0.25)
  .every(4, |line| line.reverse.up(12))

// Three notes against sixteen steps: it takes three bars to come back around.
square[1 5 8].rhythm[x..x..x..x..x..x]
  .length(0.4)
  .echo(0.6)
  .pan(-0.7, 0.7)
  .vol(0.5)

if bar % 8 == 7 { snare[x.x.x.x.xxxxxxxx].vol(0.1..0.8) }
if bar % 8 == 0 { crash[x].vol(0.6) }
`,
  },
  {
    name: 'Glass garden',
    about: 'Ambient. Loops of different lengths that drift apart.',
    code: `tempo  = 64
chords = [Dbmaj9 | Bbm9 | Gbmaj9 | Ab6].slow(2)

pad[x_______________].vol(0.8).reverb(0.8).chorus(0.6)

// Each layer has its own length, so they keep meeting in new places.
for i in 0..4 {
  bell[5..3.. 8.. 7.. 2..]
    .grid(8 + i)
    .oct(turn(0, -1, 0, 1))
    .chance(0.6)
    .pan(i * 0.5 - 0.75)
    .vol(0.5 - i * 0.08)
    .echo(0.6)
    .reverb(0.8)
}

harp = guitar([1358 5'3'8 5]).slow(2).strum(0.05).reverb(0.7).echo(0.3).vol(0.7)
harp

sub[1_______________].vol(0.6)
if chance(0.4) { choir[5_______________].vowel(o, u).reverb(1).vol(0.5) }

mix.lowpass(1200~9000 over 16)
`,
  },
  {
    name: 'Boss level',
    about: 'Chiptune at full tilt.',
    code: `tempo  = 150
kit    = chip
chords = [Em | C | G | D]

kick[x..x..x.x..x..x.]
snare[....x.......x.xx]
hat[xxxxxxxxxxxxxxxx].vol(0.5)

square[1.1'.1.1'.1.1'.1.1'.].oct(-2).length(0.6)

// One held chord per bar, broken into a run.
chip[@_______________].arp(up, 16).pan(-0.4).vol(0.7)

hook = [5.5.3.5.8___7.5. | 6.6.5.3.5_______ | 5.5.3.5.8.9.8.7. | 9_8_7_5_8_______]

match bar % 16 / 4 {
  0..1 => chip(hook).echo(0.3),
  1..2 => chip(hook).harmony(3).echo(0.3),
  2..3 => chip(hook + 2).ratchet(1, 1, 1, 2),
  _    => chip(hook).arp(bounce, 32),
}
`,
  },
  {
    name: 'Night bus',
    about: 'Trap, with hats made of maths.',
    code: `tempo  = 142
kit    = trap
key    = C# minor
chords = [C#m | A | F#m | G#]

kick[x.....x...x.....]
sub[1_____1_5,_1_____].drive(0.35).glide(0.07)
clap[........x.......].reverb(0.3)

// More splits as the bars go by.
hat[x.x.x.x.x.x.x.x.]
  .ratchet(1, 1, turn(2, 3), pick(1, 4, 6))
  .vol(0.7~1)
  .pan(-0.3~0.3)

marimba[5.3.1.3.5.3.8... | 5.3.1.3.2.......]
  .echo(0.4)
  .reverb(0.4)

choir[x_______________].vowel(turn(o, u, a, u)).reverb(0.6).vol(0.6)

if bar % 4 == 3 {
  tom[..........5.3.1.].reverb(0.3)
}
`,
  },
  {
    name: 'Hold my hand',
    about: 'French touch. One chord line and a lot of pump.',
    code: `tempo  = 124
key    = Eb major
chords = [Abmaj7 Gm7 | Cm9 Bb]

// Your own effect: a chain with nothing in front of it.
filterhouse = lowpass(300~5000 over 8).res(0.4).drive(0.25)

kick[x...x...x...x...]
clap[....x.......x...]
openhat[..x...x...x...x.].vol(0.6)
hat[xxxxxxxxxxxxxxxx].vol(0.35).swing(0.15)

saw[x..x..x.x..x..x.].length(0.7).duck(0.9).filterhouse
bass[1.1'.1.1'1.5.1.7,..].duck(0.8)

guitar[..5...8...5.3... | ..5...8..98.5...]
  .echo(0.3)
  .reverb(0.2)

if bar % 8 >= 4 {
  strings[5_______8_______ | 9_______7_______].reverb(0.5).duck(0.5)
}
`,
  },
  {
    name: 'Scissors',
    about: 'Jungle. One break, chopped and shuffled. Click the word shuffle.',
    code: `tempo  = 166
chords = [Em9 | % | Cmaj7 | Am9]

// Every number is another way to put the pieces back together.
break[x].chop(16).shuffle(11).every(4, ratchet(1, 1, 2, 4))
break[1.......5.......].lowpass(700).vol(0.7)
hat[..x...x...x...x.].vol(0.35).human(0.4)

sub[1_____1.5,_..7,... | 1_________3_5___].drive(0.35).glide(0.05).duck(0.4)

pad[x_______________].lowpass(500~2600 over 8).reverb(0.7).vol(0.7)

rhodes = keys[..x..x....x..... | ....x..x........].echo(0.45).reverb(0.4).vol(0.7)
rhodes

if bar % 8 >= 4 {
  bell[5...3...8..7..5.].shuffle(4).echo(0.6).reverb(0.6).vol(0.4)
}
if bar % 8 == 0 { crash[x].vol(0.4).echo(0.3) }
if bar % 8 == 7 { mix.highpass(40..900) }
`,
  },
  {
    name: 'Paper boats',
    about: 'A slow waltz, three beats to the bar.',
    code: `tempo  = 132
beats  = 3
chords = [Am9 | Dm9 | G13 | Cmaj9 | Fmaj7 | Bm7b5 | E7 | Am9]

fn oompah() {
  bass[1_____ | 1___5,_]
  guitar[..x.x.].strum(0.02).length(0.8).vol(0.6)
}

// Eight bars of tune, and a second voice the next time round.
tune = [5___3_ | 4_____ | 6___5_ | 3___1_ | 5___8_ | 7___5_ | 3_2_3_ | 1_____]

scene alone(8) {
  piano(tune).reverb(0.5).human(0.3)
  strings[x_____].vol(0.3).attack(0.6).reverb(0.6)
}

scene together(16) {
  oompah()
  shaker[x.o.o.].vol(0.35).human(0.4)
  piano(tune).reverb(0.4).human(0.3)
  if bar >= 8 {
    strings(tune).harmony(3).attack(0.15).vol(0.55).reverb(0.5)
    bell[1.3.5.].oct(1).chance(0.6).echo(0.3).vol(0.3)
  }
}

scene away(8) {
  marimba(tune).oct(-1).echo(0.4).reverb(0.4)
  choir[x_____].vowel(turn(o, a)).vol(0.4).reverb(0.8)
  bass[1_____]
}
`,
  },
  {
    name: 'Long corridor',
    about: 'Dub techno. One chord, a lot of echo, and your mouse on the filter.',
    code: `tempo = 119
key   = C minor

kick[x...x...x...x...].lowpass(3000)
hat[..x...x...x...x.].vol(0.35).echo(0.15)
rim[.......x..x.....].vol(0.4).echo(0.6).pan(-0.6~0.6 over 5)

// Move the pointer from side to side.
stab[...Cm9...... | ...Cm9..Bb6... ...]
  .grid(16)
  .lowpass(300 + mouse.x * 2600)
  .res(0.3)
  .echo(0.75)
  .echotime(3/16)
  .feedback(0.75)
  .reverb(0.6)

sub[1.....1...1..... | 1.....1...3.7,...].vol(0.9)
noise[x_______________].highpass(3000~7000 over 6).vol(0.05).pan(-1~1 over 3)

if bar % 16 >= 8 { ride[..x...x...x...x.].vol(0.3) }
if bar % 16 >= 12 { clap[....x.......x...].vol(0.4).echo(0.4).reverb(0.4) }
`,
  },
  {
    name: 'Hands on',
    about: 'A set to play yourself: switches, sliders and drawings.',
    code: `// Flip the switches and drag the sliders while it plays.
tempo  = 126
chords = [Fm9 | % | Dbmaj7 | Eb6]

energy = slider(0.4, 0, 1)

if toggle(true)  { kick[x...x...x...x...].drive(0.2) }
if toggle(true)  { hat[xxxxxxxxxxxxxxxx].vol(0.25 + energy * 0.4).swing(0.12) }
if toggle(false) { clap[....x.......x...].reverb(0.2) snare[..............x.].vol(energy) }

// The drawing under the bass is what you hear, low notes to high.
if toggle(true) {
  bass[1..1'..1.5,..1.7,..].lowpass(200 + energy * 4000).drive(energy * 0.6).duck(0.6).spectrum
}
if toggle(false) {
  saw[x..x..x...x..x..].lowpass(slider(1800, 200, 9000)).duck(0.8).reverb(0.3)
}

pluck[1.3.5.8.7.5.3.2.]
  .chance(0.3 + energy * 0.7)
  .echo(slider(0.4, 0, 0.9))
  .notes

if energy > 0.8 and bar % 4 == 3 { snare[x*4 x*4 x*8 x*8].vol(0.2..0.8) }
`,
  },
]
