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
import { GUIDE, STEP_HELP, TRY, trySound, whole, type Chapter } from '../guide.ts'
import { SONGS } from '../songs.ts'
import { midiFile } from '../midi.ts'
import { openPacks, pack, unpack, type Want } from '../samples.ts'
import { fromStrudel, looksLikeStrudel, strudelSource, type Imported } from '../strudel.ts'
import { surprise } from '../surprise.ts'
import { tidy } from '../tidy.ts'
import { folded, lineAt, named, toNumbers, unfold } from '../unfold.ts'
import { CLASSIC, field, hue, LIMITS, PRESETS, readColours, type Colours, writeColours } from '../lang/colours.ts'
import { createEditor, reroll, scanOf, setActive, setProblems, setScene, setTracks } from './editor.ts'
import { Jam, JAM_KEYS } from './jam.ts'
import { scan } from './scan.ts'
import { Stage, viewsOf } from './stage.ts'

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
  tools()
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

const mine = store.get('code'), opening = await fromLink(), link = opening === 'broken' ? null : opening, linked = link?.code ?? null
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
let midiOn = false
const jam = new Jam(view, transport, () => compile(true), () => tools())
const stage = new Stage($<HTMLCanvasElement>('#stage'), view, transport)
stage.map = p => (drift ? drift.mapPos(Math.min(p, drift.length)) : p)
stage.onActive = srcs => view.dispatch({ effects: setActive.of(srcs) })
stage.onBar = () => { where(); if (program.ast.scenes.length) sceneMarks() }

function where() {
  const c = Math.floor(transport.position()), b = program.bar(c), { scene, local } = program.where(c)
  $('#where').textContent = `${Math.round(b.tempo * 10) / 10} bpm, ${b.key.name.replace(/([A-G])b/, '$1♭').replace('#', '♯')}${transport.playing ? (scene ? `, ${scene.name} ${local + 1} of ${scene.bars}` : `, bar ${c + 1}`) : ''}`
  const chord = b.chords[0]?.chord ?? null, [l, k, hue] = field(chord, b.key.root, stage.dark, b.colours ?? stage.colours)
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
  swap(code)
  say(`Same music, ${Math.max(1, Math.round(saved * 100))}% less code. Undo brings the old text back.`)
}

/** Songs of yours that something else replaced, newest first. */
const kept = (): string[] => { try { return JSON.parse(store.get('kept') ?? '[]') } catch { return [] } }
function keep(code: string | null) {
  if (code?.trim() && !SONGS.some(s => s.code === code)) store.set('kept', JSON.stringify([code, ...kept().filter(c => c !== code)].slice(0, 40)))
}
/** What was last opened, so an untouched song isn't kept as if it were yours. */
let untouched = ''
/** A short comment on the first line is the song's name. */
const nameOf = (code: string) => { const m = /^\s*\/\/\s*(.{1,40}?)\s*$/m.exec(code.trimStart().split('\n')[0]); return m?.[1] ?? SONGS.find(s => s.code === code)?.name ?? null }
const title = (code: string, named = true) => { const name = named && nameOf(code); if (name) return name; const p = new Program(code, sounds); return `${p.bar(0).tempo} bpm, ${[...new Set(p.tracks.map(t => t.sound))].slice(0, 4).join(', ') || 'silence'}` }

function replace(code: string, stay = false) {
  if (jam.active) jam.stop()
  const old = view.state.doc.toString()
  if (old !== untouched && old !== code) keep(old)
  untouched = code
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code }, selection: { anchor: 0 }, scrollIntoView: true, userEvent: 'input.open' })
  compile(true)
  program.cues = []
  if (transport.playing) { transport.stop(); transport.play() } else transport.stop()
  before = null
  if (!stay) close()
}

// ───────── bottom left: whatever the cursor is on ─────────

