import test from 'node:test'
import assert from 'node:assert/strict'
import { address, openPacks, pack as wrap, take, unpack, type Want } from '../src/samples.ts'
import { fromStrudel } from '../src/strudel.ts'
import { SOUNDS } from '../src/lang/words.ts'
import { Program } from '../src/lang/run.ts'

const pack = { _base: 'https://x.test/p/', bd: ['bd/0.wav', 'bd/1 #a.wav'], loop: 'loop.wav', gtr: ['c.wav'], moog: { g2: 'g2.wav', g3: ['g3.wav'] } }
const read = async (url: string) => { if (url === 'https://raw.githubusercontent.com/me/samples/main/strudel.json') return pack; throw new Error(url) }
const port = async (src: string) => {
  const { bank, lost } = await openPacks(fromStrudel(src).sources, read), r = fromStrudel(src, { bank })
  const p = new Program(r.code, { ...SOUNDS, ...Object.fromEntries(r.wants.map(w => [w.name, { kind: w.kind, centre: 60, about: '' }])) })
  assert.deepEqual(p.problems, [], r.code)
  return { ...r, p, lost, body: r.code.split('\n').slice(1).filter(Boolean).join('\n') }
}

test('addresses', () => {
  assert.equal(address('github:a/b', 'strudel.json'), 'https://raw.githubusercontent.com/a/b/main/strudel.json')
  assert.equal(address('github:a/b/dev/sub/', 'strudel.json'), 'https://raw.githubusercontent.com/a/b/dev/sub/strudel.json')
  assert.equal(address('https://x.test/y.json', 'strudel.json'), 'https://x.test/y.json')
})
test('takes, notes and odd file names', async () => {
  const { bank } = await openPacks([{ what: 'github:me', base: '' }], read)
  assert.equal(take(bank, 'bd:1', 60)!.url, 'https://x.test/p/bd/1 %23a.wav')
  assert.equal(take(bank, 'bd:2', 60)!.url, 'https://x.test/p/bd/0.wav')
  assert.deepEqual(take(bank, 'moog', 42), { url: 'https://x.test/p/g2.wav', root: 43 })
  assert.equal(take(bank, 'nope', 60), null)
})
test('linked samples are played, only the ones used, everything else as before', async () => {
  const r = await port('samples("github:me")\ns("bd bd:1 hh gtr")')
  assert.equal(r.body, 's_bd[x...............]\ns_bd_1[....x...........]\nhat[........x.......]\ns_gtr[............x...]')
  assert.deepEqual(r.wants.map(w => [w.name, w.kind]), [['s_bd', 'drum'], ['s_bd_1', 'drum'], ['s_gtr', 'drum']])
  assert.deepEqual(r.notes, [])
})
test('notes on samples are tuned from the right root', async () => {
  const r = await port('samples("github:me")\n$: note("g2 bb2").s("moog")\n$: note("c2 e2").s("gtr").clip(1)')
  assert.deepEqual(r.wants.map(w => [w.name, w.kind, w.root]), [['s_moog', 'poly', 43], ['s_gtr', 'poly', 36]])
  assert.deepEqual(r.p.bar(0).notes.map(n => n.midi), [43, 46, 36, 40])
})
test('loops stretch to fit, and can be cut up', async () => {
  const one = await port('samples("github:me")\ns("loop").loopAt(2)')
  assert.deepEqual(one.wants.map(w => [w.kind, w.bars]), [['drum', 2]])
  assert.deepEqual([0, 1, 2].map(b => one.p.bar(b).notes.length), [1, 0, 1])
  const cut = await port('samples("github:me")\ns("loop/4").fit().slice(8, "0 1 <2 6> 3")')
  assert.deepEqual(cut.wants.map(w => [w.kind, w.bars]), [['slice', 4]])
  assert.deepEqual(cut.p.bar(1).notes.map(n => n.slice), [1, 2, 7, 4])
})
test('lists written in the code, and packs that are gone', async () => {
  const r = await port("samples({ bell: { c6: 'b.mp3' }, crow: 'c.wav' }, 'https://y.test/')\nsamples('github:gone')\ns(\"crow\").stack(note(\"c5\").s(\"bell\"))")
  assert.deepEqual(r.wants.map(w => w.url), ['https://y.test/c.wav', 'https://y.test/b.mp3'])
  assert.deepEqual(r.lost, ['github:gone'])
})
test('share links carry where the samples are, and nothing odd gets in', () => {
  const wants: Want[] = [{ name: 'kalimba', url: 'https://x.test/k.mp3', kind: 'poly', root: 72 }, { name: 'loop', url: 'https://x.test/l.wav', kind: 'drum', root: 60, bars: 4 }]
  assert.deepEqual(unpack(wrap('kalimba[c3]', wants)), { code: 'kalimba[c3]', wants })
  assert.equal(wrap('kick[x]', []), 'kick[x]')
  assert.deepEqual(unpack('kick[x]'), { code: 'kick[x]', wants: [] })
  const bad = [['kick', 'https://a.b/', 'drum', 60], ['a b', 'https://a.b/', 'drum', 60], ['ok', 'javascript:1', 'drum', 60], ['ok', 'http://192.168.0.1/', 'drum', 60], ['ok', 'https://a.b/', 'gong', 60], ['ok', 'https://a.b/', 'drum', '60'], 7, null]
  assert.deepEqual(unpack(`x\0${JSON.stringify(bad)}`, n => n === 'kick').wants, [])
  assert.deepEqual(unpack('x\0{oops'), { code: 'x', wants: [] })
})
test('a chopped loop is one line', async () => {
  const src = 'samples("github:me")\n', whole = await port(`${src}s("loop/4").fit().chop(16)`)
  assert.match(whole.body, /^s_loop\[x.*\]\S*\.chop\(16\)$/)
  assert.deepEqual(whole.p.bar(5).notes.map(n => n.cut![0]), [0.25, 0.3125, 0.375, 0.4375])
  const back = await port(`${src}s("loop").loopAt(1).chop(8).rev().mask("<1 0 0 0 0 0 0 0>")`)
  assert.deepEqual(back.p.bar(8).notes.sort((a, b) => a.t - b.t).map(n => n.cut![0] * 8), [7, 6, 5, 4, 3, 2, 1, 0])
  assert.equal(back.p.bar(9).notes.length, 0)
  const both = await port(`${src}s("loop").loopAt(4).chop(16).jux(rev)`)
  assert.equal(both.body, 's_loop[x].slow(4).chop(16).pan(-0.8)\ns_loop[x].slow(4).chop(16).reverse.pan(0.8)')
  assert.deepEqual(both.notes, [])
})
