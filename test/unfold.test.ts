import test from 'node:test'
import assert from 'node:assert/strict'
import { Program } from '../src/lang/run.ts'
import { SOUNDS } from '../src/lang/words.ts'
import { SONGS } from '../src/songs.ts'
import { tidy } from '../src/tidy.ts'
import { lineAt, toNumbers, unfold } from '../src/unfold.ts'
import { midiFile } from '../src/midi.ts'
import { scan } from '../src/ui/scan.ts'

const out = (code: string, at = code.length - 1) => { const r = unfold(code, at); return 'why' in r ? `? ${r.why}` : r.code }
const heard = (code: string, bars = 32) => { const p = new Program(code); assert.deepEqual(p.problems, [], code); return Array.from({ length: bars }, (_, b) => p.bar(b).notes.map(n => `${n.sound} ${n.t.toFixed(4)} ${n.d.toFixed(4)} ${n.midi} ${n.vel.toFixed(3)}`).sort()) }

test('a line can be written out in full', () => {
  assert.equal(out('saw[c3 e3 g3].up(turn(0, 5, 7, 0)).lowpass(400)'), 'saw[c3 e3 g3 | f3 a3 c4 | g3 b3 d4 | c3 e3 g3].lowpass(400)')
  assert.equal(out('bass[1 | 4 | 5 | 1].rhythm[x..x..x.].vol(0.5)'), 'bass[1..1..1. | 4..4..4. | 5..5..5. | 1..1..1.].vol(0.5)')
  assert.equal(out('riff = [1.5.3.2.]\nkeys(riff).oct(1)'), "keys[1'.5'.3'.2'.]")
  assert.equal(out('riff = [1.5.3.2.]\nbass(riff)\nkeys(riff)'), 'riff = [1.5.3.2.]\nbass(riff)\nkeys[1.5.3.2.]')
  assert.equal(out('swing = 0.2\nhat[3of8].every(4, reverse)'), 'swing = 0.2\nhat[x..x..x. | x..x..x. | x..x..x. | .x..x..x]')
  assert.equal(out('acid[1.3.]\n  .lowpass(500) // hey\n  .up(turn(0, 3))'), 'acid[c2 . eb2 . | eb2 . f#2 .]\n  .lowpass(500) // hey')
  assert.match(out('kick[x?..]'), /rolls dice/)
  assert.match(out('chords = [Am | F]\nbass[1.5.].up(turn(0, 3))'), /semitones/)
  assert.match(out('// nothing'), /no sound/)
})
test('writing out any line of any song never changes what it plays', () => {
  let n = 0
  for (const { code } of SONGS) for (let at = 0; at >= 0; at = code.indexOf('\n', at) + 1 || -1) {
    const r = unfold(code, at)
    if ('code' in r) { n++; assert.deepEqual(heard(r.code), heard(code), r.code) }
  }
  assert.ok(n > 20, String(n))
})
test('tidying and writing out undo each other', () => {
  const long = 'saw[c3 e3 g3 | f3 a3 c4 | g3 b3 d4 | c3 e3 g3]'
  assert.equal(out(tidy(long).code), long)
})
test('note names turn into numbers in the key', () => {
  const to = (code: string) => { const r = toNumbers(code, code.length - 1); return 'why' in r ? `? ${r.why}` : r.code }
  assert.equal(to('key = D dorian\nlead[d5 c f]'), 'key = D dorian\nlead[1 7, 3]')
  assert.equal(to('tempo = 100\nsaw[c3 eb3 g3 f#3 c4]'), 'tempo = 100\nkey = C minor\nsaw[1, 3, 5, 5b, 1]')
  assert.equal(to('chords = [Am | F]\nlead[a4 c5 e5 g#5]'), 'key = A minor\nchords = [Am | F]\nlead[1 3 5 7#].stay')
  assert.match(to('kick[x...]'), /no notes/)
})
test('the line under the cursor is found in blocks, functions and chains', () => {
  const code = 'scene a(4) {\n  if bar > 1 { kick[x...] }\n  bass[1.5.]\n    .lowpass(500)\n}', p = new Program(code)
  assert.equal(lineAt(p, code, code.indexOf('kick'))?.sound, 'kick')
  assert.equal(lineAt(p, code, code.indexOf('.lowpass'))?.sound, 'bass')
  assert.equal(lineAt(p, code, 0), null)
})
test('the word shuffle can be clicked for a number', () => {
  const at = (s: string) => scan(s, SOUNDS).dice.map(d => [d.what, d.seed && s.slice(...d.seed)])
  assert.deepEqual(at('break[x].chop(8).shuffle'), [['bare', '']])
  assert.deepEqual(at('break[x].shuffle(12).vol(1)'), [['shuffle', '12']])
  assert.deepEqual(at('break[x].shuffle(pick(1, 2))'), [])
})
test('songs save as MIDI', () => {
  const { data, left } = midiFile(new Program('tempo = 100\nkick[x...x...]\nbass[1_5_].vol(0.5)\nbreak[1234]\nkeys[Am__.]'), 4)
  const text = String.fromCharCode(...data), u32 = (i: number) => new DataView(data.buffer).getUint32(i)
  assert.equal(text.slice(0, 4), 'MThd')
  assert.equal(data[11], 4)
  assert.deepEqual(left, ['break'])
  let at = 14, on = 0, off = 0
  for (let k = 0; k < 4; k++) {
    assert.equal(text.slice(at, at + 4), 'MTrk')
    const end = at + 8 + u32(at + 4)
    let i = at + 8
    while (i < end) {
      while (data[i++] & 128);
      const s = data[i++]
      if (s === 0xff) { const n = data[i + 1]; i += 2 + n } else if ((s & 0xf0) === 0xc0) i++
      else { if ((s & 0xf0) === 0x90) on++; else off++; assert.ok(data[i] < 128 && data[i + 1] < 128); i += 2 }
    }
    assert.equal(i, end)
    assert.deepEqual([...data.slice(end - 3, end)], [0xff, 0x2f, 0])
    at = end
  }
  assert.equal(at, data.length)
  assert.equal(on, 4 * (2 + 2 + 3))
  assert.equal(off, on)
  for (const s of SONGS) assert.ok(midiFile(new Program(s.code), 16).data.length > 200)
})