let toolKey = '', offering = ''
function tools() {
  if (typeof jam === 'undefined') return
  const el = $('#tools'), lit = jam.active ? null : jam.target(), name = lit?.name ?? ''
  const at = view.state.selection.main.head, line = view.state.doc.lineAt(at), roll = scanOf(view.state).dice.find(d => d.from >= line.from && d.to <= line.to)
  const offers = jam.active ? '' : offered(at)
  const key = jam.active ? `jam ${jam.name} ${jam.tuned} ${midiOn}` : `${name}|${lit?.from}|${roll?.from} ${roll?.what}|${offers}`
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
      ...(midiOn || !('requestMIDIAccess' in navigator) ? [] : [h('button', { title: 'Play on a keyboard that’s plugged in', click: () => void useMidi() }, 'Use a MIDI keyboard')]),
      h('button', { click: () => jam.double() }, 'Double length'), h('button', { click: () => jam.clear() }, 'Clear'), h('button', { class: 'main', click: () => jam.stop() }, 'Done'))
    return
  }
  const more = () => {
    if (offers.includes('o')) el.append(h('button', { title: 'Every step of this line in full, so you can change any of them', click: () => {
      const r = unfold(view.state.doc.toString(), view.state.selection.main.head, sounds)
      if ('why' in r) return say(r.why)
      swap(r.code)
      say('Written out. It sounds the same, and every step is there to change.')
    } }, 'Write it out'))
    if (offers.includes('n')) el.append(h('button', { title: 'Swap note names for numbers that belong to the key', click: () => {
      const r = toNumbers(view.state.doc.toString(), view.state.selection.main.head, sounds)
      if ('why' in r) return say(r.why)
      swap(r.code)
      say(r.chords ? 'Same notes, as numbers. Take away .stay and they follow the chords.' : `Same notes, as numbers in ${r.key}. Change the key and they move with it.`)
    } }, 'Turn into numbers'))
  }
  if (roll) {
    el.append(h('b', {}, roll.what === 'dice' ? 'dice' : 'shuffle'), h('button', { click: () => again(roll.from) }, roll.what === 'dice' ? 'Roll again' : 'Try another order'))
    if (roll.what === 'dice') { el.append(h('button', { title: 'Turn the dice into steps you can edit', click: () => writeOut(roll.from) }, 'Write out the steps')); return }
    more()
    return
  }
  if (lit) {
    const kind = sounds[name]?.kind
    el.append(h('b', {}, name), h('button', { class: 'main', title: 'Play it with your keyboard', click: () => { jam.start(); if (transport.playing) document.body.classList.add('playing', 'played') } }, 'Jam'),
      h('button', { title: 'Write new steps', click: () => { const l = jam.target(); if (l) view.dispatch({ changes: { from: l.from + 1, to: l.to - 1, insert: dice(Math.floor(Math.random() * 1e6), sounds[name] ? name : 'lead', kind ?? 'mono') }, userEvent: 'input.roll' }) } }, 'Roll new steps'))
    if (kind) el.append(h('button', { click: () => { transport.open(); preview(name) } }, 'Hear it'))
    more()
    return
  }
  if (offers) { more(); return }
  el.append(h('span', { class: 'hint' }, 'Click steps, drag numbers and notes. While it plays, hold down one of the dark buttons. The guide has the rest.'))
}

const again = (at: number) => { const d = scanOf(view.state).dice.find(d => d.from === at); if (d) reroll(view, d) }

/** What the line under the cursor can be turned into: o for written out, n for numbers. */
function offered(at: number): string {
  // Mid-edit the answer is a moment away, so what was offered stays put instead of flickering.
  if (program.source !== view.state.doc.toString()) return offering
  const l = lineAt(program, program.source, at)
  return offering = l ? `${folded(program.source, l) ? 'o' : ''}${named(program.source, l, sounds) ? 'n' : ''}` : ''
}

