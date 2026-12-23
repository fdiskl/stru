import test from 'node:test'
import assert from 'node:assert/strict'
import { Program } from '../src/lang/run.ts'
import { tidy } from '../src/tidy.ts'
import { SONGS } from '../src/songs.ts'

const heard = (code: string, bars = 40) => {
  const p = new Program(code)
  assert.deepEqual(p.problems, [], code)
  return Array.from({ length: bars }, (_, b) => p.bar(b).notes.map(n => [n.t.toFixed(4), n.d.toFixed(4), n.sound, n.midi, n.slice, n.vel.toFixed(4), ...Object.keys(n.p).filter(k => k !== 'up').sort().map(k => { const v = n.p[k]; return k + (typeof v === 'function' ? v(n.t) : v) })].join()).sort())
}
const tidied = (code: string) => {
  const t = tidy(code).code
  assert.deepEqual(heard(t), heard(code), t)
  assert.equal(tidy(t).code, t, 'a second time changes nothing')
  return t
}

test('steps that repeat are written once', () => {
  assert.equal(tidied('kick[x...x... | x...x... | x...x... | x...x...]'), 'kick[x...x...]')
  assert.equal(tidied('saw[c3 e3 g3 | f3 a3 c4 | g3 b3 d4 | c3 e3 g3]'), 'saw[c3 e3 g3].up(turn(0, 5, 7, 0))')
  assert.equal(tidied('bass[1..1..1. | 4..4..4. | 5..5..5. | 1..1..1.]'), 'bass[1 | 4 | 5 | 1].rhythm[x..x..x.]')
})
test('ifs, scenes, patterns and settings are shared', () => {
  assert.equal(tidied('if bar % 2 == 1 { snare[xx] }\nif bar % 2 == 1 { clap[x.] }'), 'if bar % 2 == 1 { snare[xx]; clap[x.] }')
  const both = 'kick[x...x...x...x.x.].drive(0.3)\n  hat[..x...x...x...x.].vol(0.4)\n'
  const t = tidied(`tempo = 120\n\nscene a(4) {\n  ${both}}\nscene b(4) {\n  ${both}  clap[..x.]\n}`)
  assert.match(t, /^tempo = 120\n\nfn groove\(\) \{\n  kick\[/)
  assert.equal(t.match(/ {2}groove\(\)/g)!.length, 2)
  assert.match(tidied('saw[1.5.3.2.7.6.5.4.]\nsquare[1.5.3.2.7.6.5.4.].oct(1)\nsine[1.5.3.2.7.6.5.4.].oct(2)'), /^riff = \[.*\]\n\nsaw\(riff\)\nsquare\(riff\)/)
  assert.match(tidied('saw[1].lowpass(600).drive(0.35).reverb(0.4)\nsaw[5].lowpass(600).drive(0.35).reverb(0.4)\nsaw[3].lowpass(600).drive(0.35).reverb(0.4)'), /^sawfx = lowpass\(600\)\.drive\(0\.35\)\.reverb\(0\.4\)\n\nsaw\[1\]\.sawfx/)
})
test('comments, sliders and dice are left alone', () => {
  const t = tidied('// my song\nkick[x... | x...] // four\n\n// the high part\nhat[xx | xx | xx | xx]')
  for (const c of ['// my song', '// four', '// the high part']) assert.ok(t.includes(c))
  const same = (s: string) => assert.equal(tidy(s).code, s)
  const knobs = 'kick[x...x...x...x...].vol(slider(0.5, 0, 1))\n  hat[..x...x...x...x.].vol(slider(0.5, 0, 1))\n'
  same(`scene a(4) {\n  ${knobs}}\nscene b(4) {\n  ${knobs}}`)
  same('scene a(4) {\n  kick[x...x...x.x.x...] // one\n  hat[..x...x...x...x.]\n}\nscene b(4) {\n  kick[x...x...x.x.x...] // two\n  clap[....x.......x...]\n}')
  same('kick[x')
  same('')
})
test('ready-made and random songs sound the same after tidying', () => {
  for (const s of SONGS) tidied(s.code)
  let seed = 7
  const r = (n: number) => (seed = (seed * 48271) % 2147483647) % n, of = <T>(xs: T[]) => xs[r(xs.length)]
  const bars = ['1.5.', '4.1.', 'c3 e3', 'd3 f#3', '<1 2>.3.', 'x?1.', '1*2 5', '[1 3] 5', '1,3 5', '.', '%', "1' 5"], mods = ['.vol(0.5)', '.lowpass(300~900 over 4)', '.reverb(0.3)', '.chance(0.5)', '.up(turn(0, 3))', '.fast(2)', '.shuffle', '.every(4, reverse)', '.drive(rand(0, 1))', '.swing(0.2)']
  for (let i = 0; i < 60; i++) {
    const pool = Array.from({ length: 4 }, () => `${of(['saw', 'bass', 'lead', 'keys'])}[${Array.from({ length: 1 + r(6) }, (_, k) => of(k ? bars : bars.slice(0, 5))).join(' | ')}]${Array.from({ length: r(4) }, () => of(mods)).join('')}`)
    const code = Array.from({ length: 3 }, (_, s) => `scene s${s}(${1 + r(5)}) {\n${Array.from({ length: 2 + r(3) }, () => `  ${r(4) ? of(pool) : `if bar % ${2 + r(2)} == 1 { ${of(pool)} }`}`).join('\n')}\n}`).join('\n')
    if (!new Program(code).problems.length) tidied(code)
  }
})
