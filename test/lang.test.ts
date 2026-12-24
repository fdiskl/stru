import test from 'node:test'
import assert from 'node:assert/strict'
import { Program, type Moving } from '../src/lang/run.ts'
import { FUNCS, KEYWORDS, MODS, SETTINGS, SOUNDS, VALUES } from '../src/lang/words.ts'
import { dice } from '../src/lang/dice.ts'

const run = (src: string) => {
  const p = new Program(src)
  assert.deepEqual(p.problems, [], src)
  return p
}
const times = (src: string, bar = 0) => run(src).bar(bar).notes.map(n => +((n.t - bar) * 16).toFixed(3))
const pitches = (src: string, bar = 0) => run(src).bar(bar).notes.map(n => n.midi)
const sounds = (src: string, bar = 0) => run(src).bar(bar).notes.map(n => n.sound).join()
const oops = (src: string) => { const p = new Program(src); assert.ok(p.problems.length, `expected a problem: ${src}`); return p.problems[0] }

test('steps: one character is one step, spaces are only for looks', () => {
  assert.deepEqual(times('kick[x...x...x...x...]'), [0, 4, 8, 12])
  assert.deepEqual(times('kick [x... x... x... x...]'), [0, 4, 8, 12])
  assert.deepEqual(times('bass[1..1..5.]'), times('bass[1 . . 1 . . 5 .]'))
})
test('steps: bars, repeats and ties', () => {
  const s = 'bass[1... | % | 5___ | _1..]'
  assert.deepEqual(times(s, 1), [0])
  assert.equal(run(s).bar(2).notes[0].d, 1.25)
  assert.deepEqual(times(s, 3), [4])
  assert.deepEqual(times(s, 4), [0])
  assert.deepEqual(times('kick[x... | ....]', 1), [])
})
test('steps: groups, turns, stacks, speed', () => {
  assert.deepEqual(times('hat[[xx]x]'), [0, 4, 8])
  assert.deepEqual(times('hat[x*4]'), [0, 4, 8, 12])
  assert.deepEqual([0, 1, 2].map(b => pitches('key = C major\nlead[<135>]', b)[0]), [72, 76, 79])
  assert.deepEqual(pitches('key = C major\nlead[1+3+5]'), [72, 76, 79])
  assert.deepEqual([0, 1, 2, 3, 4].map(b => times('crash[x/4]', b).length), [1, 0, 0, 0, 1])
  assert.deepEqual(times('kick[3of8]'), [0, 6, 12])
  assert.equal(pitches('key = C major\nlead[1-8]').length, 8)
})
test('numbers follow the chords', () => {
  const s = 'key = C major\nchords = [C | Am | F | G]\nbass[1.5.]'
  assert.deepEqual([0, 1, 2, 3].map(b => pitches(s, b)[0]! % 12), [0, 9, 5, 7])
  assert.deepEqual([0, 1].map(b => pitches(s + '.stay', b)[0]! % 12), [0, 0])
  assert.equal(pitches('key = C minor\nchords = [G7]\nlead[3]')[0]! % 12, 11)
  assert.equal(pitches('chords = [Am7]\nkeys[x]').length, 4)
  assert.equal(pitches('chords = [Am7]\nbass[x]').length, 1)
  assert.deepEqual(pitches('chords = [C G]\nbass[11]').map(m => m! % 12), [0, 7])
})
test('the program runs once per bar', () => {
  const s = 'if bar % 4 == 3 { snare[xxxx] } else { snare[x] }'
  assert.equal(times(s, 2).length, 1)
  assert.equal(times(s, 3).length, 4)
  assert.equal(sounds('match bar % 4 { 0 | 1 => kick[x], 2..4 => hat[x] }', 3), 'hat')
  assert.equal(run('tempo = 100 + bar').bar(5).tempo, 105)
  assert.deepEqual(times('n = 1\nif bar > 0 { n = 2 }\nkick[x].fast(n)', 1).length, 2)
})
test('for, ranges, arithmetic, scope', () => {
  assert.deepEqual(times('for i in 0..3 { rim[x].shift(i / 16) }'), [0, 1, 2])
  assert.deepEqual(times('for i in 0..=3 { rim[x].shift(i / 16) }').length, 4)
  assert.deepEqual(pitches('key = C major\nfor n in (1, 3, 5) { lead[n] }'), [72, 76, 79])
  assert.equal(run('x = 1 + 2 * 3 - 4 / 2\ntempo = 100 + x').bar(0).tempo, 105)
  assert.equal(run('x = 1\nx += 4\nx *= 3; tempo = 100 + x').bar(0).tempo, 115)
})
test('functions make instruments, effects and parts', () => {
  const wub = 'fn wub(notes, amount = 0.5) {\n  saw(notes)\n    .drive(amount)\n    .lowpass(200~2k over 1/4)\n}\n'
  const n = run(wub + 'wub[1.3.]').bar(0).notes
  assert.equal(n.length, 2)
  assert.equal(n[0].sound, 'saw')
  assert.equal(n[0].p.drive, 0.5)
  assert.equal(run(wub + 'wub([1], 0.9)').bar(0).notes[0].p.drive, 0.9)
  // A function's whole body plays, and effects reach all of it.
  const beat = run('fn beat() { kick[x...] hat[xxxx] }\nbeat().vol(0.5)').bar(0).notes
  assert.equal(beat.length, 5)
  assert.ok(beat.every(n => n.p.vol === 0.5))
  assert.equal(run('fn far(s, much) { s.reverb(much) }\nbass[1].far(0.7)').bar(0).notes[0].p.reverb, 0.7)
  assert.equal(run('dub = echo(0.6).reverb(0.3)\nbass[1].dub').bar(0).notes[0].p.reverb, 0.3)
  assert.equal(times('fn fall(n) { if n > 0 { rim[x].shift(n / 16) fall(n - 1) } }\nfall(5)').length, 5)
})
test('every, sometimes, closures', () => {
  assert.deepEqual(times('snare[x...].every(2, reverse)', 1), [12])
  assert.deepEqual(times('snare[x...].every(4, [xxxx])', 3).length, 4)
  assert.deepEqual(times('snare[x...].every(4, |s| s.fast(2))', 3).length, 2)
  assert.deepEqual(times('snare[x...].every(4, fast(2))', 3).length, 2)
})
test('patterns are values', () => {
  assert.equal(times('riff = [1.3.]\nlead[riff riff]').length, 4)
  assert.deepEqual(pitches('key = C major\nriff = [13]\nlead(riff + 2)'), [76, 79])
  assert.deepEqual([0, 1, 2].flatMap(b => pitches('key = C major\nlead[135].rhythm[xx]', b)), [72, 76, 79, 72, 76, 79])
})
test('settings can be spread across a bar, or move', () => {
  const [a, b] = run('bass[11].lowpass(200, 800)').bar(0).notes
  assert.deepEqual([a.p.lowpass, b.p.lowpass], [200, 800])
  const m = run('bass[1].lowpass(100..1600 over 2)').bar(1).notes[0].p.lowpass as Moving
  assert.ok(Math.abs(m(1) - 400) < 1)
  const w = run('bass[1].lowpass(100 + (0~1) * 50)').bar(0).notes[0].p.lowpass as Moving
  assert.ok(Math.abs(w(0.5) - 150) < 1e-6)
  assert.equal(run('bass[1].lowpass(slider(900, 100, 5000))').bar(0).notes[0].p.lowpass, 900)
})
test('scenes play in order and can be launched', () => {
  const s = 'hat[x]\nscene a(2) { kick[x] }\nscene b(1) { if bar == bars - 1 { snare[x] } }'
  assert.deepEqual([0, 1, 2, 3].map(b => sounds(s, b)), ['hat,kick', 'hat,kick', 'hat,snare', 'hat,kick'])
  assert.equal(sounds('song(b, a)\n' + s, 0), 'hat,snare')
  const p = run(s); p.cue('b', 1)
  assert.equal(p.bar(5).scene, 'b')
})
test('swing leaves the beat alone', () => {
  assert.deepEqual(times('hat[xxxx].swing(0.5)'), [0, 4, 8, 12])
  assert.deepEqual(times('swing = 0.4\nhat[xxxxxxxxxxxxxxxx]').slice(0, 4), [0, 1.4, 2, 3.4])
})
test('mute and solo', () => {
  assert.equal(sounds('kick[x].mute\nhat[x]'), 'hat')
  assert.equal(sounds('kick[x].solo\nhat[x]'), 'kick')
})
test('lines can break anywhere sensible', () => {
  run('bass[1]\n  // why not\n  .lowpass(\n    400,\n    800,\n  )\n  .drive(0.2)')
  run('x = 1 +\n 2')
  run('kick[x...] hat[xx]; snare[.x]')
})
test('mistakes are explained, with a fix where there is one', () => {
  const fixes: [string, string][] = [
    ['kik[x...]', 'kick'], ['bass[1].ehco(0.3)', 'echo'], ['def f() {}', 'fn'], ['for i in 4 { kick[x] }', '0..4'],
    ['if bar == 1 { kick[x] } elif bar == 2 { hat[x] }', 'else if'], ['if bar = 1 { kick[x] }', '=='],
  ]
  for (const [src, fix] of fixes) assert.equal(oops(src).fix, fix, src)
  const says: [string, RegExp][] = [
    ['bass("1 2")', /quotes/], ['bass["1"]', /quotes/i], ['bass[1 2', /never gets/], ['chords = [Am | H]', /H/], ['if bar { kick[x] }', /comparing/],
    ['[1.3.]', /isn’t connected/], ['fn f() { f() }\nf()', /keeps calling/], ['fn f(n) { kick[x] }\nf()', /needs “n”/], ['bass[1].pan[12]', /takes numbers/],
    ['while true {}', /every bar/], ['bass[1].lowpass(1/0)', /zero/], ['kick = 3', /already a sound/], ['}', /nothing to close/], ['kick[x] $', /know/],
    ['for i in 0..200 { for j in 0..200 { for k in 0..200 { x = 1 } } }', /too much/],
  ]
  for (const [src, re] of says) assert.match(oops(src).msg, re, src)
})
test('one bad line does not stop the others', () => {
  assert.equal(new Program('kick[x]\nbass[1].nope\nhat[x]').bar(0).notes.length, 2)
})
test('every example in the reference works', () => {
  for (const [k, m] of Object.entries(MODS)) run(`chords = [Am | F]\n${k === 'kit' ? 'kick' : 'keys'}[x.x.]${m.eg}`).bar(3)
  for (const g of [SETTINGS, VALUES, FUNCS, KEYWORDS]) for (const [k, w] of Object.entries(g)) {
    const eg = w.eg.replaceAll('…', '')
    if (k === 'song') run('scene intro(1) {}\nscene drop(1) {}\n' + eg)
    else if (eg.startsWith('.')) run('bass[1]' + eg)
    else if (/^(pick|rand|floor|min|max)/.test(eg)) run('n = ' + eg)
    else run(eg)
  }
})
test('dice always makes something playable', () => {
  for (const [k, s] of Object.entries(SOUNDS)) for (let i = 0; i < 40; i++) {
    run(`${k}[${dice(i, k, s.kind, (i % 10) / 10)}]`)
    run(`${k}(dice(${i}))`)
  }
})
test('habits from other languages get a hint', () => {
  const fixes: [string, string][] = [
    ['bass[1, 2, 3]', '1 2 3'], ['for i in range(4) { bass[1] }', '0..4'], ['# hi', '//'], ['x = bar // 4', 'floor(bar / 4)'], ['const riff = [1.3.]', ''], ['bass["1 3"]', '1 3'], ['kick[<x]', '>]'],
  ]
  for (const [src, fix] of fixes) assert.equal(oops(src).fix, fix, src)
  assert.match(oops('x = [1 3]\nbass[x x]').msg, /longer name/)
  assert.match(oops('kick').msg, /no steps/)
  assert.match(oops('kick.vol(0.5)').msg, /no steps/)
  assert.match(oops('a = bars').msg, /scene/)
})
test('effects build on each other, within their range', () => {
  assert.deepEqual(pitches('bass[1].oct(1).up(2)'), pitches('bass[1].up(14)'))
  assert.equal(run('kick[x].vol(0.5).vol(0.5)').bar(0).notes[0].p.vol, 0.25)
  assert.equal(run('bass[1].attack(-3)').bar(0).notes[0].p.attack, 0)
  assert.deepEqual(times('hat[xxxxxxxx].swing(0.5)').slice(0, 3), [0, 3, 4])
  assert.deepEqual(times('lead.rhythm[x.x.]'), [0, 8])
  assert.deepEqual(pitches('lead[c e g]'), [72, 76, 79])
})
test('runaway code is refused, not fatal', () => {
  for (const s of ['kick[[[x*64]*64]*64]', 'kick[[x*64]*64]', `kick[${'<'.repeat(5000)}]`, '('.repeat(20000), 'chords = [[[Am*64]*64]*64]\nkeys[x]']) oops(s)
})
test('what newcomers type first', () => {
  const fixes: [string, string][] = [
    ['bpm = 120', 'tempo'], ['Tempo = 120', 'tempo'], ['kick(x...)', '[x...]'], ['chords = Am | F', '[Am | F]'], ['bass[1].vol(50%)', '0.5'], ['swing = 20%\nkick[x]', '0.2'], ['bass[C2 E2]', 'c2'],
    ['bass[1].gain(0.5)', 'vol'], ['bass[1].lpf(500)', 'lowpass'], ['bd[x...]', 'kick'],
  ]
  for (const [src, fix] of fixes) assert.equal(oops(src).fix, fix, src)
  assert.match(oops('lead[pick(1,3)]').msg, /<13>/)
  assert.match(oops('bass[1].every(2.5, reverse)').msg, /whole number/)
  run('n = 5\nif n % 2 == 1 { kick[x] }')
  assert.deepEqual(times('bass[1.5.].swing(0.3, 8)'), [0, 8])
  assert.deepEqual(times('swing = 0.5\nhat[xxxxxxxx]').slice(0, 3), [0, 3, 4])
  assert.deepEqual(times('swing = 0.5\nhat[xxxxxxxx]\nshaker[xxxxxxxxxxxxxxxx]').slice(0, 3), [0, 2, 4])
})