/** Replace the part of the code that is different, so the cursor and whatever is playing stay put. */
function swap(code: string) {
  const old = view.state.doc.toString()
  let a = 0, z = 0
  while (a < old.length && old[a] === code[a]) a++
  while (z < Math.min(old.length, code.length) - a && old.at(-1 - z) === code.at(-1 - z)) z++
  view.dispatch({ changes: { from: a, to: old.length - z, insert: code.slice(a, code.length - z) }, userEvent: 'input.tidy' })
  compile(true)
  tools()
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

/** Listen to MIDI keyboards. They play whatever line is being jammed on. */
async function useMidi() {
  let access: MIDIAccess
  try { access = await navigator.requestMIDIAccess() } catch { say('The browser didn’t allow MIDI. You can change that in its site settings.'); return }
  const listen = () => {
    for (const input of access.inputs.values()) input.onmidimessage = e => {
      const [status = 0, note = 0, vel = 0] = e.data ?? [], what = status & 0xf0
      if (!jam.active) return
      if (what === 0x90 && vel) jam.pressNote(note, vel > 100); else if (what === 0x80 || what === 0x90) jam.release(`midi${note}`)
    }
  }
  listen()
  access.onstatechange = listen
  midiOn = true
  tools()
  const names = [...access.inputs.values()].map(i => i.name).filter(Boolean)
  say(names.length ? `Listening to ${names.join(', ')}.` : 'Ready. Plug a keyboard in and play.')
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
function close() { if (panel.hidden) return; panel.hidden = true; if (recorder && opened?.dataset.panel === 'sounds') say('Still recording.', 'Stop', () => recorder?.stop()); opened?.setAttribute('aria-expanded', 'false'); if (byKey) opened?.focus(); opened = null }
const PANELS: Record<string, () => (Node | string)[]> = { songs, guide, sounds: soundsPanel, import: importPanel, save, colours: coloursPanel }
for (const b of document.querySelectorAll<HTMLElement>('[data-panel]')) {
  b.setAttribute('aria-expanded', 'false')
  b.onclick = () => { const again = opened === b; close(); if (!again) show(b.dataset.panel!, b) }
}
function show(name: string, from: HTMLElement | null = document.querySelector(`[data-panel=${name}]`)) {
  panel.replaceChildren(h('button', { class: 'close', click: close }, 'Close'), ...PANELS[name]())
  panel.classList.toggle('short', name !== 'guide')
  panel.classList.toggle('guide', name === 'guide')
  panel.hidden = false
  panel.scrollTop = 0
  from?.setAttribute('aria-expanded', 'true')
  opened = from
  byKey = keyed
  if (keyed) panel.focus()
}

function songs() {
  const now = view.state.doc.toString(), size = (code: string) => { const n = code.trim().split('\n').length; return `${n === 1 ? '1 line' : `${n} lines`}${nameOf(code) ? `, ${title(code, false)}` : ''}` }
  return [h('h2', {}, 'Songs'), h('p', {}, 'Opening one replaces your code. Undo brings it back, and yours is kept here.'),
    h('button', { class: 'do', click: () => { keep(now); show('songs', opened); say(kept().includes(now) ? 'Kept. A short comment on the first line becomes its name.' : 'This one is already in the list below.') } }, 'Keep a copy'),
    ...(kept().length ? [h('h3', {}, 'Yours'), ...kept().map(code => h('div', { class: 'mine' }, h('button', { class: 'song', click: () => replace(code) }, h('b', {}, title(code)), size(code)),
      h('button', { class: 'drop-it', 'aria-label': `Delete ${title(code)}`, click: () => {
        const before = store.get('kept')!
        store.set('kept', JSON.stringify(kept().filter(c => c !== code)))
        show('songs', opened)
        say('Deleted.', 'Bring it back', () => { store.set('kept', before); if (opened?.dataset.panel === 'songs') show('songs', opened) })
      } }, 'Delete')))] : []),
    h('h3', {}, 'Ready made'),
    ...SONGS.map(s => h('button', { class: 'song', click: () => { replace(s.code); if (!transport.playing) play() } }, h('b', {}, s.name), s.about)),
    h('h3', {}, 'Smaller starts'), h('button', { class: 'song', click: () => { chapter = 'recipes'; show('guide') } }, h('b', {}, 'Recipes'), 'A few lines each: dub techno, boom bap, jungle, a waltz and more.')]
}

// ───────── the guide ─────────

/** Which part of the guide is open: a chapter, the list of them (""), or every word there is ("words"). */
let chapter = ''
/** The song that was here before the first example was opened. */
let before: string | null = null

/** Open an example and leave the guide where it is, so you can read on. */
function tryIt(code: string) {
  const mine = before ?? view.state.doc.toString()
  const wide = innerWidth > 820, top = panel.scrollTop
  replace(`${code.trim()}\n`, wide)
  before = mine
  if (!transport.playing) play()
  if (wide) { show('guide', opened); panel.scrollTop = top } else say('The guide is one tap away.', 'Back to it', () => show('guide'))
}

/** `words` in backticks are code. */
const prose = (text: string) => h('p', {}, ...text.split('`').map((x, i) => (i % 2 ? h('code', {}, x) : x)))
/** Code in the same colours as the editor. */
function sample(code: string) {
  const box = h('code'), s = scan(code, sounds)
  let at = 0
  for (const t of s.tokens.toSorted((a, b) => a.from - b.from)) {
    if (t.from < at) continue
    box.append(code.slice(at, t.from), h('span', { class: t.cls.replace('tk-dice', 'tk-mod').replace('tk-scene', 'tk-own') }, code.slice(t.from, t.to)))
    at = t.to
  }
  box.append(code.slice(at))
  return h('pre', {}, box)
}

function guide(): (Node | string)[] {
  const go = (id: string) => { chapter = id; show('guide', opened) }
  const back = before === null || before === view.state.doc.toString() ? null : h('button', { class: 'back', click: () => { const mine = before!; before = null; replace(mine, true); go(chapter) } }, 'Put my song back')
  const tabs = h('div', { class: 'tabs' }, h('button', { 'aria-pressed': String(chapter !== 'words'), click: () => go('') }, 'Guide'), h('button', { 'aria-pressed': String(chapter === 'words'), click: () => go('words') }, 'Every word'), back)
  if (chapter === 'words') return [tabs, ...words()]
  const i = GUIDE.findIndex(c => c.id === chapter), c = GUIDE[i]
  if (!c) return [tabs, h('p', {}, 'Every example opens in the editor and starts playing. Your own song is kept, and one click puts it back.'),
    ...GUIDE.map(c => h('button', { class: 'song', click: () => go(c.id) }, h('b', {}, c.title), c.about))]
  const turn = (to: Chapter | undefined, word: string) => (to ? h('button', { class: 'song', click: () => go(to.id) }, word, h('b', {}, to.title)) : h('span'))
  return [tabs, h('h2', {}, c.title), ...c.blocks.map(b => (typeof b === 'string' ? prose(b) : h('div', { class: 'example' }, sample(b.code), h('button', { class: 'do', click: () => tryIt(b.code) }, 'Open in the editor')))),
    h('div', { class: 'turn' }, turn(GUIDE[i - 1], 'Before this'), turn(GUIDE[i + 1], 'Next'))]
}

const KEYS: [string, string][] = [
  ['Ctrl Enter', 'Play or stop.'], ['Esc', 'Leave the text, so plain keys work: Space plays or stops, Shift Space pauses, 1 to 8 are effects to hold.'],
  ['Shift click', 'On a step, make it loud. On a dot in the margin, solo that line.'], ['Drag', 'A number sideways, or a note up and down (off the bottom clears it). Across drum steps, it paints them.'], ['Alt ↑ ↓', 'Change the number or note under the cursor.'], ['Alt M, Alt S', 'Mute or solo the line you’re on.'], ['Ctrl /', 'Turn a line into a comment, or back.'],
]
function words() {
  const list = h('div'), rows: { el: HTMLElement; text: string }[] = []
  let q = ''
  const section = (title: string, items: [string, string, string, string?][], hear?: (k: string) => void) => {
    const kids = items.map(([w, about, eg, code]) => {
      const el = h(code ? 'button' : 'div', { class: code ? 'word can' : 'word', ...(code ? { click: () => { tryIt(whole(w, code)); const again = panel.querySelector<HTMLInputElement>('input'); if (again && q) { again.value = q; again.dispatchEvent(new Event('input')) } } } : {}) }, h('code', {}, w), h('span', {}, about.replace(/`/g, ''), eg ? h('span', {}, h('code', {}, eg)) : null))
      if (hear) { const b = h('div', { class: 'word' }, h('button', { title: 'Hear it', click: () => hear(w) }, h('code', {}, w)), h('span', {}, about.replace(/`/g, ''), ' ', h('button', { class: 'link', click: () => tryIt(whole(w, code!)) }, 'Try it'))); rows.push({ el: b, text: `${w} ${about}`.toLowerCase() }); return b }
      rows.push({ el, text: `${w} ${about} ${eg}`.toLowerCase() })
      return el
    })
    list.append(h('section', {}, h('h3', {}, title), ...kids))
  }
  const from = (g: Record<string, { about: string; eg: string }>, keys = Object.keys(g)): [string, string, string, string][] => keys.map(k => [k, g[k].about, g[k].eg, TRY[k]])
  section('Inside [ ], one character is one step', STEP_HELP.map(([a, b, c]) => [a, b, '', c]))
  section('Sounds (click a name to hear it)', Object.entries(sounds).map(([k, s]) => [k, s.about, '', trySound(k, s)]), k => { transport.open(); preview(k) })
  const groups: [string, string][] = [['tone', 'Change the tone'], ['space', 'Loudness and space'], ['time', 'Change the timing'], ['pitch', 'Change the notes'], ['chance', 'Leave it to chance'], ['see', 'See it'], ['track', 'Tracks']]
  for (const [g, title] of groups) section(title, from(MODS, Object.keys(MODS).filter(k => MODS[k].group === g)))
  section('Settings', from(SETTINGS))
  section('Things to ask', from(VALUES))
  section('Functions', from(FUNCS))
  section('Structure', from(KEYWORDS))
  section('Keys', KEYS.map(([a, b]) => [a, b, '']))
  const find = h('input', { type: 'text', placeholder: 'Find a word', 'aria-label': 'Find a word', input: () => {
    q = (find as HTMLInputElement).value.trim().toLowerCase()
    for (const r of rows) r.el.hidden = !!q && !r.text.includes(q)
    for (const s of list.children) (s as HTMLElement).hidden = ![...s.querySelectorAll<HTMLElement>('.word')].some(w => !w.hidden)
  } })
  return [h('h2', {}, 'Every word there is'), h('p', {}, 'Click one to try it in the editor.'), find, list]
}

function importPanel() {
  const box = h('textarea', { placeholder: '$: s("bd*4, [~ cp]*2, hh*8")\n$: note("<c2 eb2 f2 g2>*4").s("sawtooth").lpf(600)', 'aria-label': 'Strudel code', spellcheck: 'false' }) as HTMLTextAreaElement
  const out = h('div'), button = h('button', { class: 'do', click: () => void go() }, 'Convert')
  const go = async () => {
    button.setAttribute('disabled', '')
    let r: Imported
    try { r = await convert(box.value, t => out.replaceChildren(h('p', { role: 'status' }, t))) }
    catch (e) { out.replaceChildren(h('p', { role: 'alert' }, (e as Error).message)); button.removeAttribute('disabled'); return }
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
  return [h('h2', {}, 'Import from Strudel'), h('p', {}, 'Paste Strudel code or a strudel.cc share link. Short and long share links are opened for you. The import replaces your code and lists anything without an equivalent; linked samples are downloaded.'), box, button, out]
}

/** Download something, named after the song. */
function file(blob: Blob, end: string) {
  const name = nameOf(view.state.doc.toString())?.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'stru'
  const a = h('a', { href: URL.createObjectURL(blob), download: `${name}.${end}` }) as HTMLAnchorElement
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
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
      file(wav(audio), 'wav')
      say('Saved the audio.')
    } catch (e) { say(`Couldn’t render: ${(e as Error).message}`) }
    b.disabled = false
    b.textContent = 'Save WAV'
  } }, 'Save WAV')
  const notes = h('button', { class: 'do', click: () => {
    const { data, left } = midiFile(program, length())
    file(new Blob([data], { type: 'audio/midi' }), 'mid')
    say(left.length ? `Saved. These are recordings, so they have no notes to put in it: ${left.join(', ')}.` : 'Saved the notes.')
  } }, 'Save MIDI')
  return [h('h2', {}, 'Share'), h('p', {}, 'The link holds the code itself, so nothing is uploaded. Your own recorded sounds don’t travel with it.'), link,
    h('h3', {}, 'Save it'), h('p', {}, 'WAV is the finished sound. MIDI is the notes, for another music program; effects stay behind.'), h('label', { for: 'bars' }, 'Bars '), bars, h('div', {}, go, notes)]
}

