<!-- Written by `pnpm run docs`. Change src/guide.ts or src/lang/words.ts instead. -->
# Every word in stru

In the app, under **Guide** and then **Every word**, a click opens an example of each. The [guide](guide.md) explains how they fit together.

## Inside [ ]

| Write | What it does | For example |
| --- | --- | --- |
| `x X o` | A hit, an accent, a ghost note. On keys and pads, x is the whole chord. | `snare[x.o.X.o.x.o.X.oo]` |
| `.` | A rest. | `kick[x..x..x.]` |
| `1 to 9` | Notes. 1 is the root, and 1 3 5 always belong to the chord. | `lead[1 3 5 8 9 7 5 3]` |
| `5' 5,` | The same note an octave up or down. | `bass[5 5' 5 5,]` |
| `3b 4#` | Flat and sharp. | `keys[1 3b 4# 5]` |
| `_` | Hold the note before. | `lead[1___5_3_]` |
| `\|` | The next bar. | `bass[1.1. \| 4.4. \| 5.5. \| 1...]` |
| `% %3` | The same bar again, or 3 more times. | `bass[1.1.1.1. \| %2 \| 5.5.4.2.]` |
| `[13]` | Two steps in the space of one. | `marimba[1 [35] 8 [5 3 1]]` |
| `<135>` | Take turns, one each bar. | `keys[1 5 <3 5 8> 5]` |
| `{135}` | Pick one at random. | `pluck[1 {3 5 8} 5 {2 4 6}]` |
| `1+3+5` | Together. | `piano[1+3+5 . 2+4+6 .]` |
| `x*3 x/4` | Three times as fast. Once every four bars. | `crash[x/4]` |
| `x? x?20%` | Maybe. | `rim[x? x? x?20% x?]` |
| `5!` | Accent. | `acid[1 1 5! 1 1 3! 1 1]` |
| `3of8` | Spread 3 hits evenly over 8 steps. | `conga[3of8]` |
| `1-8` | A run. | `bell[1-8]` |
| `c4 eb3` | Exact notes, if you prefer. Without the number, c d e f g a b sit in the sound’s own octave. | `saw[c4 eb3 g f#4]` |
| `Am7 F` | Chords. @ is whichever chord is playing. | `keys[@ . Am7 . @ . F .]` |

## Sounds

| Name | What it is |
| --- | --- |
| `kick` | The thump. Also what .duck listens to. |
| `snare` | Crack on 2 and 4. |
| `clap` | Several hands, one moment. |
| `rim` | Dry little click. |
| `hat` | Closed hi-hat. |
| `openhat` | Open hi-hat. A hat cuts it off. |
| `shaker` | Soft sixteenth-note glue. |
| `ride` | Long shimmering cymbal. |
| `crash` | Big cymbal for the first beat of something. |
| `tom` | Tuned drum. Give it numbers for fills. |
| `conga` | Hand drum, also happy with numbers. |
| `cowbell` | More of it. |
| `block` | Wood block. |
| `break` | A drum break cut in 8. Play the slices: [12345678]. |
| `bass` | Round, plucky bass. |
| `sub` | Clean low sine you feel more than hear. |
| `acid` | Squelchy 303. Accents (!) bite, .glide slides. |
| `reese` | Wide growling detuned bass. |
| `lead` | Singing solo synth. |
| `saw` | Seven detuned saws. Big. |
| `square` | Hollow and simple. |
| `sine` | Pure tone. |
| `chip` | Handheld console pulse wave. |
| `pluck` | Short and bright. |
| `stab` | One punchy chord hit. |
| `keys` | Warm electric piano. |
| `piano` | Upright piano. |
| `organ` | Drawbars out. |
| `pad` | Slow, soft and wide. |
| `strings` | String section. |
| `choir` | Voices. Change what they sing with .vowel. |
| `bell` | Glassy metal bell. |
| `marimba` | Wooden bars. |
| `guitar` | Plucked steel string. |
| `noise` | White noise as long as the step. Filter it. |
| `riser` | Sweeps up over its step: [x/4] takes four bars. |
| `boom` | Low impact for landing a drop. |
| `vinyl` | Record crackle, one bar at a time. |

