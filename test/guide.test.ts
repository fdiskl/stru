import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Program } from '../src/lang/run.ts'
import { FUNCS, KEYWORDS, MODS, SETTINGS, SOUNDS, VALUES } from '../src/lang/words.ts'
import { GUIDE, STEP_HELP, TRY, trySound, whole } from '../src/guide.ts'
import { pages } from '../scripts/docs.ts'

const plays = (code: string) => {
  const p = new Program(code)
  assert.deepEqual(p.problems.map(x => `${x.msg} @ ${code.slice(...x.src)}`), [], code)
  assert.ok([0, 1, 2, 3, 4, 5, 6, 7].some(b => p.bar(b).notes.length), `silent: ${code}`)
}
for (const c of GUIDE) test(`guide: ${c.title}`, () => {
  assert.ok(c.blocks.some(b => typeof b !== 'string'))
  for (const b of c.blocks) if (typeof b === 'string') assert.equal(b.split('`').length % 2, 1, b); else plays(b.code)
})
test('every word there is has an example that plays and uses it', () => {
  for (const k of [MODS, FUNCS, SETTINGS, VALUES, KEYWORDS].flatMap(g => Object.keys(g))) {
    assert.match(TRY[k] ?? '', new RegExp(`\\b${k}\\b`), k)
    plays(whole(k, TRY[k]))
  }
  for (const [k, s] of Object.entries(SOUNDS)) plays(whole(k, trySound(k, s)))
  for (const [k, , code] of STEP_HELP) plays(whole(k, code))
})
test('docs/ is what `pnpm run docs` writes', () => {
  for (const [name, text] of Object.entries(pages())) assert.equal(readFileSync(new URL(`../docs/${name}`, import.meta.url), 'utf8'), text, `docs/${name} is out of date: run pnpm run docs`)
})
