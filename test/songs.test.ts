import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Program } from '../src/lang/run.ts'
import { SONGS } from '../src/songs.ts'

for (const s of SONGS) test(`song: ${s.name}`, () => {
  const p = new Program(s.code)
  assert.deepEqual(p.problems.map(x => `${x.msg} @ ${s.code.slice(...x.src)}`), [])
  for (let b = 0; b < 32; b++) assert.ok(p.bar(b).notes.every(n => Number.isFinite(n.t) && n.d > 0 && (n.midi === null || (n.midi > 10 && n.midi < 125))), `bar ${b}`)
})
test('the code in the README runs', () => {
  const blocks = readFileSync(new URL('../README.md', import.meta.url), 'utf8').matchAll(/```\n([\s\S]*?)```/g)
  const code = [...blocks].map(m => m[1]).filter(c => !c.includes('pnpm'))
  assert.equal(code.length, 3)
  for (const c of code) { const p = new Program(c); assert.deepEqual(p.problems, [], c); assert.ok(p.bar(0).notes.length) }
})