// ───────── your own sounds ─────────

/** Lives outside the panel, so closing the panel never leaves a microphone on that can't be stopped. */
let recorder: MediaRecorder | null = null, asking = false

function soundsPanel() {
  const fromSongs = Object.keys(own).filter(n => metas.get(n)?.url), list = Object.keys(own).filter(n => !metas.get(n)?.url)
  const file = h('input', { type: 'file', accept: 'audio/*', multiple: true, hidden: true, change: () => void addFiles([...((file as HTMLInputElement).files ?? [])]) })
  const again = () => { if (opened?.dataset.panel === 'sounds') show('sounds', opened) }
  const rec = h('button', { class: 'do', click: async () => {
    if (recorder) { recorder.stop(); return }
    if (asking) return
    asking = true
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }), parts: Blob[] = []
      recorder = new MediaRecorder(stream)
      recorder.ondataavailable = e => parts.push(e.data)
      recorder.onstop = async () => { stream.getTracks().forEach(t => t.stop()); recorder = null; again(); await addSound(freeName('me'), await new Blob(parts).arrayBuffer(), true) }
      recorder.start()
      again()
    } catch { recorder = null; say('No microphone. Allow it in your browser’s site settings, or drop a file instead.') }
    asking = false
  } }, recorder ? 'Stop recording' : 'Record')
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
    const before = view.state.doc
    let r: Imported
    try { r = await convert(text, say) } catch (e) { say((e as Error).message); return }
    if (!r.code) { say('I couldn’t find anything that plays in there.'); return }
    if (before !== view.state.doc) { say('You kept writing, so nothing was replaced. Import will convert it.'); return }
    replace(r.code)
    say(r.notes.length ? `Converted, without: ${r.notes.slice(0, 4).join(', ')}` : 'Converted.')
  })())
}, true)

