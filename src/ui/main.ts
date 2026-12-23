import './style.css'
import { redo, undo } from '@codemirror/commands'
import type { ChangeDesc } from '@codemirror/state'
import { HOLDS, type Hold } from '../audio/perform.ts'
import { render, wav } from '../audio/render.ts'
import { Engine } from '../audio/engine.ts'
import { Transport } from '../audio/transport.ts'
import { dice } from '../lang/dice.ts'
import { mouse, Program } from '../lang/run.ts'
import { FUNCS, KEYWORDS, MODS, SETTINGS, SOUNDS, VALUES, type Sound } from '../lang/words.ts'
import { SONGS } from '../songs.ts'
import { openPacks, pack, unpack, type Want } from '../samples.ts'
import { fromStrudel, looksLikeStrudel, type Imported } from '../strudel.ts'
import { surprise } from '../surprise.ts'
import { tidy } from '../tidy.ts'
import { createEditor, scanOf, setActive, setProblems, setScene, setTracks } from './editor.ts'
import { Jam, JAM_KEYS } from './jam.ts'
import { field, Stage, viewsOf } from './stage.ts'

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!
type Attrs = Record<string, string | boolean | ((e: Event) => void)>
function h(tag: string, attrs: Attrs = {}, ...kids: (Node | string | null)[]): HTMLElement {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') el.addEventListener(k, v)
    else if (typeof v === 'boolean') el.toggleAttribute(k, v)
    else el.setAttribute(k, v)
  }
  el.append(...kids.filter(x => x !== null))
  return el
}
const store = {
  get: (k: string) => { try { return localStorage.getItem(`stru.${k}`) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(`stru.${k}`, v) } catch { /* private window */ } },
}

// ───────── program and playback ─────────

const own: Record<string, Sound> = {}
const { samples } = Engine, metas = new Map<string, Meta>()
let sounds: Record<string, Sound> = { ...SOUNDS }
let program = new Program('')
const transport = new Transport(program)
/** How the text has changed since the program that is playing was compiled. */
let drift: ChangeDesc | null = null
let tested: Program = program
let timer = 0, complain = 0

function compile(now = false) {
  clearTimeout(timer)
  if (!now) { timer = window.setTimeout(() => compile(true), 40); return }
  const source = view.state.doc.toString()
  store.set('code', source)
  const next = new Program(source, sounds)
  tested = next
  clearTimeout(complain)
  if (next.problems.length) {
    // Half-typed code is normal. The last good version keeps playing, and
    // the message waits until you pause.
    complain = window.setTimeout(() => view.dispatch({ effects: setProblems.of(next.problems) }), 650)
    return
  }
  next.cues = program.cues.filter(c => next.ast.scenes.some(s => s.name === c.name))
  program = next
  drift = null
  transport.use(next)
  view.dispatch({ effects: [setProblems.of([]), setTracks.of({ tracks: next.tracks, movers: next.movers.map(m => m.src), views: viewsOf(next.tracks, next.bar(Math.floor(transport.position()))) })] })
  sceneMarks()
  where()
}

function sceneMarks() {
  const c = Math.floor(transport.position()), now = program.bar(c).scene, cue = program.cues.find(x => x.bar > c)
  view.dispatch({ effects: setScene.of({ now, next: cue?.name ?? '' }) })
}

function launch(name: string) {
  if (!program.ast.scenes.some(s => s.name === name)) return
  const c = Math.floor(transport.position())
  program.cue(name, transport.playing ? c + 1 : 0)
  if (!transport.playing) { transport.stop(); play() }
  sceneMarks()
}

function play() { transport.play(); document.body.classList.add('playing', 'played'); $('#play').setAttribute('aria-label', 'Stop'); tools() }
function stop() { if (jam.active) jam.stop(); transport.stop(); program.cues = []; document.body.classList.remove('playing'); $('#play').setAttribute('aria-label', 'Play'); sceneMarks(); tools(); where() }
const pause = () => { if (!transport.playing) play(); else { transport.stop(false); document.body.classList.remove('playing'); $('#play').setAttribute('aria-label', 'Play'); where() } }
const toggle = () => (transport.playing ? stop() : play())

function preview(name: string) {
  if (!transport.ctx) return
  const kind = sounds[name].kind, p = new Program(`chords = [Am7]\n${name}[${kind === 'drum' ? 'x...' : kind === 'slice' ? '1234' : kind === 'poly' ? 'x___' : '1__5'}]`, sounds)
  for (const n of p.bar(0).notes) window.setTimeout(() => transport.now({ ...n, track: '~preview', vel: n.vel * 0.8 }), n.t * 1500)
}

// ───────── the page ─────────

