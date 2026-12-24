import test from 'node:test'
import assert from 'node:assert/strict'
import { Program } from '../src/lang/run.ts'
import { parseChord } from '../src/lang/theory.ts'
import { CLASSIC, field, hue, PRESETS, readColours, writeColours } from '../src/lang/colours.ts'

test('the classic colours go round the circle of fifths', () => {
  for (let root = 0; root < 12; root++) assert.equal(hue(root, CLASSIC), (((root * 7) % 12) * 30 + 55) % 360)
  assert.deepEqual(field(parseChord('Am'), 0, false), [0.76, 0.115, 145])
  assert.deepEqual(field(parseChord('F'), 0, true), [0.28, 0.075, 25])
})
test('spread, strength and hand picked hues', () => {
  const still = { ...CLASSIC, spread: 0 }
  assert.deepEqual([...new Set(Array.from({ length: 12 }, (_, i) => hue(i, still)))], [55])
  assert.equal(field(parseChord('C'), 0, false, { ...CLASSIC, strength: 0 })[1], 0)
  const own = { ...CLASSIC, own: [null, null, 200] }
  assert.equal(hue(2, own), 200)
  assert.equal(hue(0, own), 55)
})
test('saved colours survive, and nonsense does not', () => {
  for (const p of PRESETS) assert.deepEqual(readColours(JSON.stringify(p.colours)), p.colours, p.name)
  for (const bad of [null, '', '{', 'null', '7', '[]']) assert.deepEqual(readColours(bad), CLASSIC, String(bad))
  assert.deepEqual(readColours('{"start":900,"spread":"x","fade":-1,"own":[400,"a"]}'), { ...CLASSIC, start: 359, fade: 0, own: [40, null] })
})
test('a song can bring its own colours, written the way they are read', () => {
  const read = (line: string) => new Program(`${line}\nkick[x...]`).bar(0).colours
  assert.equal(new Program('kick[x...]').bar(0).colours, undefined)
  for (const p of PRESETS) assert.deepEqual(read(writeColours(p.colours)), p.colours, p.word)
  const mine = { ...CLASSIC, start: 220, spread: 0.3, fade: 1500, own: Object.assign(Array<number | null>(10).fill(null), { 6: 20, 9: 300 }) }
  assert.equal(writeColours(mine), 'colours = ocean.fade(1.5).Fs(20).A(300)')
  const got = read(writeColours(mine))!
  assert.deepEqual([got.start, got.fade, got.own[6], got.own[9], got.own[0]], [220, 1500, 20, 300, undefined])
  const p = new Program('song(a, b)\nscene a(1) { colours = ocean\n kick[x...] }\nscene b(1) { kick[x...] }')
  assert.equal(p.bar(0).colours?.start, 220)
  assert.equal(p.bar(1).colours, undefined)
  for (const bad of ['colours = ocen', 'colours = ocean.spread(9)', 'colours = ocean.sprea(1)', 'colours = 3']) assert.equal(new Program(`${bad}\nkick[x...]`).problems.length, 1, bad)
})
