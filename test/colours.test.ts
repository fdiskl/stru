import test from 'node:test'
import assert from 'node:assert/strict'
import { parseChord } from '../src/lang/theory.ts'
import { CLASSIC, field, hue, PRESETS, readColours } from '../src/ui/colours.ts'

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