const mine = store.get('code'), link = await fromLink(), linked = link?.code ?? null
// Until its samples are here, a linked song knows their names and plays the rest.
for (const { name, ...meta } of link?.wants ?? []) { own[name] = about(meta); metas.set(name, meta) }
sounds = { ...SOUNDS, ...own }
const saved = linked ?? mine ?? SONGS[0].code
const view = createEditor($('#editor'), saved, { sounds: () => sounds, preview, toggle, stop, launch }, u => {
  if (u.docChanged) {
    drift = drift ? drift.composeDesc(u.changes) : u.changes.desc
    if (!u.transactions.some(t => t.isUserEvent('input.jam'))) compile()
  }
  if (u.selectionSet || u.docChanged) tools()
})
const jam = new Jam(view, transport, () => compile(true), () => tools())
const stage = new Stage($<HTMLCanvasElement>('#stage'), view, transport)
stage.map = p => (drift ? drift.mapPos(Math.min(p, drift.length)) : p)
stage.onActive = srcs => view.dispatch({ effects: setActive.of(srcs) })
stage.onBar = () => { where(); if (program.ast.scenes.length) sceneMarks() }

function where() {
  const c = Math.floor(transport.position()), b = program.bar(c), { scene, local } = program.where(c)
  $('#where').textContent = `${Math.round(b.tempo * 10) / 10} bpm, ${b.key.name.replace(/([A-G])b/, '$1♭').replace('#', '♯')}${transport.playing ? (scene ? `, ${scene.name} ${local + 1} of ${scene.bars}` : `, bar ${c + 1}`) : ''}`
  const chord = b.chords[0]?.chord ?? null, [l, k, hue] = field(chord, b.key.root, stage.dark)
  document.documentElement.style.setProperty('--field', `oklch(${l} ${k} ${hue})`)
}

$('#play').onclick = $('#cue').onclick = () => toggle()
// After a click the keyboard goes back to the music: space plays, 1 to 8 are effects.
addEventListener('click', e => { if (e.detail) (e.target as HTMLElement).closest?.<HTMLElement>('button:not(#panel *)')?.blur() })
$('#surprise').onclick = () => { replace(surprise()); say('A new song. Undo brings the old one back.') }
$('#tidy').onclick = () => {
  if (jam.active) jam.stop()
  const old = view.state.doc.toString()
  if (new Program(old, sounds).problems.length) return say('Fix the underlined part first, then tidy up.')
  const { code, saved } = tidy(old, sounds)
  if (code === old) return say('Nothing to tidy: this is as short as I can make it.')
  // Only the part that changed is replaced, so what is playing stays lit and the cursor stays close.
  let a = 0, z = 0
  while (old[a] === code[a]) a++
  while (z < Math.min(old.length, code.length) - a && old.at(-1 - z) === code.at(-1 - z)) z++
  view.dispatch({ changes: { from: a, to: old.length - z, insert: code.slice(a, code.length - z) }, userEvent: 'input.tidy' })
  compile(true)
  say(`Same music, ${Math.max(1, Math.round(saved * 100))}% less code. Undo brings the old text back.`)
}

/** Songs of yours that something else replaced, newest first. */
const kept = (): string[] => { try { return JSON.parse(store.get('kept') ?? '[]') } catch { return [] } }
function keep(code: string | null) {
  if (code?.trim() && !SONGS.some(s => s.code === code)) store.set('kept', JSON.stringify([code, ...kept().filter(c => c !== code)].slice(0, 12)))
}
/** What was last opened, so an untouched song isn't kept as if it were yours. */
let untouched = ''
const title = (code: string) => { const p = new Program(code, sounds); return `${p.bar(0).tempo} bpm, ${[...new Set(p.tracks.map(t => t.sound))].slice(0, 4).join(', ') || 'silence'}` }

function replace(code: string) {
  if (jam.active) jam.stop()
  const old = view.state.doc.toString()
  if (old !== untouched && old !== code) keep(old)
  untouched = code
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code }, selection: { anchor: 0 }, scrollIntoView: true, userEvent: 'input.open' })
  compile(true)
  program.cues = []
  if (transport.playing) { transport.stop(); transport.play() } else transport.stop()
  close()
}

// ───────── bottom left: whatever the cursor is on ─────────

