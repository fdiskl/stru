import test from 'node:test'
import assert from 'node:assert/strict'
import { fromStrudel, strudelSource } from '../src/strudel.ts'
import { Program } from '../src/lang/run.ts'

const port = (src: string) => {
  const r = fromStrudel(src), p = new Program(r.code)
  assert.deepEqual(p.problems.map(x => `${x.msg} @ ${r.code.slice(...x.src)}`), [], r.code)
  return { ...r, p, body: r.code.split('\n').slice(1).filter(Boolean).join('\n') }
}
const times = (p: Program, sound: string, bar = 0) => p.bar(bar).notes.filter(n => n.sound === sound).map(n => +((n.t - bar) * 16).toFixed(2))

test('a kit in one string becomes one line per drum', () => {
  const { p, notes } = port('setcpm(130/4)\n$: s("bd*4, [~ sd]*2, hh*8").bank("RolandTR909")')
  assert.equal(p.bar(0).tempo, 130)
  assert.deepEqual(times(p, 'kick'), [0, 4, 8, 12])
  assert.deepEqual(times(p, 'snare'), [4, 12])
  assert.equal(times(p, 'hat').length, 8)
  assert.deepEqual(notes, [])
})
test('mixed sequences split', () => {
  const { p } = port('s("bd hh sd hh")')
  assert.deepEqual(times(p, 'hat'), [4, 12])
  assert.deepEqual(times(p, 'snare'), [8])
})
test('notes keep their pitches', () => {
  const { p } = port('note("c2 [eb2 g2] <bb2 c3>").s("sawtooth").lpf(800)')
  assert.deepEqual(p.bar(0).notes.map(n => n.midi), [36, 39, 43, 46])
  assert.deepEqual(p.bar(1).notes.map(n => n.midi), [36, 39, 43, 48])
  assert.equal(p.bar(0).notes[0].p.lowpass, 800)
})
test('scales become numbers, at the same pitch', () => {
  const { p, code } = port('n("0 2 4 7 -1").scale("C4:minor").sound("piano").room(.5)')
  assert.match(code, /key {4}= C minor/)
  assert.deepEqual(p.bar(0).notes.map(n => n.midi), [60, 63, 67, 72, 58])
  assert.deepEqual(port('n("0 1 2").scale("A:minor:pentatonic")').p.bar(0).notes.map(n => n.midi), [57, 60, 62])
})
test('elongation, repeats, euclid, maybe, turns as bars', () => {
  assert.deepEqual(port('note("c@3 e")').p.bar(0).notes.map(n => n.d), [0.75, 0.25])
  assert.deepEqual(times(port('s("bd(3,8)")').p, 'kick'), [0, 6, 12])
  assert.deepEqual(times(port('s("bd(3,8,2)")').p, 'kick'), [0, 4, 10])
  assert.match(port('note("<c3 e3 g3 b3>")').code, /\[c3 \| e3 \| g3 \| b3\]/)
  assert.equal(port('s("hh!3 oh")').p.bar(0).notes.length, 4)
})
test('settings: signals, turns, sequences', () => {
  const { code } = port('note("c3*8").s("square").lpf(sine.range(200, 2000).slow(4)).gain("1 .5").pan("<0 1>").delay(.4)')
  for (const s of ['.lowpass(200~2000 over 4)', '.vol(1, 0.5)', '.pan(turn(-1, 1))', '.echo(0.4)']) assert.ok(code.includes(s), `${s} in ${code}`)
})
test('functions, stacks, variables, chords, arrange', () => {
  const { code, p } = port(`
    const bass = note("<[c2 c3]*4 [bb1 bb2]*4>").sound("gm_synth_bass_1")
    stack(
      bass.every(4, x => x.rev()).off(1/8, x => x.add(12).gain(.5)),
      s("bd*4").sometimes(fast(2)),
      chord("<Bbm9 Fm9 C^7 F7#9>").voicing().s("gm_epiano1").room(1),
    )`)
  assert.match(code, /bass\[/); assert.match(code, /every\(4, reverse, 0\)/); assert.match(code, /\.shift\(0\.125\)/); assert.match(code, /Cmaj7/)
  assert.ok(p.bar(0).notes.length > 10)
  assert.equal(port('arrange([4, s("bd*4")], [8, s("hh*8")], [4, s("bd*4")])').p.songBars, 16)
})
test('what can’t be carried over is listed', () => {
  assert.ok(fromStrudel('s("bd*4").chop(8).mask("1 0")').notes.some(n => n.includes('chop')))
  assert.equal(fromStrudel('hello world').code, '')
  assert.match(port('_$: s("bd*4")').code, /mute/)
})

test('silent weights, polymeters and uneven lengths keep their timing', () => {
  assert.deepEqual(times(port('s("~@3 bd")').p, 'kick'), [12])
  assert.deepEqual(times(port('s("[bd@3 bd] sd")').p, 'kick'), [0, 6])
  assert.deepEqual(times(port('note("c3@1.5 e3@1.5 g3").s("piano")').p, 'piano'), [0, 6, 12])
  const poly = port('s("{bd cp hh}%4")').p
  assert.deepEqual([0, 1, 2].map(b => times(poly, 'kick', b)), [[0, 12], [8], [4]])
})
test('struct plays whatever the notes are doing at that moment', () => {
  const at = (src: string) => port(src).p.bar(0).notes.map(n => n.midi)
  assert.deepEqual(at('note("c3 e3").struct("x*4")'), [48, 48, 52, 52])
  assert.deepEqual(at('note("c3 e3 g3 b3").euclid(3,8)'), [48, 52, 59])
  assert.deepEqual(at('note("<c3 e3>").struct("x ~ x x")'), [48, 48, 48])
})
test('adding before .scale() counts scale steps', () => {
  const at = (src: string, b = 0) => port(src).p.bar(b).notes.map(n => n.midi)
  assert.deepEqual(at('n("0 2".add(2)).scale("C4:minor")'), [63, 67])
  assert.deepEqual(at('n("0 2".add("<0 1>")).scale("C4:minor")', 1), [62, 65])
  assert.deepEqual(at('n("0".off(1/8, x => x.add(4))).scale("C4:minor")'), [60, 67])
  assert.deepEqual(at('n("0 1 2 3").scale("C4:pentatonic")'), [60, 62, 64, 67])
})
test('every starts on the first bar, chance is per hit', () => {
  const { p } = port('s("bd*4").every(4, x => x.fast(2))')
  assert.deepEqual([0, 1, 3, 4].map(b => times(p, 'kick', b).length), [8, 4, 4, 8])
  const maybe = port('s("hh*8?0.25")')
  assert.match(maybe.code, /x\?75%/)
  let n = 0
  for (let b = 0; b < 100; b++) n += times(maybe.p, 'hat', b).length
  assert.ok(n > 520 && n < 680, String(n))
})
test('muting nested patterns, drum machine names, lost settings', () => {
  assert.match(port('_$: s("[bd [bd bd]] cp")').code, /\]\.mute/)
  assert.match(port('s("808bd 808sd")').code, /kick\[[\s\S]*snare\[/)
  assert.ok(fromStrudel('note("c").decay(.1).unison(5)').notes.length === 1)
})
test('half-typed Strudel never throws', () => {
  const src = 'setcpm(120/4)\nconst a = "<0 2>"\n$: n("0 [2 4]*2 <1 3>").add(a).scale("C:minor").every(4, x=>x.rev()).struct("x(3,8)")\n_$: s("bd*4, hh(5,8)?").bank("tr808").off(1/8, add(2))'
  for (let i = 0; i <= src.length; i++) { const r = fromStrudel(src.slice(0, i)); assert.deepEqual(new Program(r.code).problems, [], r.code) }
  for (const s of ['s()', 'note().struct()', 'n("0").scale()', 'setcpm()', 'stack()', '$: s("bd").every()', 's("bd(3,100000)")', 's("bd!999999")', 's("bd*99999")']) fromStrudel(s)
})
test('sound first, then notes', () => {
  // In Strudel the first pattern sets the rhythm, so one sound means one note a bar.
  assert.match(port('s("sawtooth").note("c2 eb2")').code, /saw\[c2\]/)
  assert.deepEqual(port('s("piano*2").note("c4 e4")').p.bar(0).notes.map(n => [n.sound, n.midi]), [['piano', 60], ['piano', 64]])
})
test('reversing and repeating drums keeps their real lengths', () => {
  assert.deepEqual(times(port('s("bd sd hh sd").rev()').p, 'kick'), [12])
  assert.deepEqual(times(port('s("bd sd").ply(2)').p, 'kick'), [0, 4])
  assert.deepEqual(times(port('s("bd sd").every(4, x => x.rev())').p, 'snare'), [0])
})
test('ranges, plain assignments, settings with repeats', () => {
  assert.equal(port('n("0 .. 7").scale("C:major")').p.bar(0).notes.length, 8)
  assert.equal(port('d1 = s("bd*4")\nd1.fast(2)').p.bar(0).notes.length, 8)
  assert.match(port('s("hh*8").gain("[.3 .7]*2")').code, /vol\(0\.3, 0\.7, 0\.3, 0\.7\)/)
  assert.match(port('note("<c2 d2 e2 f2>*2")').code, /\[c2 d2 \| e2 f2\]/)
})

// Timings below come from running the same code in Strudel 1.3.
test('arithmetic on patterns is followed, and written out when there is no tidy way', () => {
  const notes = (src: string, b = 4) => port(src).p.bar(b).notes.map(n => `${+(n.t - b).toFixed(3)}:${n.midi}`).sort()
  assert.deepEqual(notes('note("c3 e3").add(7)'), ['0.5:52', '0:48'])
  assert.deepEqual(notes('note("c3 e3".add("<0 12>/2")).s("piano")', 6), ['0.5:64', '0:60'])
  assert.deepEqual(notes('"c3 [e3 g3]".scale("C:major").scaleTranspose("1 2").note()'), ['0.5:55', '0.75:59', '0:50'])
  assert.deepEqual(notes('n("0").euclidLegato(3,8).scale("C:minor")'), ['0.375:48', '0.75:48', '0:48'])
  assert.deepEqual(notes('note("c3 e3").every(2,rev)'), ['0.5:48', '0:52'])
  assert.deepEqual(notes('sine.range(0,7).segment(4).scale("C:major").note()'), ['0.25:60', '0.5:55', '0.75:48', '0:55'])
})
test('long parts stay short: loops are found, and coming and going becomes an if', () => {
  assert.match(port('note("c3 e3").s("piano").mask("<0 1@3>/8")').code, /if bar % 32 >= 8 \{\n  piano\[c3 e3\]\n\}/)
  assert.match(port('note("<c2 e2>").off(1/8, x => x.add(note(12))).slow(2)').code, /sine\[c2 \| e2\]\.up\(12\)\.shift\(0\.125\)\.slow\(2\)/)
  assert.match(port('s("amen").slice(8, "0 1 <2 6> 3")').code, /break\[1234 \| 1274\]/)
})
test('objects, several parameters, register and all()', () => {
  assert.equal(port("samples({ bd: 'x.wav' }, 'https://a.b/')\nnote(\"c3\").echoWith(3, 1/8, (x, i) => x.add(note(i * 12)))").p.bar(1).notes.length, 3)
  assert.match(port("const wub = register('wub', p => p.s(\"saw\").lpf(300))\nnote(\"c2\").wub()").code, /saw\[c2\]\.lowpass\(300\)/)
  assert.match(port('$: s("bd*4")\nall(x => x.room(.5))').code, /reverb\(0\.5\)/)
})

test('decay without sustain is a pluck, with sustain it holds', () => {
  assert.match(port('note("c3 e3").s("sawtooth").decay(.1).sustain(0)').code, /saw\[c3 e3\]\.decay\(0\.1\)\n/)
  assert.doesNotMatch(port('note("c3 e3").s("sawtooth").decay(.1).sustain(.6)').code, /decay|sustain/)
  assert.match(port('note("c3 e3").adsr("0.01:.2:0:.1")').code, /\.attack\(0\.01\)\.decay\(0\.2\)\.release\(0\.1\)/)
  assert.match(port('note("c3 e3".add("<0 2>")).decay(.1).sustain(0).off(1/8, x => x.add(note(12)))').code, /\.decay\(0\.1\)[^]*\.decay\(0\.1\)/)
})

test('what repeats is said once', () => {
  assert.match(port('note("a*2.05")').code, /\[a3\]\.fast\(2\.05\)/)
  assert.match(port('note("<c3 f3 g3 c3>").struct("x(5,8)").add(note("0"))').code, /\[c3 \| f3 \| g3 \| c3\]\.rhythm\[/)
  assert.match(port('note("c3 e3 g3 [e3 d3]").add(note("<0 5 7 0>/4")).clip("<.5 1 2 1.5>/8")').code, /\.up\(turn\(0, 5, 7, 0\) over 16\)\.length\(turn\(0\.5, 1, 2, 1\.5\) over 32\)/)
})

/** Every note of the first so many bars, as “bar:midi” or “bar:sound”. */
const heard = (p: Program, bars: number) => Array.from({ length: bars }, (_, b) => p.bar(b).notes.map(n => `${+n.t.toFixed(3)}:${n.midi ?? n.sound}`).sort()).flat()
const same = (a: string, b: string, bars = 8) => assert.deepEqual(heard(port(a).p, bars), heard(port(b).p, bars), port(a).code)

test('a range is one step, and what follows applies to all of it', () => {
  same('note("c3 60..63 c3")', 'note("c3 [60 61 62 63] c3")')
  same('note("<48 0..2@3>".add(0))', 'note("<48 0 1 2>")', 4)
  same('note("60 ..63/2")', 'note("[60 61 62 63]/2")')
})
test('<[a b]> is [a b] every bar, not a and b by turns', () => same('note("<[c3 e3 g3]>")', 'note("c3 e3 g3")'))
test('functions with bodies, ifs and reassignment', () => {
  const src = (mute: boolean) => `
    const mute = ${mute}
    let beat = s("bd*2")
    if (!mute) { beat = beat.fast(2) } else { beat = s("sd") }
    function voice(x) {
      if (mute) return note(x).gain(0)
      const y = note(x)
      return y.s("square")
    }
    stack(beat, voice("c3 e3"))`
  assert.equal(times(port(src(false)).p, 'kick').length, 4)
  assert.equal(port(src(false)).p.bar(0).notes.filter(n => n.sound === 'square').length, 2)
  assert.deepEqual(port(src(true)).p.bar(0).notes.map(n => n.sound), ['snare'])
})
test('pickRestart, pickOut and pick choose sections', () => {
  same('"<a@2 b>".pickRestart({a: "<c3 d3>", b: "e3"}).note()', 'note("<c3 d3 e3>")', 6)
  same('s("<0 1>".pick(["bd*2", "sd"]))', 's("<[bd bd] sd>")')
  same('const t = {x: "c3", y: "e3"}\n"x y".pickOut(t).note()', 'note("c3 e3")')
})
test('a part that only comes in after bar 34 is still translated', () => {
  const { p } = port('"<~@40 0@8>".pick([s("bd*4")])')
  assert.equal(times(p, 'kick', 39).length, 0)
  assert.equal(times(p, 'kick', 40).length, 4)
})
test('numbers and note names mean the same as in Strudel around .scale(…)', () => {
  same('note("0 1 2").scale("E4:minor")', 'note("e4 f#4 g4")')
  same('n("0 1b 2#").scale("C4:major")', 'note("c4 db4 f4")')
})
test('a part with its own .cpm(…) sets the tempo, and others are measured against it', () => {
  assert.equal(port('s("bd*4").cpm(30)').p.bar(0).tempo, 120)
  assert.equal(times(port('setcps(1)\n$: s("bd*4").cpm(120)\n$: s("sd")').p, 'kick').length, 8)
})
test('.cps(…) on one part sets the tempo of everything, and can change it as the song goes', () => {
  const still = port('setcps(1)\n$: s("bd*4").cps(0.5)\n$: s("sd*2")').p
  assert.equal(still.bar(0).tempo, 120)
  assert.equal(times(still, 'kick').length, 4)
  const { p } = port('note("c3").cps("<1@96 2@32>")')
  assert.deepEqual([0, 95, 96, 127, 128].map(b => p.bar(b).tempo), [240, 240, 480, 480, 240])
})
test('long songs are written out whole: loops past 64 bars, and an opening before the loop', () => {
  const count = (p: Program, bar: number) => [times(p, 'kick', bar).length, times(p, 'snare', bar).length]
  const long = port('s("<bd!90 sd!10>")').p
  assert.deepEqual([0, 89, 90, 99, 100].map(b => count(long, b)), [[1, 0], [1, 0], [0, 1], [0, 1], [1, 0]])
  const { p } = port('all(x => stack(x.filterWhen(t => t < 3), x.rib(3, 8).late(3).filterWhen(t => t >= 3)))\n$: s("<sd sd sd bd bd*2 bd bd*3 bd bd*4 bd*5 bd>")')
  assert.deepEqual([0, 2, 3, 4, 10, 11, 12].map(b => count(p, b)), [[0, 1], [0, 1], [1, 0], [2, 0], [1, 0], [1, 0], [2, 0]])
})

test('share links are opened', async () => {
  const code = 's("bd*4") // ü'
  const long = `https://strudel.cc/#${encodeURIComponent(Buffer.from(code).toString('base64'))}`
  assert.equal(await strudelSource(long), code)
  assert.equal(await strudelSource(` ${code} `), code)
  const read = (async () => new Response(JSON.stringify([{ code }]))) as typeof fetch
  assert.equal(await strudelSource('https://strudel.cc/?abcdefghijkl', read), code)
  await assert.rejects(strudelSource('https://example.com/#abc'), /strudel\.cc link|Strudel link/)
  await assert.rejects(strudelSource('https://strudel.cc/#%%%bad'), /couldn’t decode/)
  await assert.rejects(strudelSource('https://strudel.cc/?abcdefghijkl', (() => Promise.reject(new TypeError('Failed to fetch')))), /couldn’t reach Strudel/)
})