## Change the tone

| Write | What it does | For example |
| --- | --- | --- |
| `lowpass` | Darken: cut everything above this many Hz. | `.lowpass(300~3000 over 4)` |
| `highpass` | Thin out: cut everything below this many Hz. | `.highpass(400)` |
| `res` | Make the filter whistle, 0 to 1. | `.res(0.6)` |
| `vowel` | Make any sound talk: a e i o u. | `.vowel(a, e, o)` |
| `drive` | Warmth, then grit, then damage. 0 to 1. | `.drive(0.4)` |
| `crush` | Reduce to this many bits. 4 is crunchy. | `.crush(4)` |
| `chorus` | Widen and shimmer, 0 to 1. | `.chorus(0.5)` |
| `attack` | Fade-in time in seconds. | `.attack(0.2)` |
| `decay` | Die away over this many seconds from the start, however long the note is. Short is plucky. | `.decay(0.15)` |
| `release` | Fade-out time in seconds. | `.release(1)` |
| `length` | How much of its step a note fills. 0.5 is short, 2 overlaps. | `.length(0.5)` |

## Loudness and space

| Write | What it does | For example |
| --- | --- | --- |
| `vol` | Loudness. 1 is normal. | `.vol(0.7)` |
| `pan` | Left is -1, right is 1. | `.pan(-0.6~0.6)` |
| `echo` | Tempo-synced echoes, 0 to 1. (0, 0, 0, 0.8) throws only the last beat. | `.echo(0.4)` |
| `echotime` | Echo spacing, as a fraction of the bar. | `.echotime(1/8)` |
| `feedback` | How long echoes keep going, 0 to 0.95. | `.feedback(0.7)` |
| `reverb` | Put it in a hall, 0 to 1. | `.reverb(0.5)` |
| `duck` | Dip out of the way of every kick. Instant pump. | `.duck(0.7)` |

## Change the timing

| Write | What it does | For example |
| --- | --- | --- |
| `fast` | Squeeze: play it this many times per bar. | `.fast(2)` |
| `slow` | Stretch it over this many bars. | `.slow(2)` |
| `shift` | Slide later by a fraction of a bar. Negative is earlier. | `.shift(1/16)` |
| `grid` | Every step is one 16th (or 8th…), so odd lengths drift around the bar. | `.grid(16)` |
| `swing` | Lean on the off-beats. 0.33 is a triplet feel. A second number says which notes: 8 for 8ths, 16 for 16ths. | `.swing(0.2)` |
| `rhythm` | Keep the notes, borrow another rhythm. Notes cycle through the hits. | `.rhythm[x..x..x.]` |
| `reverse` | Backwards. | `.reverse` |
| `every` | On every 4th bar (or any number), do something to it. A third number says which bar, from 0. | `.every(4, reverse)` |
| `ratchet` | Split each hit into this many. (1, 1, 1, 3) splits only the last beat. | `.ratchet(1, 1, 1, 3)` |
| `chop` | Cut a recording into this many pieces, played in order. What comes after works on the pieces: .chop(8).reverse, .chop(16).chance(0.7) | `.chop(8)` |
| `shuffle` | Swap the hits, notes or chopped pieces around: a new order every bar. With a number the order stays the same; try others until one grooves. | `.chop(8).shuffle(3)` |
| `human` | Loosen timing and loudness, 0 to 1. | `.human(0.3)` |

## Change the notes

| Write | What it does | For example |
| --- | --- | --- |
| `oct` | Move by octaves. | `.oct(-1)` |
| `up` | Move by semitones. | `.up(7)` |
| `harmony` | Add a second voice, a third or a fifth away. | `.harmony(3)` |
| `arp` | Break chords into runs: up, down, bounce or random. Add a number for notes per bar. | `.arp(up, 16)` |
| `strum` | Spread chord notes by this many seconds. | `.strum(0.03)` |
| `open` | Spread chord voicings wide. | `.open` |
| `glide` | Slide from the previous note, in seconds. | `.glide(0.08)` |
| `stay` | Count numbers from the key instead of following the chords. | `.stay` |

## Leave it to chance