let toolKey = ''
function tools() {
  if (typeof jam === 'undefined') return
  const el = $('#tools'), lit = jam.active ? null : jam.target(), name = lit?.name ?? ''
  const at = view.state.selection.main.head, line = view.state.doc.lineAt(at), roll = scanOf(view.state).dice.find(d => d.from >= line.from && d.to <= line.to)
  const key = jam.active ? `jam ${jam.name} ${jam.tuned}` : `${name}|${lit?.from}|${roll?.from}`
  if (key === toolKey) { if (jam.active) for (const b of el.querySelectorAll<HTMLElement>('.keys button')) b.classList.toggle('down', jam.isDown(b.dataset.key!)); return }
  toolKey = key
  el.replaceChildren()
  document.body.classList.toggle('jamming', jam.active)
  if (jam.active) {
    const keys = h('span', { class: 'keys' }, ...(jam.tuned ? JAM_KEYS : JAM_KEYS.slice(0, 4)).map((k, i) => h('button', {
      'data-key': k, 'aria-label': jam.tuned ? `Note ${i + 1}` : 'Hit',
      pointerdown: e => { e.preventDefault(); jam.press(k); const up = () => { jam.release(k); removeEventListener('pointerup', up) }; addEventListener('pointerup', up) },
    }, jam.tuned ? String(i + 1) : 'x', h('small', {}, k))))
    el.append(h('b', {}, jam.name), h('span', {}, jam.tuned ? 'Play along on these keys. One row up or down is an octave.' : 'Tap any letter in time. Shift is louder.'), keys,
      h('button', { click: () => jam.double() }, 'Double length'), h('button', { click: () => jam.clear() }, 'Clear'), h('button', { class: 'main', click: () => jam.stop() }, 'Done'))
    return
  }
  if (roll) {
    el.append(h('b', {}, 'dice'), h('button', { click: () => { if (roll.seed) view.dispatch({ changes: { from: roll.seed[0], to: roll.seed[1], insert: String(1 + Math.floor(Math.random() * 999)) } }) } }, 'Roll again'), h('button', { title: 'Turn the dice into steps you can edit', click: () => writeOut(roll.from) }, 'Write out the steps'))
    return
  }
  if (lit) {
    const kind = sounds[name]?.kind
    el.append(h('b', {}, name), h('button', { class: 'main', title: 'Play it with your keyboard', click: () => { jam.start(); if (transport.playing) document.body.classList.add('playing', 'played') } }, 'Jam'),
      h('button', { title: 'Write new steps', click: () => { const l = jam.target(); if (l) view.dispatch({ changes: { from: l.from + 1, to: l.to - 1, insert: dice(Math.floor(Math.random() * 1e6), sounds[name] ? name : 'lead', kind ?? 'mono') }, userEvent: 'input.roll' }) } }, 'Roll new steps'))
    if (kind) el.append(h('button', { click: () => { transport.open(); preview(name) } }, 'Hear it'))
    return
  }
  el.append(h('span', { class: 'hint' }, 'Click steps, drag numbers and notes. While it plays, hold a button on the right.'))
}

/** bass(dice(7)) → bass[1..5…] */
function writeOut(at: number) {
  const text = view.state.doc.toString(), m = /([A-Za-z_]\w*)\(\s*dice\(\s*(\d*)\s*(?:,\s*([\d.]+)\s*)?\)\s*\)/g
  for (const x of text.matchAll(m)) if (x.index <= at && at <= x.index + x[0].length) {
    const known = sounds[x[1]]
    view.dispatch({ changes: { from: x.index, to: x.index + x[0].length, insert: `${x[1]}[${dice(Number(x[2] || 1), known ? x[1] : 'lead', known?.kind ?? 'mono', Number(x[3] || 0.5))}]` } })
    return
  }
  say('This dice isn’t directly inside a sound, so there’s nothing to write out.')
}

// ───────── bottom right: effects to hold ─────────

const holdButtons = new Map<Hold, HTMLElement>()
function hold(id: Hold, on: boolean) {
  if (on) transport.open()
  if (!transport.ctx) return
  transport.performer.set(id, on, transport.seconds)
  holdButtons.get(id)!.classList.toggle('down', on)
}
HOLDS.forEach((x, i) => {
  const b = h('button', { title: `${x.about} (hold ${i + 1} when you’re not typing)`, pointerdown: e => { e.preventDefault(); b.setPointerCapture((e as PointerEvent).pointerId); hold(x.id, true) }, pointerup: () => hold(x.id, false), pointercancel: () => hold(x.id, false),
    keydown: e => { if ((e as KeyboardEvent).key === ' ' || (e as KeyboardEvent).key === 'Enter') { e.preventDefault(); hold(x.id, true) } }, keyup: () => hold(x.id, false), blur: () => hold(x.id, false) }, h('kbd', {}, String(i + 1)), x.label)
  holdButtons.set(x.id, b)
  $('#holds').append(b)
})

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(TEXTAREA|INPUT)$/.test(t.tagName) && (t as HTMLInputElement).type !== 'range')
let keyed = false
addEventListener('pointerdown', () => { keyed = false }, true)
addEventListener('mousedown', e => {
  // Clicking the stage leaves the text, so plain keys can play. (Browsers would put the caret back.)
  if (e.target instanceof HTMLElement && !e.target.closest('.cm-editor, .cm-tooltip, #panel, footer, header, #toast, button')) { e.preventDefault(); view.contentDOM.blur() }
})
addEventListener('keydown', () => { keyed = true }, true)
addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.defaultPrevented) { e.preventDefault(); toggle(); return }
  if (e.key === 'Escape' && !e.defaultPrevented) {
    if (jam.active) jam.stop()
    else if (!$('#panel').hidden) close()
    // Escape leaves the text, so plain keys can play.
    else if (typing(e.target)) (e.target as HTMLElement).blur()
    return
  }
  // Undo works from anywhere, not just inside the text.
  if (!typing(e.target) && (e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) { e.preventDefault(); if (jam.active) jam.stop(); (e.shiftKey || e.key.toLowerCase() === 'y' ? redo : undo)(view); return }
  if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
  if (jam.active) {
    if (e.key === 'Backspace') { e.preventDefault(); jam.clear() }
    else if (e.key === 'Enter') { e.preventDefault(); jam.stop() }
    else if (jam.symbol(e.key, e.shiftKey)) { e.preventDefault(); if (!e.repeat) jam.press(e.key.toLowerCase(), e.shiftKey) }
    else if (/^[1-8]$/.test(e.key)) { if (!e.repeat) hold(HOLDS[Number(e.key) - 1].id, true) }
    return
  }
  if (/^[1-8]$/.test(e.key)) { if (!e.repeat) hold(HOLDS[Number(e.key) - 1].id, true) }
  else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); if (e.shiftKey) pause(); else toggle() }
})
addEventListener('keyup', e => {
  if (/^[1-8]$/.test(e.key)) hold(HOLDS[Number(e.key) - 1].id, false)
  if (jam.active) jam.release(e.key.toLowerCase())
})
addEventListener('blur', () => { for (const x of HOLDS) if (transport.ctx) hold(x.id, false) })
addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth; mouse.y = 1 - e.clientY / innerHeight })