/** Strudel → stru, fetching whatever recordings it links to and really plays. */
async function convert(text: string, tell: (s: string) => void): Promise<Imported> {
  text = await strudelSource(text)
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
/** Whether the address has a song in it, and not a page of the guide. */
function hasSong() { return location.hash.length > 8 && !location.hash.startsWith('#guide') }
async function fromLink(): Promise<{ code: string; wants: Want[] } | 'broken' | null> {
  if (!hasSong()) return null
  const code = location.hash.slice(1)
  history.replaceState(null, '', location.pathname + location.search)
  try {
    const raw = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
    return unpack(new TextDecoder().decode(await pipe(raw, new DecompressionStream('deflate-raw'))), n => !!(SOUNDS[n] || MODS[n] || FUNCS[n] || KEYWORDS[n] || SETTINGS[n] || VALUES[n]))
  } catch { return 'broken' }
}

function lights(dark: boolean) {
  stage.dark = dark
  document.documentElement.classList.toggle('dark', dark)
  $('#lights').setAttribute('aria-pressed', String(!dark))
  store.set('dark', dark ? '1' : '')
  where()
  if (opened?.dataset.panel === 'colours') show('colours', opened)
}
$('#lights').onclick = () => lights(!stage.dark)

// ───────── colours ─────────

function recolour(c: Colours) {
  stage.recolour(c)
  store.set('colours', JSON.stringify(c))
  where()
}

/** The twelve roots, round the circle of fifths. */
const ROOTS: [string, number][] = [['C', 0], ['G', 7], ['D', 2], ['A', 9], ['E', 4], ['B', 11], ['F♯', 6], ['D♭', 1], ['A♭', 8], ['E♭', 3], ['B♭', 10], ['F', 5]]
/** Whose colour is being picked by hand. */
let picking: number | null = null

/** The song's own `colours =` line, if it has one at the outer level. */
const colourLine = () => program.ast.body.findLast(s => s.k === 'set' && s.name === 'colours')
function writeInSong(line: string | null) {
  const old = colourLine(), code = view.state.doc.toString()
  if (old) {
    const end = line === null && code[old.src[1]] === '\n' ? old.src[1] + 1 : old.src[1]
    view.dispatch({ changes: { from: old.src[0], to: end, insert: line ?? '' }, userEvent: 'input' })
  } else if (line) {
    const tempo = program.ast.body.find(s => s.k === 'set' && s.name === 'tempo'), at = tempo ? code.indexOf('\n', tempo.src[1]) : -1
    view.dispatch({ changes: at < 0 ? { from: 0, insert: `${line}\n` } : { from: at + 1, insert: `${line}\n` }, userEvent: 'input' })
  }
  compile(true)
  where()
  if (opened) show('colours', opened)
}

function coloursPanel() {
  const theirs = colourLine() ?? (program.bar(Math.floor(transport.position())).colours ? null : undefined)
  if (theirs !== undefined) return [h('h2', {}, 'Colours'), h('p', {}, 'This song brings its own colours, so everyone who opens it sees them.'),
    ...(theirs ? [h('p', {}, h('code', {}, view.state.doc.sliceString(...theirs.src))), h('p', {}, 'Change that line, or take it out to use your own.'), h('p', {}, h('button', { class: 'do', click: () => writeInSong(null) }, 'Take it out'))]
      : [h('p', {}, 'Change the “colours =” line in the scene that is playing.')])]
  const swatches = ROOTS.map(([name, root]) => h('button', { class: 'swatch', click: () => { picking = picking === root ? null : root; mine(); paint() } }, name))
  const byHand = h('div')
  const paint = () => ROOTS.forEach(([name, root], i) => {
    const [l, k, deg] = field(null, root, stage.dark, stage.colours)
    swatches[i].style.background = `oklch(${l} ${k} ${deg})`
    swatches[i].setAttribute('aria-pressed', String(picking === root))
    swatches[i].title = `${name} chords${typeof stage.colours.own[root] === 'number' ? ', picked by you' : ''}`
    swatches[i].classList.toggle('picked', typeof stage.colours.own[root] === 'number')
  })
  const slider = (label: string, value: number, [lo, hi]: readonly [number, number], step: number, say: (x: number) => string, set: (x: number) => void, kind = '') => {
    const out = h('output', {}, say(value))
    const input = h('input', { type: 'range', min: String(lo), max: String(hi), step: String(step), class: kind, input: e => { const x = Number((e.target as HTMLInputElement).value); out.textContent = say(x); set(x); paint() } }) as HTMLInputElement
    input.value = String(value)
    return h('label', { class: 'slide' }, h('span', {}, label), out, input)
  }
  const degrees = (x: number) => `${Math.round(x)}°`, percent = (x: number) => `${Math.round(x * 100)}%`
  const sliders = h('div')
  const controls = () => {
    const c = () => stage.colours, set = (key: 'start' | 'spread' | 'strength' | 'minor' | 'fade') => (x: number) => recolour({ ...c(), [key]: x })
    sliders.replaceChildren(
      slider('Colour of C', c().start, LIMITS.start, 1, degrees, set('start'), 'wheel'),
      slider('How much chords differ', c().spread, LIMITS.spread, 0.05, percent, set('spread')),
      slider('Strength', c().strength, LIMITS.strength, 0.05, percent, set('strength')),
      slider('Minor chords deeper', c().minor, LIMITS.minor, 0.1, percent, set('minor')),
      slider('Time to change', c().fade, LIMITS.fade, 20, x => (x ? `${(x / 1000).toFixed(2)} s` : 'at once'), set('fade')))
  }
  const mine = () => {
    const found = ROOTS.find(([, root]) => root === picking)
    if (!found) return byHand.replaceChildren()
    const [name, root] = found, put = (x: number | null) => recolour({ ...stage.colours, own: Array.from({ length: 12 }, (_, i) => (i === root ? x : stage.colours.own[i] ?? null)) })
    byHand.replaceChildren(slider(`Colour of ${name} chords`, hue(root, stage.colours), LIMITS.start, 1, degrees, put, 'wheel'),
      h('button', { class: 'link', click: () => { put(null); picking = null; mine(); paint() } }, `Let ${name} follow the rest again`))
  }
  const preset = (c: Colours) => { picking = null; recolour(c); controls(); mine(); paint() }
  controls(); mine(); paint()
  return [h('h2', {}, 'Colours'), h('p', {}, 'The background changes with the chord that is playing. Choose how.'),
    h('div', {}, ...PRESETS.map(p => h('button', { class: 'do', click: () => preset({ ...p.colours, own: [] }) }, p.name))),
    sliders,
    h('h3', {}, 'One chord at a time'), h('p', {}, 'Press a chord to give it a colour of its own.'),
    h('div', { class: 'swatches' }, ...swatches), byHand,
    h('p', {}, 'Only you see these. Put them in the song and a share link carries them.'),
    h('p', {}, h('button', { class: 'do', click: () => writeInSong(writeColours(stage.colours)) }, 'Put them in the song')),
    h('p', {}, h('button', { class: 'link', click: () => preset(CLASSIC) }, 'Back to how it was'))]
}

let toastTimer = 0
function say(text: string, action?: string, run?: () => void) {
  const t = $('#toast')
  t.replaceChildren(text, ...(action ? [' ', h('button', { style: 'text-decoration: underline; font-weight: 800', click: () => { t.hidden = true; run!() } }, action)] : []))
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { t.hidden = true }, action ? 9000 : 3800)
}

stage.colours = readColours(store.get('colours'))
lights(store.get('dark') === '1')
compile(true)
if (linked) untouched = linked
if (linked && mine && linked !== mine && !SONGS.some(s => s.code === mine)) {
  keep(mine)
  say('You opened somebody’s song. Yours is in Songs.', 'Back to mine', () => replace(mine))
}
if (opening === 'broken') say('The song in that link is damaged. Ask for it again, and copy the whole link.')
tools()
/** #guide and #guide/chords open that part of the guide. */
function hash() {
  // A song pasted into the address of a page that's already open: start again with it.
  if (hasSong()) { compile(true); location.reload(); return }
  const m = /^#guide(?:\/(\w+))?$/.exec(location.hash)
  if (!m) return
  chapter = m[1] ?? ''
  show('guide')
}
hash()
addEventListener('hashchange', hash)
void restore().then(() => { if (link?.wants.length) return bring(link.wants) })
if (import.meta.env.DEV) Object.assign(window, { stru: { view, transport, jam, compile, get program() { return program }, get tested() { return tested } } })