test('chop plays a recording in pieces, across bars, and they can be rearranged', () => {
  const cuts = (src: string, b: number) => new Program(src).bar(b).notes.sort((x, y) => x.t - y.t).map(n => [+(n.t - b).toFixed(3), +n.cut![0].toFixed(3)])
  assert.deepEqual(cuts('break[x].slow(2).chop(4)', 0), [[0, 0], [0.5, 0.25]])
  assert.deepEqual(cuts('break[x].slow(2).chop(4)', 1), [[0, 0.5], [0.5, 0.75]])
  assert.deepEqual(cuts('break[x].chop(4).reverse', 3), [[0, 0.75], [0.25, 0.5], [0.5, 0.25], [0.75, 0]])
})
test('turn … over shares the bars out, and %3 repeats a bar three more times', () => {
  const at = (src: string, n: number) => Array.from({ length: n }, (_, b) => new Program(src).bar(b).notes[0]?.midi)
  assert.deepEqual(at('sine[c3].up(turn(0, 5) over 4)', 5), [48, 48, 53, 53, 48])
  assert.deepEqual(at('riff = [c3 | d3]\nsine(turn(riff, [e3]) over 4)', 4), [48, 50, 52, 52])
  assert.match(new Program('sine[c3].up(turn(0, 5) over 1)').problems[0].msg, /at least 2 bars/)
  assert.deepEqual(at('sine[c3 | %3 | d3]', 6), [48, 48, 48, 48, 50, 48])
  assert.equal(new Program('sine[c3 | %99]').problems.length, 1)
})
test('shuffle swaps what is played and leaves the rhythm alone', () => {
  const bars = (src: string) => Array.from({ length: 6 }, (_, b) => run(src).bar(b).notes.map(n => n.midi ?? +n.cut![0].toFixed(3)))
  const free = bars('break[x].chop(8).shuffle'), fixed = bars('break[x].chop(8).shuffle(3)')
  for (const b of [...free, ...fixed]) assert.deepEqual(b.toSorted((x, y) => x! - y!), [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875])
  assert.ok(new Set(free.map(String)).size > 4)
  assert.equal(new Set(fixed.map(String)).size, 1)
  assert.notDeepEqual(fixed, bars('break[x].chop(8).shuffle(4)'))
  assert.deepEqual(times('sine[c3 . d3 e3 . . f3 g3].shuffle'), [0, 4, 6, 12, 14])
})
test('tempo can ramp from bar to bar', () => {
  const p = new Program('tempo = 100..180 over 8\nkick[x...]')
  assert.deepEqual(p.problems, [])
  // Ramps go by ratio, here as everywhere: half way from 100 to 180 is their geometric mean.
  assert.deepEqual([0, 4, 8].map(b => Math.round(p.bar(b).tempo)), [100, 134, 100])
})