| Write | What it does | For example |
| --- | --- | --- |
| `chance` | Each hit plays with this probability. | `.chance(0.7)` |
| `sometimes` | On about half of the bars, do something to it. | `.sometimes(fast(2))` |
| `mutate` | Keep changing a little, 0 to 1. | `.mutate(0.2)` |

## See it

| Write | What it does | For example |
| --- | --- | --- |
| `scope` | Draw its waveform under the line. | `.scope` |
| `spectrum` | Draw its frequencies under the line, low to high. | `.spectrum` |
| `notes` | Draw its notes under the line, large. | `.notes` |

## Tracks

| Write | What it does | For example |
| --- | --- | --- |
| `kit` | Which drum machine: club, trap, dust or chip. | `.kit(dust)` |
| `mute` | Silence it. | `.mute` |
| `solo` | Hear only this. | `.solo` |

## Settings

| Write | What it does | For example |
| --- | --- | --- |
| `tempo` | Beats per minute. It can change as the song goes, with if, turn or 100..140 over 8. | `tempo = 124` |
| `key` | The notes that numbers pick from. | `key = A minor` |
| `chords` | The harmony. Every numbered part follows it. | `chords = [Am \| F \| C \| G]` |
| `swing` | Swing for everything. | `swing = 0.2` |
| `kit` | Drum machine for everything: club, trap, dust or chip. | `kit = dust` |
| `beats` | Beats per bar. 4 unless you say so. | `beats = 3` |
| `colours` | The background: classic, sunset, ocean, candy, gentle, still or grey. Then .start(220), .spread(0.3), .strength(1), .minor(1), .fade(2), or .A(300) for the colour of one chord. | `colours = ocean.A(300)` |

## Things to ask

| Write | What it does | For example |
| --- | --- | --- |
| `bar` | Which bar this is, counting from 0. Your code runs once per bar, so just ask. | `if bar % 4 == 3 { snare[xxxx] }` |
| `bars` | How many bars this scene lasts. | `scene drop(8) { if bar == bars - 1 { crash[x] } }` |
| `mix` | Everything at once. Takes lowpass, highpass, vol, scope and spectrum. | `mix.lowpass(300..18000 over 8)` |
| `mouse` | mouse.x and mouse.y, 0 to 1 across the window. | `.lowpass(200 + mouse.x * 4000)` |

## Functions

| Write | What it does | For example |
| --- | --- | --- |
| `dice` | Invent a pattern. Click the word for another; the number remembers it. | `bass(dice(7))` |
| `turn` | Take turns: a different one each bar. Add “over 16” to share 16 bars out between them. | `.up(turn(0, 5) over 8)` |
| `pick` | Choose one at random each bar. | `pick(3, 5, 8)` |
| `chance` | True this often, 0 to 1. | `if chance(0.3) { crash[x] }` |
| `rand` | A random number each bar, 0 to 1 or between two numbers. | `rand(200, 800)` |
| `drift` | Wander smoothly between two numbers. | `.lowpass(drift(300, 2000))` |
| `slider` | A slider, right there in the code. Give it a value, a low end and a high end. | `.lowpass(slider(800, 100, 8000))` |
| `toggle` | A switch, right there in the code. | `if toggle(true) { clap[.x.x] }` |
| `song` | The order to play scenes in. | `song(intro, drop, intro, drop)` |
| `floor` | Round down. | `floor(bar / 4)` |
| `min` | The smallest. | `min(bar, 8)` |
| `max` | The largest. | `max(1, bar)` |

## Structure

| Write | What it does | For example |
| --- | --- | --- |
| `fn` | Make your own instrument, effect or part. | `fn wub(notes) { saw(notes).lowpass(200~2k over 1/4) }` |
| `scene` | A part of the song, with how many bars it lasts. Click its name to launch it. | `scene drop(8) { kick[x...] }` |
| `if` | Only on some bars. | `if bar % 2 == 0 { hat[xxxx] } else { hat[xx] }` |
| `else` | Otherwise. | `if bar < 4 { … } else { … }` |
| `for` | Layer things up. | `for i in 0..3 { bell[1.5.].shift(i/16) }` |
| `match` | Choose by value. | `match bar % 4 { 3 => snare[xxxx], _ => snare[.x.x] }` |