// ───────── panels ─────────

const panel = $('#panel')
let opened: HTMLElement | null = null, byKey = false
function close() { if (panel.hidden) return; panel.hidden = true; opened?.setAttribute('aria-expanded', 'false'); if (byKey) opened?.focus(); opened = null }
const PANELS: Record<string, () => (Node | string)[]> = { songs, words, sounds: soundsPanel, import: importPanel, save }
for (const b of document.querySelectorAll<HTMLElement>('[data-panel]')) {
  b.setAttribute('aria-expanded', 'false')
  b.onclick = () => { const again = opened === b; close(); if (!again) show(b.dataset.panel!, b) }
}
function show(name: string, from: HTMLElement | null = document.querySelector(`[data-panel=${name}]`)) {
  panel.replaceChildren(h('button', { class: 'close', click: close }, 'Close'), ...PANELS[name]())
  panel.classList.toggle('short', name !== 'words')
  panel.hidden = false
  panel.scrollTop = 0
  from?.setAttribute('aria-expanded', 'true')
  opened = from
  byKey = keyed
  if (keyed) panel.focus()
}

function songs() {
  return [h('h2', {}, 'Songs'), h('p', {}, 'Opening one replaces your code. Undo brings it back.'),
    ...(kept().length ? [h('h3', {}, 'Yours, from before'), ...kept().map(code => h('button', { class: 'song', click: () => replace(code) }, h('b', {}, title(code)), ((n: number) => (n === 1 ? '1 line' : `${n} lines`))(code.trim().split('\n').length))), h('h3', {}, 'Ready made')] : []),
    ...SONGS.map(s => h('button', { class: 'song', click: () => { replace(s.code); if (!transport.playing) play() } }, h('b', {}, s.name), s.about))]
}

