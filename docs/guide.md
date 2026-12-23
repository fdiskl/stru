<!-- Written by `pnpm run docs`. Change src/guide.ts or src/lang/words.ts instead. -->
# The stru guide

The app has this too, under **Guide**. There, every example opens in the editor with one click, and `#guide/notes` at the end of the address goes straight to a chapter. Here is [every word there is](words.md).

- [Your first beat](#your-first-beat): Four lines, and it’s already music.
- [Steps](#steps): Everything that can go inside [ ].
- [Notes, keys and chords](#notes-keys-and-chords): Numbers that fit whatever chord is playing.
- [Shaping the sound](#shaping-the-sound): Effects, and making them move.
- [Playing with time](#playing-with-time): Swing, odd lengths, fills and reversals.
- [Leaving it to chance](#leaving-it-to-chance): Dice that keep a song moving.
- [Thinking in bars](#thinking-in-bars): if, turn, match and for.
- [Naming things](#naming-things): Patterns, effects and instruments of your own.
- [A whole song](#a-whole-song): Scenes, their order, and launching them by hand.
- [Recordings](#recordings): Your own sounds, chopped and shuffled.
- [Playing live](#playing-live): Sliders, jamming, effects to hold, and drawings.
- [Tidying up and writing out](#tidying-up-and-writing-out): Shorter code, or every step in full.
- [Recipes](#recipes): Small starts for a dozen styles.
- [Coming from Strudel](#coming-from-strudel): What’s different, and how to bring your songs.
- [Keeping and sharing](#keeping-and-sharing): Links, audio and MIDI.

## Your first beat

Open this one. It starts playing, and it keeps playing while you change it.

```
tempo = 122

kick[x...x...x...x...]
clap[....x.......x...]
hat[..x...x...x...x.]
bass[1..1..5..1..3.1.]
```

Each line is a sound with its steps in `[ ]`. A step is one character: `x` hits, `.` rests. Click a step to switch it on or off, or hold the mouse down and paint along the row.

On the bass line the numbers are notes. Drag one up or down to change it. Drag any other number, like the tempo, sideways.

The dots on the left mute a line. Hold Shift and click one to hear that line alone. If something goes wrong, undo brings it back, whatever it was.

```
tempo = 122

kick[x...x...x...x...]
hat[xxxxxxxxxxxxxxxx].vol(0.4~0.8)
bass[1..1..5..1..3.1.].lowpass(900)
keys[x.....x...x.....].reverb(0.4)
```

What comes after a dot changes the sound. Chain as many as you like. Type a dot after a line and the editor lists them all.

## Steps

The steps in `[ ]` share out one bar evenly, so 16 steps are sixteenths and 3 steps are a waltz against it. Spaces mean nothing: use them to see the beats.

```
kick[x... x... x... x...]
snare[.... X..o .o.. X...]
hat[x.xx x.xx x.xx x.xo].vol(0.5)
cowbell[x x x].vol(0.3)
```

`X` is loud and `o` is a ghost note. `_` holds the note before it, and `|` starts the next bar. `%` repeats the bar before, and `%3` repeats it three more times.

```
kick[x...x...x...x...]
bass[1___..5,.1...3... | % | 4___..1.4...6... | 5___..2.5...7...]
bell[5_______3_______ | %3].echo(0.4)
```

Square brackets inside squeeze several steps into one. `<135>` takes turns, a different one each bar, and `{135}` picks one at random.

```
kick[x...x...x...x...]
hat[x x [xx] x  x x [xxx] x].vol(0.6)
marimba[1 <3 5 8> [5 6] {2 4 9}].reverb(0.3)
```

`x*3` plays a step three times as fast, and `x/4` stretches it over four bars. `x?` plays half the time, `x?20%` more rarely. `3of8` spreads 3 hits evenly over 8 steps, which is most of the world’s dance rhythms.

```
tempo = 112

kick[3of8]
rim[5of16].vol(0.7)
hat[x x*2 x x*3 x? x x? x*4].vol(0.5)
conga[2of5+1].echo(0.2)
```

## Notes, keys and chords

Numbers count up the key: 1 is home, 8 is home again an octave higher. An apostrophe raises a note an octave and a comma lowers it. `3b` is flat, `4#` is sharp.

```
tempo = 100
key   = A minor

pluck[1 2 3 4 5 6 7 8].echo(0.3)
bass[1___5,___1___1'___]
```

Set `chords` and the numbers follow them. 1 becomes the root of the chord that’s playing, and 1, 3, 5 and 7 are always its notes. So a line you write once fits every chord.

```
tempo  = 100
chords = [Am7 | Fmaj7 | C | G]

kick[x...x...x...x...]
bass[1..1..5,.1..1.3..]
keys[x.....x...x.....].reverb(0.3)
pluck[1.3.5.3.8.5.3.5.].echo(0.4)
```

On `keys`, `pad` and the other sounds that play chords, `x` is the whole chord. You can also write chords as steps, stack notes with `+`, or give exact notes like `eb4`.

```
tempo = 88
key   = D dorian

keys[Dm9 . . Dm9 . . G7 .].strum(0.03)
piano[5+8 . 4+7 . 3+5 . . .].reverb(0.4)
sine[d5 f5 . a5 . . g5 .].echo(0.5).vol(0.5)
```

Keys: major, minor, dorian, phrygian, lydian, mixolydian, locrian, harmonic, melodic, spanish, pentatonic, blues and japanese. `.stay` makes a line count from the key and ignore the chords.

```
tempo  = 84
key    = A minor
chords = [Am | Dm | F | E].slow(2)

pad[x_______________].reverb(0.6)
// The same three notes the whole time, while the chords move under them.
bell[1.3.5...3.5.8...].stay.echo(0.5)
sub[1_______________]
```

## Shaping the sound

`.lowpass` darkens, `.highpass` thins, `.res` makes the filter whistle, `.drive` adds grit. `.reverb` is a room and `.echo` keeps time with the song.

```
tempo = 126
key   = F minor

kick[x...x...x...x...]
saw[1.1.8.1.3.1.7.1.]
  .lowpass(900)
  .res(0.5)
  .drive(0.3)
  .echo(0.3)
```

Any of those numbers can move. `300~3000 over 4` swings between the two and back every four bars. `0..1 over 8` climbs for eight bars, then starts again.

```
tempo = 126
key   = F minor

kick[x...x...x...x...]
saw[1.1.8.1.3.1.7.1.].lowpass(300~3000 over 4).res(0.5)
noise[x_______________].highpass(500..9000 over 8).vol(0..0.4 over 8)
hat[xxxxxxxxxxxxxxxx].pan(-0.7~0.7 over 2).vol(0.5)
```

Several values share out the bar. `.echo(0, 0, 0, 0.8)` only throws the last beat into the echo.

```
tempo = 96

kick[x..x..x.x..x..x.]
snare[....x.......x...].echo(0, 0, 0, 0.8)
keys[x.x.x.x.x.x.x.x.].lowpass(400, 900, 2000, 5000)
```

`.duck` makes a sound dip whenever the kick hits, the pumping of a lot of dance music.

```
tempo  = 124
chords = [Am9 | Fmaj7]

kick[x...x...x...x...]
saw[x_______________].duck(0.9).lowpass(3000)
sub[1_______________].duck(0.7)
```

## Playing with time

`swing` leans on the off-beats, for the whole song or for one line. `.human` loosens the timing.

```
tempo = 92
swing = 0.3
kit   = dust

kick[x.....x...x.....]
snare[....x.......x...].human(0.4)
hat[x.x.x.x.x.x.x.xx].vol(0.5)
```

`.fast(2)` and `.slow(2)` squeeze and stretch. `.shift(1/16)` slides a line later. `.ratchet` splits hits.

```
tempo = 134

kick[x...x...x...x...]
hat[x.x.x.x.x.x.x.x.].ratchet(1, 1, 1, 3).vol(0.6)
pluck[1 5 8 3].fast(2)
bell[5 3 1].slow(2).shift(1/16).echo(0.5)
```

With `.grid(16)` every step is a sixteenth, however many there are. Seven steps then take 7 sixteenths, so the line drifts round the bar and meets the beat again later.

```
tempo = 120
key   = C minor

kick[x...x...x...x...]
marimba[1.3.5.8].grid(16)
bell[5..3.].grid(16).oct(1).echo(0.4)
```

`.rhythm` takes the notes from one line and the rhythm from another.

```
tempo = 118
key   = E minor

kick[x...x...x...x...]
square[1 5 8 7 3].rhythm[x..x..x..x..x.x.].lowpass(1500).echo(0.3)
```

`.every(4, …)` does something on every fourth bar. Give it the name of any effect, or write your own with `|x|`.

```
tempo = 122
key   = G minor

kick[x...x...x...x...].every(4, fast(2))
lead[5.3.1.3.5...8...].every(2, reverse).every(4, |x| x.up(12).echo(0.6))
```

`beats = 3` makes the bar three beats long. It can be any whole number.

```
tempo  = 144
beats  = 3
chords = [Dm | Gm | A | Dm]

kick[x.....]
hat[..x.x.].vol(0.6)
piano[1.3.5.].echo(0.2)
strings[x_____].vol(0.5)
```

## Leaving it to chance

`.chance(0.6)` plays each hit six times out of ten. `.mutate(0.2)` keeps changing a few notes. `.sometimes(…)` does something on about half of the bars.

```
tempo = 116
key   = B minor

kick[x...x...x...x...]
rim[xxxxxxxxxxxxxxxx].chance(0.4).pan(-0.5~0.5)
pluck[1.3.5.8.7.5.3.2.].mutate(0.3).echo(0.4)
bass[1..1..1.1..1..5,.].sometimes(up(12))
```

`pick` chooses, `rand` gives a number and `drift` wanders smoothly. They roll once per bar. `chance(0.2)` on its own is a yes or no.

```
tempo = 108
key   = D minor

kick[x..x..x...x.x...]
sine[1.5.3.8.].oct(pick(0, 1, 2)).echo(0.5)
saw[1_______].lowpass(drift(200, 2000))
if chance(0.3) { crash[x].vol(0.4) }
```

`dice(7)` invents a whole pattern, and the 7 remembers which. Click the word `dice` for another. When you like one, put the cursor on it and press “Write out the steps”.

```
tempo  = 124
chords = [Fm9 | Dbmaj7 | Ab | Eb]

kick(dice(3))
hat(dice(12)).vol(0.5)
bass(dice(7)).duck(0.5)
marimba(dice(21)).echo(0.3)
```

It isn’t chaos: the same bar of the same song always rolls the same, so what you render is what you heard.

## Thinking in bars

The whole program runs again for every bar, and `bar` says which one it is, counting from 0. So a drum fill is an `if`.

```
tempo = 126

kick[x...x...x...x...]
hat[..x...x...x...x.]

if bar % 4 == 3 {
  snare[..........x.xxxX]
}
if bar % 8 == 0 { crash[x].vol(0.5) }
```

`%` is what’s left after dividing. `bar % 4` counts 0, 1, 2, 3 and starts over, so `bar % 4 == 3` is true on the last bar of every four.

`turn` gives a different value each bar. `turn(0, 5) over 8` shares eight bars out: four of 0, then four of 5.

```
tempo = 122

kick[x...x...x...x...]
saw[c3 . c3 eb3 . c3 g3 .].up(turn(0, 3, 5, 3) over 8).lowpass(1200)
hat[xxxxxxxx].ratchet(turn(1, 1, 2, 3)).vol(0.5)
```

`match` picks one of several, and `for` layers things up.

```
tempo  = 100
chords = [Em | C | G | D]

match bar % 8 {
  0..4 => kick[x...x...x...x...],
  4..7 => kick[x..x..x.x..x..x.],
  _    => kick[x x x x x x x*2 x*4],
}

for i in 0..4 {
  bell[1.5.8.5.].shift(i / 16).pan(i * 0.5 - 0.75).vol(0.6 - i * 0.12)
}
```

## Naming things

A pattern can have a name, and so can a chain of effects with nothing in front of it. Yours then work like the built-in ones.

```
tempo = 124
key   = C minor

riff = [1.1.5.1.3.1.7.5.]
dub  = echo(0.6).reverb(0.4).lowpass(1800)

kick[x...x...x...x...]
bass(riff)
pluck(riff + 2).oct(1).dub
rim[..x..x....x..x..].dub
```

`fn` makes an instrument or a whole part. Whatever plays inside it plays where you call it.

```
tempo = 172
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
if bar % 2 == 1 { wobble([8___], 1/8).vol(0.5) }
```

`|x|` is a small function without a name. `x` is whatever it’s given.

```
tempo = 128
key   = A minor

wide = |x| x.pan(-0.8) + x.shift(1/64).pan(0.8)

kick[x...x...x...x...]
saw[1...3...5...3.2.].wide.lowpass(2500)
```

## A whole song

A `scene` is a part of the song and how many bars it lasts. They play in the order you wrote them, or in the order you give `song`. Whatever is outside the scenes plays all the time.

```
tempo  = 124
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
}
```

While it plays, click a scene’s name to jump to it on the next bar. It then repeats until you click another. Inside a scene `bar` counts from its start, and `bars` is its length.

`mix` is everything at once, for the sweep before a drop.

```
tempo  = 126
chords = [Fm | Db | Ab | Eb]

kick[x...x...x...x...]
stab[..x..x..x..x..x.].echo(0.3)
bass[1.1.1.1.1.1.1.1.].duck(0.5)

if bar % 8 >= 6 { mix.highpass(40..1500 over 2) }
```

## Recordings

Drop an audio file anywhere on the page, or record one under Sounds. It gets a name and works like any other sound. A short one is a hit you can tune with numbers. A long one is cut into 8 slices, played with 1 to 8.

`break` is a drum break that’s already cut.

```
tempo = 165

break[1.2.3.4.5.6.7.8.]
sub[1_____1___5,_____]
```

```
tempo = 165

break[1.2.3.3.5.2*2 7.[88]. | 1.1.3.4*3 5.6.3.8.]
sub[1_____1___5,_____ | 3_______1_______]
```

`.chop(16)` cuts the whole recording into pieces, and what comes after works on the pieces: reverse them, drop some, or `.shuffle` them.

```
tempo = 160

// Click the word shuffle for another order. Without a number it changes every bar.
break[x].chop(16).shuffle(3)
break[x].chop(8).chance(0.4).echo(0.5).highpass(1500).vol(0.6)
sub[1___..1.5,_______]
```

`.shuffle` works on ordinary steps too. The rhythm stays, and the notes trade places.

```
tempo = 110
key   = E minor

kick[x...x...x...x...]
marimba[1.3.5.8..7.5.3..].shuffle.echo(0.3)
```

## Playing live

`slider` and `toggle` put real controls in the code. Moving one changes the text, so undo and sharing just work.

```
tempo = 130
key   = G minor

cutoff = slider(900, 150, 8000)

kick[x...x...x...x...]
acid[1.1'.1.3.1.7,.1.1'.].lowpass(cutoff).res(0.7).glide(0.05)
if toggle(true) { clap[....x.......x...] }
if toggle(false) { ride[..x...x...x...x.] }
```

`mouse.x` and `mouse.y` follow the pointer, from 0 to 1.

```
tempo = 90
key   = D minor

pad[x_______________].lowpass(200 + mouse.x * 5000).res(mouse.y * 0.8)
bell[1.5.8.5.3.7.5.3.].vol(mouse.y).echo(0.6)
```

Put the cursor on a line and press Jam. The letter keys play notes in time, and what you play is written down as steps. A MIDI keyboard works too.

Click outside the text and hold 1 to 8 for stutter, tape stop and the other effects, or hold the buttons at the bottom right. They bend the whole mix while you hold them and leave the code alone.

`.scope`, `.spectrum` and `.notes` draw a line’s waveform, frequencies or notes under it.

```
tempo = 120
key   = C minor

kick[x...x...x...x...].scope
reese[1_______5,_______].lowpass(150~2500 over 2).spectrum
pluck[1.3.5.8.7.5.3.2.].echo(0.3).notes
```

## Tidying up and writing out

Tidy up rewrites your song so that whatever repeats is said once. It keeps a change only if the song still plays the same notes. Open this and press it.

```
tempo = 124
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
}
```

“Write it out” does the opposite for one line. Put the cursor on the `saw` here and press it at the bottom left: every note of all four bars is then there to change.

```
tempo = 120

kick[x...x...x...x...]
saw[c3 eb3 g3 eb3].up(turn(0, 5, 7, 0)).lowpass(2500)
```

“Turn into numbers” swaps note names for numbers in the key. The line then moves when you change the key. In a song with chords it also adds `.stay`. Take that away and the line follows the chords.

```
tempo = 108

kick[x...x...x...x...]
lead[e4 g4 a4 . b4 a4 g4 e4 | d4 e4 g4 . e4 . . .].echo(0.3)
bass[e2 . . e2 . . b1 .]
```

If the code has a mistake, the last version that worked keeps playing. The message under the line says what’s wrong, and often has a button that fixes it.

## Recipes

House, with a stab that pumps.

```
// House
tempo  = 124
chords = [Dm9 | % | Bbmaj7 | C]

kick[x...x...x...x...]
clap[....x.......x...].reverb(0.2)
openhat[..x...x...x...x.].vol(0.5)
shaker[xoxoxoxoxoxoxoxo].vol(0.4)
stab[x..x..x...x..x..].duck(0.7).echo(0.25)
bass[1..1..1'...1.5,.7,.].duck(0.5)
```

Dub techno: one chord and a lot of echo.

```
// Dub techno
tempo = 118
key   = C minor

kick[x...x...x...x...].lowpass(2500)
hat[..x...x...x...x.].vol(0.4).echo(0.2)
stab[...Cm7...... ... .Cm7..]
  .lowpass(300~1800 over 7)
  .echo(0.8).feedback(0.75)
  .reverb(0.6)
sub[1.....1...1.....]
vinyl[x].vol(0.4)
```

Boom bap, late and dusty.

```
// Boom bap
tempo  = 88
kit    = dust
swing  = 0.3
chords = [Am9 | Dm9]

kick[x......x..x.....]
snare[....X.......X..o].human(0.3)
hat[x.x.x.x.x.x.x.x.].vol(0.5).human(0.5)
keys[x_____..x___....].chorus(0.5).lowpass(1500)
bass[1.....1.5,.1...3.].lowpass(600)
vinyl[x].vol(0.6)
```

Jungle: chop, shuffle, repeat.

```
// Jungle
tempo = 168
key   = E minor

break[x].chop(16).shuffle(pick(3, 11, 42)).every(4, reverse)
break[1...3...5...7...].lowpass(900).vol(0.6)
sub[1_____..5,___..3_ | 1_____..7,_______].drive(0.3)
pad[x_______________].reverb(0.7).vol(0.5)
if bar % 8 == 0 { crash[x].echo(0.4) }
```

Acid.

```
// Acid
tempo = 136
key   = A phrygian

kick[x...x...x...x...].drive(0.3)
openhat[..x...x...x...x.].vol(0.6)
acid[1.1'1.3!1.1.1'2b..7,1]
  .lowpass(slider(700, 120, 4000) * (0.6~1.8 over 8))
  .res(0.75).drive(0.5).glide(0.06)
```

Afrobeat, built from evenly spread hits.

```
// Afrobeat
tempo = 112
key   = G mixolydian
swing = 0.1

kick[x..x..x...x.x...]
rim[x..x..x...x.x...].vol(0.8)
conga[5.5 3 . 5 3 . 5.5 3 . 1 1 .].vol(0.8)
shaker[xoxxxoxxxoxxxoxx].vol(0.5)
guitar[8.5.6.5.8.9.8.5.].length(0.4).echo(0.15)
bass[1..1..5,.7,.1.....]
```

A waltz.

```
// Waltz
tempo  = 156
beats  = 3
chords = [Em | Am | D | G | C | Am | B7 | Em]

bass[1_____]
piano[..x.x.].length(0.6).reverb(0.3)
strings[5_____ | 8___7_ | 5_____ | 3_____].oct(1).vol(0.6).reverb(0.5)
bell[1.3.5.].chance(0.5).vol(0.4)
```

Ambient: loops of different lengths that never line up.

```
// Ambient
tempo = 66
key   = D lydian

pad[1+3+5_______________].slow(2).reverb(0.8).chorus(0.5)
bell[1...5..3.....].grid(8).echo(0.6).reverb(0.7).vol(0.5)
sine[8.....5......3....].grid(8).oct(1).echo(0.7).reverb(0.8).vol(0.3)
sub[1_______________].slow(2).vol(0.6)
```

Chiptune: chords as very fast runs.

```
// Chiptune
tempo  = 150
kit    = chip
chords = [Am | F | C | G]

kick[x...x...x...x...]
snare[....x.......x.x.]
hat[xxxxxxxxxxxxxxxx].vol(0.4)
chip[@_______________].arp(up, 32).vol(0.5).pan(-0.4)
square[1.1.1'.1.1.1.1'.1.].oct(-1)
chip[5.5.8.5.3.2.1.2.].pan(0.4).echo(0.3)
```

Trap hats: `.ratchet` does the rolls.

```
// Trap
tempo  = 142
kit    = trap
chords = [F#m | % | D | C#]

kick[x.....x...x.....]
clap[........x.......].reverb(0.3)
hat[x.x.x.x.x.x.x.x.].ratchet(1, turn(1, 2), 1, pick(2, 3, 4)).vol(0.6~1)
sub[1_____1___5,_....].drive(0.3).glide(0.06)
bell[5.3.1.3.8...7...].echo(0.4).vol(0.6)
```

Phasing: two copies of a line, one slightly longer.

```
// Phasing
tempo = 132
key   = B dorian

line = [1 5 8 9 3' 5 1 9 8 3' 5]

marimba(line).grid(16).pan(-0.6)
marimba[1 5 8 9 3' 5 1 9 8 3' 5 .].grid(16).pan(0.6)
sub[1_______________].slow(4).vol(0.5)
```

A build-up: everything climbs for eight bars, then drops.

```
// Build-up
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
}
```

## Coming from Strudel

Paste a Strudel program under Import, or straight into the editor. The importer works out every note it plays and checks its translation against that. If the song links to samples, the ones it uses are downloaded.

`$: s("bd*4, [~ cp]*2, hh*8")` is three lines here, one for each sound.

```
kick[x...x...x...x...]
clap[....x.......x...]
hat[xxxxxxxx]
```

`note("<c2 eb2>*4").s("sawtooth").lpf(sine.range(200, 2000).slow(4))` becomes this.

```
saw[c2 eb2 c2 eb2].lowpass(200~2000 over 4)
```

`n("0 2 4 7").scale("A:minor").every(4, x => x.rev())`: numbers start at 1, and the key is a setting.

```
key = A minor
sine[1 3 5 8].every(4, reverse, 0)
```

`<a b>*8` is where the two feel most different. In Strudel a cycle is a loop you speed up. Here you write the bar, and `|` gives you the next one.

```
bass[c2 c2 eb2 g2 | f2 f2 ab2 c3 | %].glide(0.05)
```

Random rolls and exact chord voicings come out different. The importer lists whatever it couldn’t carry over.

## Keeping and sharing

Your code is saved in the browser as you type. When you open another song, yours goes to the top of Songs. “Keep a copy” there saves this version while you carry on. A short comment on the first line is the song’s name.

```
// Tuesday night
tempo = 118
key   = A minor

kick[x...x...x...x...]
bass[1..1..5,.1..1.3..]
```

Share gives you a link with the whole song inside it, so nothing is uploaded. Your own recordings don’t travel with the link.

Save WAV renders the finished sound, usually much faster than playing it. Save MIDI writes just the notes, to carry on in another program.
