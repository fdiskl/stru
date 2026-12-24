<p align="center"><img src="assets/icon.svg" width="88" height="88" alt=""></p>

<h1 align="center">stru</h1>

<p align="center">Write a few lines of code, and hear them as music.</p>

<p align="center"><a href="https://stru.mr-ddos.workers.dev"><b>Play it in your browser</b></a></p>

A small programming language for making music, with an editor that runs in your browser. Press play, then change the code: the music keeps going and picks up your changes. Every line is an instrument, and you can see each note coming.

![A house track playing in stru: the code on the left, its notes coming in from the right](docs/images/playing.png)

This is most of that song. An `x` is a hit, a dot is a rest, and numbers are notes that follow the chords:

```
tempo  = 122
chords = [Am7 | Fmaj7 | C | G6]

kick[x...x...x...x...]
hat[..x...x...x...x.].vol(0.6)

bass[1..1..1'.5,..1.7,..].duck(0.6)
keys[x..x..x.....x...].lowpass(300~3k over 4)

if bar % 4 == 3 {
  snare[..........x.xxxX]
}
```

## Run it

You need [Node](https://nodejs.org) 22.18 or newer, and [pnpm](https://pnpm.io/installation).

```
git clone https://github.com/fdiskl/stru
cd stru
pnpm install
pnpm dev
```

Open the address it prints and press play. There are 12 songs to take apart under **Songs**.

`pnpm build` puts the whole app in one file, `dist/index.html`, which also works offline. (`preview.png` next to it is only the picture that shows when somebody posts a link.)

`pnpm run deploy` builds it and puts it on Cloudflare Workers as plain files, with the settings in `wrangler.jsonc`.

## Learn it

- [The guide](docs/guide.md): 15 short chapters, from a first beat to a whole song
- [Every word](docs/words.md) in the language, with an example of each
- [Coming from Strudel](#coming-from-strudel)

The app has all of this too, under **Guide**, where every example opens in the editor with one click.

## How the language works

**The whole program runs again every bar.** Every sound it reaches gets played. There is nothing to schedule and no hidden state, so a drum fill is an `if` and a song is a few `scene`s.

**In `[ ]`, one character is one step.** Everywhere else is ordinary code: calls, blocks, `fn`, `match`, `for`, closures. No semicolons, no types, no quotes.

| Write | Hear |
| --- | --- |
| `x X o .` | hit, loud hit, ghost note, rest |
| `1 3 5` | notes; 1 3 5 always belong to the current chord |
| `1' 5,` `3b 4#` | octave up, octave down; flat, sharp |
| `5___` | hold it |
| `a \| b \| %` | next bar, and the same bar again |
| `[13]` `<135>` `{135}` | squeeze in, take turns, pick one at random |
| `x*3` `3of8` `x?20%` | faster, spread evenly, maybe |
| `c4 eb3` `Am7` `@` | exact notes, chords, whatever chord is playing |

**Settings are assignments:** `tempo = 122`, `key = A minor`, `chords = [Am | F]`, `swing = 0.2`, `kit = dust`.

**Effects chain, and anything can move:** `300~3k over 4` is a wave that takes four bars, `0..1 over 8` is a ramp.

**A chain on its own is a value,** and your own functions chain like built-in ones:

```
dub = echo(0.6).reverb(0.3)

fn wobble(notes, speed) {
  reese(notes).lowpass(140~1900 over speed).drive(0.5)
}

wobble([1..1..5.], 2).dub
lead[5.3.1...].every(4, |x| x.reverse.up(12))
```

**Scenes** give a song its shape. Click a scene's name to launch it on the next bar.

```
song(intro, drop, drop)
scene intro(8) { pad[x___].lowpass(300..3k over 8) }
scene drop(16) { kick[x...x...x...x...] }
```

## The page

- Steps are buttons, numbers drag, notes drag up and down, and `slider(v, lo, hi)` and `toggle(true)` draw real controls in the code. All of it edits the text, so undo always works.
- **Tidy up** says what your song repeats only once, with loops, named patterns, shared effects and functions. A change is kept only if the song still plays the same notes, and your comments stay.
- **Write it out**, at the bottom left, does the opposite for the line you're on: every step in full, ready to change. **Turn into numbers** swaps note names for numbers in the key.
- `.shuffle` puts hits, notes or `.chop(8)` pieces in a new order every bar. `.shuffle(3)` picks one order and keeps it. Click the word for another.
- The colour is the harmony: one hue per step round the circle of fifths. **Colours** changes which hues, how much they differ, how strong they are and how fast they change, or gives one chord a colour of your own. A song can also say its own, as in `colours = ocean.A(300)`, so a share link carries them. Notes come in from the right and land on the line that plays them.
- `.scope`, `.spectrum` and `.notes` draw under a line.
- **Jam** records what you play as steps, on the letter keys or a MIDI keyboard.
- Hold `1` to `8` (outside the text) for stutter, tape stop and other effects.
- **Sounds** takes your own audio files or a microphone recording. **Share** gives a link with the song inside it, a WAV, or a MIDI file.

## Coming from Strudel

[Strudel](https://strudel.cc) is a well-known tool for live-coding music in JavaScript. stru has the same idea, but its patterns are part of the language instead of text inside strings.

Paste a program or a strudel.cc share link into **Import**, or straight into the editor. The importer works out every note the Strudel code plays, checks its own translation against that, and writes the notes out where there's no tidier way. Whatever can't be carried over (random rolls, exact chord voicings) is listed, not silently dropped.

If the song links to its own samples, they're downloaded and kept in your browser under **Sounds**. Some sites don't let other pages download from them. Then the nearest built-in sound plays instead, and the importer says so. A Share link remembers where the samples are, so whoever opens it hears them too. Recordings of your own stay on your computer.

What repeats is said once: a riff that moves becomes `.up(turn(0, 5, 7, 0) over 16)`, settings several lines share become an effect with a name, and a pattern used twice gets a name as well.

| Strudel | stru |
| --- | --- |
| `$: s("bd*4, [~ cp]*2")` | `kick[x...x...x...x...]` and `clap[....x.......x...]` |
| `note("<c2 eb2>*4").s("sawtooth")` | `saw[c2 eb2 c2 eb2]` |
| `n("0 2 4").scale("A:minor")` | `key = A minor`, then `lead[1 3 5]` |
| `.lpf(sine.range(200, 2000).slow(4))` | `.lowpass(200~2k over 4)` |
| `.every(4, x => x.rev())` | `.every(4, reverse, 0)` |

## Working on the code

```
pnpm test
pnpm check      # types
pnpm build
pnpm run docs   # writes docs/ from src/guide.ts
```

GitHub runs the tests and the build on every pull request.

`src/lang` parses and runs programs and knows nothing about sound: `new Program(source).bar(n)` gives the notes of bar `n`. `src/audio` turns notes into sound with Web Audio: the built-in sounds are all synthesised. `src/ui` is the editor and the stage, `src/strudel.ts` is the importer, `src/hear.ts` is the part of it that knows what Strudel code plays, and `src/samples.ts` finds the samples a song links to. `src/tidy.ts` shortens a song and `src/unfold.ts` writes a line out; both check that the notes stay the same. `src/guide.ts` is the guide and all its examples.

[MIT licence](LICENSE). Not part of the Strudel project, and contains none of its code.

Created in [T3 Code](https://t3.codes).