const STEP_HELP: [string, string][] = [
  ['x X o', 'A hit, an accent, a ghost note. On keys and pads, x is the whole chord.'], ['.', 'A rest.'], ['1 to 9', 'Notes. 1 is the root, and 1 3 5 always belong to the chord.'], ["5' 5,", 'The same note an octave up or down.'], ['3b 4#', 'Flat and sharp.'], ['_', 'Hold the note before.'],
  ['|', 'The next bar.'], ['% %3', 'The same bar again, or 3 more times.'], ['[13]', 'Two steps in the space of one.'], ['<135>', 'Take turns, one each bar.'], ['{135}', 'Pick one at random.'], ['1+3+5', 'Together.'], ['x*3 x/4', 'Three times as fast. Once every four bars.'], ['x? x?20%', 'Maybe.'], ['5!', 'Accent.'],
  ['3of8', 'Spread 3 hits evenly over 8 steps.'], ['1-8', 'A run.'], ['c4 eb3', 'Exact notes, if you prefer. Without the number, c d e f g a b sit in the sound’s own octave.'], ['Am7 F', 'Chords. @ is whichever chord is playing.'],
]
const KEYS: [string, string][] = [
  ['Ctrl Enter', 'Play or stop.'], ['Esc', 'Leave the text, so plain keys work: Space plays or stops, Shift Space pauses, 1 to 8 are effects to hold.'],
  ['Shift click', 'On a step, make it loud. On a dot in the margin, solo that line.'], ['Drag', 'A number sideways, or a note up and down (off the bottom clears it). Across drum steps, it paints them.'], ['Alt ↑ ↓', 'Change the number or note under the cursor.'], ['Alt M, Alt S', 'Mute or solo the line you’re on.'], ['Ctrl /', 'Turn a line into a comment, or back.'],
]
function words() {
  const list = h('div'), rows: { el: HTMLElement; text: string }[] = []
  const section = (title: string, items: [string, string, string, (() => void)?][]) => {
    const kids = items.map(([w, about, eg, run]) => {
      const el = h(run ? 'button' : 'div', { class: run ? 'word can' : 'word', ...(run ? { click: run } : {}) }, h('code', {}, w), h('span', {}, about.replace(/`/g, ''), eg ? h('span', {}, h('code', {}, eg)) : null))
      rows.push({ el, text: `${w} ${about} ${eg}`.toLowerCase() })
      return el
    })
    list.append(h('section', {}, h('h3', {}, title), ...kids))
  }
  const from = (g: Record<string, { about: string; eg: string }>, keys = Object.keys(g)): [string, string, string][] => keys.map(k => [k, g[k].about, g[k].eg])
  section('Inside [ ], one character is one step', STEP_HELP.map(([a, b]) => [a, b, '']))
  section('Sounds (click to hear)', Object.entries(sounds).map(([k, s]) => [k, s.about, '', () => { transport.open(); preview(k) }]))
  const groups: [string, string][] = [['tone', 'Change the tone'], ['space', 'Loudness and space'], ['time', 'Change the timing'], ['pitch', 'Change the notes'], ['chance', 'Leave it to chance'], ['see', 'See it'], ['track', 'Tracks']]
  for (const [g, title] of groups) section(title, from(MODS, Object.keys(MODS).filter(k => MODS[k].group === g)))
  section('Settings', from(SETTINGS))
  section('Things to ask', from(VALUES))
  section('Functions', from(FUNCS))
  section('Structure', from(KEYWORDS))
  section('Keys', KEYS.map(([a, b]) => [a, b, '']))
  const find = h('input', { type: 'text', placeholder: 'Find a word', 'aria-label': 'Find a word', input: () => {
    const q = (find as HTMLInputElement).value.trim().toLowerCase()
    for (const r of rows) r.el.hidden = !!q && !r.text.includes(q)
    for (const s of list.children) (s as HTMLElement).hidden = ![...s.querySelectorAll<HTMLElement>('.word')].some(w => !w.hidden)
  } })
  return [h('h2', {}, 'Every word there is'), h('p', {}, 'Your program runs once per bar, from top to bottom. Every sound it reaches gets played. There are no strings, and semicolons are optional.'), find, list]
}

function importPanel() {
  const box = h('textarea', { placeholder: '$: s("bd*4, [~ cp]*2, hh*8")\n$: note("<c2 eb2 f2 g2>*4").s("sawtooth").lpf(600)', 'aria-label': 'Strudel code', spellcheck: 'false' }) as HTMLTextAreaElement
  const out = h('div'), button = h('button', { class: 'do', click: () => void go() }, 'Convert')
  const go = async () => {
    button.setAttribute('disabled', '')
    const r = await convert(box.value, t => out.replaceChildren(h('p', { role: 'status' }, t)))
    button.removeAttribute('disabled')
    // Closed while it was loading: they've moved on, so leave their code alone.
    if (!box.isConnected) return
    if (!r.code) { out.replaceChildren(h('p', {}, box.value.trim() ? 'I couldn’t find anything that plays in there. Paste the whole Strudel program, including the $: lines.' : 'Paste some Strudel code first.')); return }
    const { notes } = r
    replace(r.code)
    if (!notes.length) { say('Converted. Undo brings your old code back.'); return }
    show('import')
    panel.append(h('h3', {}, 'Converted, except for'), h('ul', {}, ...notes.map(n => h('li', {}, n))), h('p', {}, 'The rest is in the editor. Undo brings your old code back.'))
  }
  return [h('h2', {}, 'Import from Strudel'), h('p', {}, 'Paste a Strudel program to get it in this language. It replaces your code, and anything without an equivalent is listed. If it links to samples, the ones it plays are downloaded.'), box, button, out]
}

function save() {
  const bars = h('input', { type: 'number', min: '1', max: '256', value: String(program.songBars), id: 'bars', change: () => { bars.value = String(length()) } }) as HTMLInputElement
  const length = () => Math.min(256, Math.max(1, Math.round(Number(bars.value)) || 16))
  const link = h('button', { class: 'do', click: async () => {
    const url = await toLink()
    try { await navigator.clipboard.writeText(url); const mineOnly = usedSounds().filter(n => !metas.get(n)?.url); say(mineOnly.length ? `Link copied. Your own recordings aren’t in it: ${mineOnly.join(', ')}.` : 'Link copied. The whole song is inside it.') } catch { link.replaceWith(h('input', { type: 'text', value: url, 'aria-label': 'Link' })) }
  } }, 'Copy link')
  const go = h('button', { class: 'do', click: async () => {
    const n = length(), b = go as HTMLButtonElement
    b.disabled = true
    try {
      const audio = await render(program, n, samples, 44100, p => { b.textContent = `Rendering, ${Math.round(p * 100)}%` })
      const a = h('a', { href: URL.createObjectURL(wav(audio)), download: 'stru.wav' }) as HTMLAnchorElement
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60000)
      say('Saved stru.wav')
    } catch (e) { say(`Couldn’t render: ${(e as Error).message}`) }
    b.disabled = false
    b.textContent = 'Save WAV'
  } }, 'Save WAV')
  return [h('h2', {}, 'Share'), h('p', {}, 'The link holds the code itself, so nothing is uploaded. Your own recorded sounds don’t travel with it.'), link,
    h('h3', {}, 'Save as audio'), h('label', { for: 'bars' }, 'Bars '), bars, h('div', {}, go)]
}

// ───────── your own sounds ─────────

function soundsPanel() {
  const fromSongs = Object.keys(own).filter(n => metas.get(n)?.url), list = Object.keys(own).filter(n => !metas.get(n)?.url)
  const file = h('input', { type: 'file', accept: 'audio/*', multiple: true, hidden: true, change: () => void addFiles([...((file as HTMLInputElement).files ?? [])]) })
  let recorder: MediaRecorder | null = null
  const rec = h('button', { class: 'do', click: async () => {
    if (recorder) { recorder.stop(); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }), parts: Blob[] = []
      recorder = new MediaRecorder(stream)
      recorder.ondataavailable = e => parts.push(e.data)
      recorder.onstop = async () => { stream.getTracks().forEach(t => t.stop()); recorder = null; rec.textContent = 'Record'; await addSound(freeName('me'), await new Blob(parts).arrayBuffer(), true) }
      recorder.start()
      rec.textContent = 'Stop recording'
    } catch { say('No microphone. Allow it in your browser’s site settings, or drop a file instead.') }
  } }, 'Record')
  return [h('h2', {}, 'Your sounds'), h('p', {}, 'Drop audio files anywhere on the page. A short one becomes a hit you can tune with numbers. A long one is cut into 8 slices, played with 1 to 8.'),
    h('button', { class: 'do', click: () => file.click() }, 'Choose files'), rec, file,
    ...(fromSongs.length ? [h('h3', {}, 'From Strudel songs'), h('p', {}, `${fromSongs.length} ${fromSongs.length === 1 ? 'sample' : 'samples'}: ${fromSongs.join(', ')}. Songs that use them need them.`), h('button', { class: 'do', click: () => void tidyUp(fromSongs) }, 'Delete the ones this song doesn’t use')] : []),
    ...(list.length ? [h('h3', {}, 'On this computer'), ...list.map(k => h('div', { class: 'word' }, h('code', {}, k), h('span', {}, h('button', { click: () => { transport.open(); preview(k) } }, 'Hear it'), '  ', h('button', { click: () => { void forget(k) } }, 'Delete'))))] : [])]
}

const freeName = (base: string) => {
  let name = base.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[_\d]+|_+$/g, '').slice(0, 18)
  // Names made of step characters would be misread inside [ ].
  if (name.length < 2 || /^[xo]+$|^[a-g]b?\d?$/.test(name)) name = `my_${name || 'sound'}`
  let n = name
  for (let i = 2; sounds[n] || MODS[n] || FUNCS[n] || KEYWORDS[n] || VALUES[n] || SETTINGS[n]; i++) n = `${name}${i}`
  return n
}
/** What is kept about a sound besides the audio. Sounds you add yourself have none of it. */
type Meta = Partial<Omit<Want, 'name'>>
function about(meta: Meta, kind = meta.kind ?? 'drum'): Sound {
  return { kind, centre: kind === 'poly' ? 48 : 60, about: meta.url ? 'A sample from a Strudel song.' : kind === 'slice' ? 'Your recording, in 8 slices.' : 'Your sound.' }
}
const same = (a: Meta, b: Meta) => a.url === b.url && a.kind === b.kind && a.root === b.root && a.bars === b.bars
type Fetched = { data: ArrayBuffer; buffer: AudioBuffer }
const fetched = async (url: string) => { const r = await fetch(url, { signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error(url); return r }
/** Download recordings, a few at a time. null for the ones that won't load. */
async function download(urls: string[], files: Map<string, Fetched | null>, tell: (s: string) => void) {
  const ctx = new OfflineAudioContext(1, 1, 44100), left = [...new Set(urls)].filter(u => !files.has(u))
  let done = 0
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let u = left.shift(); u; u = left.shift()) {
      try { const data = await (await fetched(u)).arrayBuffer(); files.set(u, { data, buffer: await ctx.decodeAudioData(data.slice(0)) }) } catch { files.set(u, null) }
      tell(`Getting the samples, ${++done} so far…`)
    }
  }))
}
/** Keep a downloaded recording, and make it playable. */
function adopt({ name, ...meta }: Want, { data, buffer }: Fetched) {
  if (!samples.has(name)) void db('readwrite', s => s.put({ data, meta }, name))
  register(name, buffer, meta)
}
/** Fetch the samples a shared song came with. */
async function bring(wants: Want[]) {
  const files = new Map<string, Fetched | null>(), need: Want[] = []
  for (const w of wants) {
    const { name, ...meta } = w
    if (!samples.has(name)) { need.push(w); continue }
    if (same(metas.get(name) ?? {}, meta)) continue
    // You already have something else by this name, so theirs gets another one.
    const to = Object.keys(own).find(n => samples.has(n) && same(metas.get(n) ?? {}, meta)) ?? freeName(name), text = view.state.doc.toString()
    const changes = [...text.matchAll(new RegExp(`\\b${name}\\b`, 'g'))].map(m => ({ from: m.index, to: m.index + name.length, insert: to }))
    own[to] ??= about(meta)
    sounds = { ...SOUNDS, ...own }
    const clean = text === untouched
    view.dispatch({ changes })
    if (clean) untouched = view.state.doc.toString()
    if (!samples.has(to)) need.push({ ...w, name: to })
  }
  if (need.length) {
    say('Getting this song’s samples…')
    await download(need.map(w => w.url), files, () => {})
    const lost = need.filter(w => !files.get(w.url))
    for (const w of need) { const f = files.get(w.url); if (f) adopt(w, f) }
    say(lost.length ? `These samples couldn’t be loaded, so they stay silent: ${lost.slice(0, 5).map(w => w.name).join(', ')}${lost.length > 5 ? ` and ${lost.length - 5} more` : ''}.` : 'The song’s samples are here.')
  }
  compile(true)
}
function register(name: string, buffer: AudioBuffer, meta: Meta = {}) {
  const kind = meta.kind ?? (buffer.duration > 1.6 ? 'slice' : 'drum')
  samples.set(name, { buffer, root: meta.root ?? 60, bars: meta.bars })
  own[name] = about(meta, kind)
  metas.set(name, meta)
  sounds = { ...SOUNDS, ...own }
}
async function addSound(name: string, data: ArrayBuffer, insert: boolean) {
  const ctx = transport.open(), copy = data.slice(0)
  let buffer: AudioBuffer
  try { buffer = await ctx.decodeAudioData(data) } catch { say('That file isn’t audio this browser can read. Try WAV or MP3.'); return }
  register(name, trim(buffer))
  void db('readwrite', s => s.put({ data: copy }, name))
  if (insert) {
    const end = view.state.doc.length, gap = view.state.sliceDoc(end - 1) === '\n' ? '' : '\n'
    view.dispatch({ changes: { from: end, insert: `${gap}${name}[${own[name].kind === 'slice' ? '1.2.3.4.5.6.7.8.' : 'x.....x...x.....'}]\n` }, scrollIntoView: true, selection: { anchor: end + gap.length + name.length + 1 } })
  }
  compile(true)
  say(`Added “${name}”`)
  if (opened?.dataset.panel === 'sounds') show('sounds', opened)
}
/** Cut the silence off the front, so hits land on the beat. */
function trim(b: AudioBuffer): AudioBuffer {
  const x = b.getChannelData(0)
  let i = 0
  while (i < x.length && Math.abs(x[i]) < 0.012) i++
  i = Math.max(0, i - 60)
  if (i < 200 || i > x.length * 0.9) return b
  const out = new AudioBuffer({ length: b.length - i, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate })
  for (let c = 0; c < b.numberOfChannels; c++) out.copyToChannel(b.getChannelData(c).subarray(i), c)
  return out
}
async function forget(name: string) {
  const data = await db('readonly', s => s.get(name)) as Kept | ArrayBuffer | null, buffer = samples.get(name)?.buffer, meta = metas.get(name)
  delete own[name]; samples.delete(name)
  sounds = { ...SOUNDS, ...own }
  await db('readwrite', s => s.delete(name))
  compile(true)
  show('sounds', opened)
  if (data && buffer) say(`Deleted “${name}”.`, 'Bring it back', () => { register(name, buffer, meta); void db('readwrite', s => s.put(data, name)); compile(true); if (opened?.dataset.panel === 'sounds') show('sounds', opened) })
}
async function tidyUp(names: string[]) {
  const used = new Set(program.tracks.map(t => t.sound)), code = view.state.doc.toString(), gone = names.filter(n => !used.has(n) && !new RegExp(`\\b${n}\\b`).test(code))
  for (const n of gone) { delete own[n]; samples.delete(n); await db('readwrite', s => s.delete(n)) }
  sounds = { ...SOUNDS, ...own }
  compile(true)
  show('sounds', opened)
  say(gone.length ? `Deleted ${gone.length}. Importing the song again brings its samples back.` : 'This song uses all of them.')
}
function db<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return new Promise(done => {
    try {
      const open = indexedDB.open('stru', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('sounds')
      open.onerror = () => done(null)
      open.onsuccess = () => { const r = f(open.result.transaction('sounds', mode).objectStore('sounds')); r.onsuccess = () => done(r.result); r.onerror = () => done(null) }
    } catch { done(null) }
  })
}
type Kept = { data: ArrayBuffer; meta?: Meta }
async function restore() {
  const names = (await db('readonly', s => s.getAllKeys())) as string[] | null
  if (!names?.length) return
  const ctx = new OfflineAudioContext(1, 1, 44100)
  for (const n of names) {
    const got = await db('readonly', s => s.get(n)) as Kept | ArrayBuffer | null
    // Sounds saved before there was anything else to remember are bare audio.
    const { data, meta }: Kept = got instanceof ArrayBuffer ? { data: got } : got ?? { data: new ArrayBuffer(0) }
    if (data.byteLength) try { const b = await ctx.decodeAudioData(data); register(n, meta ? b : trim(b), meta) } catch { /* no longer readable */ }
  }
  compile(true)
}
const addFiles = async (files: File[]) => { for (const f of files) await addSound(freeName(f.name.replace(/\.\w+$/, '')), await f.arrayBuffer(), true) }
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); document.body.classList.add('drop') } })
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop') })
addEventListener('drop', e => { document.body.classList.remove('drop'); if (e.dataTransfer?.files.length) { e.preventDefault(); void addFiles([...e.dataTransfer.files]) } })

// Pasting Strudel straight into the editor offers to translate it.
addEventListener('paste', e => {
  const text = e.clipboardData?.getData('text') ?? ''
  if ((e.target as HTMLElement).closest?.('.cm-editor') && looksLikeStrudel(text)) say('That looks like Strudel.', 'Convert it', () => void (async () => {
    const before = view.state.doc, r = await convert(text, say)
    if (!r.code) { say('I couldn’t find anything that plays in there.'); return }
    if (before !== view.state.doc) { say('You kept writing, so nothing was replaced. Import will convert it.'); return }
    replace(r.code)
    say(r.notes.length ? `Converted, without: ${r.notes.slice(0, 4).join(', ')}` : 'Converted.')
  })())
}, true)

/** Strudel → stru, fetching whatever recordings it links to and really plays. */
async function convert(text: string, tell: (s: string) => void): Promise<Imported> {
  const first = fromStrudel(text)
  if (!first.sources.length) return first
  tell('Finding the samples…')
  const { bank, lost } = await openPacks(first.sources, async url => (await fetched(url)).json())
  const files = new Map<string, Fetched | null>(), names = new Map<string, string>()
  const idOf = new Map<string, string>()
  const name = (id: string, want: Omit<Want, 'name'>) => {
    idOf.set(want.url, id)
    const key = JSON.stringify(want), had = names.get(key) ?? Object.keys(own).find(n => same(metas.get(n) ?? {}, want))
    if (had) return had
    const base = id.replace(/:0$/, ''), taken = new Set(names.values())
    let n = freeName(base)
    for (let i = 2; taken.has(n); i++) n = freeName(`${base.slice(0, 15)}_${i}`)
    names.set(key, n)
    return n
  }
  const missing: string[] = []
  let settled = false
  // A sample that won't load is taken out of the bank, and the nearest built-in sound steps in.
  for (;;) {
    const r = fromStrudel(text, { bank, name })
    await download(r.wants.map(w => w.url), files, tell)
    const bad = r.wants.filter(w => !files.get(w.url))
    if (!bad.length) {
      // Once more, so what is really used gets first pick of the names.
      if (!settled) { settled = true; names.clear(); for (const { name: _, ...want } of r.wants) name(idOf.get(want.url) ?? 'sample', want); continue }
      for (const w of r.wants) adopt(w, files.get(w.url)!)
      return { ...r, notes: [...lost.map(l => `the samples at ${l} (couldn’t be read)`), ...missing.map(m => `the sample “${m}” (couldn’t be loaded)`), ...r.notes] }
    }
    for (const w of bad) for (const [k, v] of bank) if ((Array.isArray(v) ? v : Object.values(v).flat()).includes(w.url)) { bank.delete(k); missing.push(k) }
  }
}

// ───────── links, lights, messages ─────────

async function pipe(data: Uint8Array<ArrayBuffer>, s: CompressionStream | DecompressionStream) { return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(s)).arrayBuffer()) }
/** The samples and recordings this song uses. */
const usedSounds = () => { const code = view.state.doc.toString(); return Object.keys(own).filter(n => program.tracks.some(t => t.sound === n) || new RegExp(`\\b${n}\\b`).test(code)) }
async function toLink() {
  const wants = usedSounds().flatMap((name): Want[] => { const m = metas.get(name); return m?.url && m.kind ? [{ name, url: m.url, kind: m.kind, root: m.root ?? 60, bars: m.bars }] : [] })
  const z = await pipe(new TextEncoder().encode(pack(view.state.doc.toString(), wants)) as Uint8Array<ArrayBuffer>, new CompressionStream('deflate-raw'))
  return `${location.href.split('#')[0]}#${btoa(String.fromCharCode(...z)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
}
async function fromLink(): Promise<{ code: string; wants: Want[] } | null> {
  const code = location.hash.slice(1)
  if (code.length < 8) return null
  try {
    const raw = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
    history.replaceState(null, '', location.pathname + location.search)
    return unpack(new TextDecoder().decode(await pipe(raw, new DecompressionStream('deflate-raw'))), n => !!(SOUNDS[n] || MODS[n] || FUNCS[n] || KEYWORDS[n] || SETTINGS[n] || VALUES[n]))
  } catch { return null }
}

function lights(dark: boolean) {
  stage.dark = dark
  document.documentElement.classList.toggle('dark', dark)
  $('#lights').setAttribute('aria-pressed', String(!dark))
  store.set('dark', dark ? '1' : '')
  where()
}
$('#lights').onclick = () => lights(!stage.dark)

let toastTimer = 0
function say(text: string, action?: string, run?: () => void) {
  const t = $('#toast')
  t.replaceChildren(text, ...(action ? [' ', h('button', { style: 'text-decoration: underline; font-weight: 800', click: () => { t.hidden = true; run!() } }, action)] : []))
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { t.hidden = true }, action ? 9000 : 3800)
}

lights(store.get('dark') === '1')
compile(true)
if (linked) untouched = linked
if (linked && mine && linked !== mine && !SONGS.some(s => s.code === mine)) {
  keep(mine)
  say('You opened somebody’s song. Yours is in Songs.', 'Back to mine', () => replace(mine))
}
tools()
void restore().then(() => { if (link?.wants.length) return bring(link.wants) })
if (import.meta.env.DEV) Object.assign(window, { stru: { view, transport, jam, compile, get program() { return program }, get tested() { return tested } } })
