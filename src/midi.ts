// Songs as a MIDI file, to carry on with them in any other music program.
import type { Program } from './lang/run.ts'

/** Where General MIDI keeps each drum. */
const DRUMS: Record<string, number> = { kick: 36, snare: 38, clap: 39, rim: 37, hat: 42, openhat: 46, shaker: 70, ride: 51, crash: 49, tom: 47, conga: 63, cowbell: 56, block: 76, noise: 82, boom: 35 }
/** …and its nearest instrument, counting from 0. */
const PROGRAMS: Record<string, number> = { bass: 38, sub: 39, acid: 38, reese: 87, lead: 81, saw: 81, square: 80, sine: 79, chip: 80, pluck: 45, stab: 62, keys: 4, piano: 0, organ: 16, pad: 89, strings: 48, choir: 52, bell: 14, marimba: 12, guitar: 25 }
const PPQ = 480

type Event = { at: number; order: number; bytes: number[] }

/** A MIDI file of the first bars, one track for each sound. `left` names what has no notes to write. */
export function midiFile(p: Program, bars: number): { data: Uint8Array<ArrayBuffer>; left: string[] } {
  const starts = [0], meta: Event[] = [], tracks = new Map<string, Event[]>(), left = new Set<string>()
  let tempo = 0, beats = 0
  for (let b = 0; b < bars; b++) {
    const bar = p.bar(b), at = starts[b]
    if (bar.tempo !== tempo) { const us = Math.round(60e6 / bar.tempo); meta.push({ at, order: 0, bytes: [0xff, 0x51, 3, us >> 16, (us >> 8) & 255, us & 255] }); tempo = bar.tempo }
    if (bar.beats !== beats && Number.isInteger(bar.beats)) { meta.push({ at, order: 0, bytes: [0xff, 0x58, 4, bar.beats, 2, 24, 8] }); beats = bar.beats }
    if (bar.sceneStart) meta.push({ at, order: 0, bytes: [0xff, 0x06, ...sized(new TextEncoder().encode(bar.scene))] })
    starts.push(at + Math.round(bar.beats * PPQ))
  }
  const tick = (t: number) => { const b = Math.min(bars - 1, Math.max(0, Math.floor(t))), len = starts[b + 1] - starts[b]; return Math.max(0, Math.round(starts[b] + (t - b) * len)) }
  // Channel 10 is for drums, so tuned sounds share the other 15.
  const channels = new Map<string, number>(), free = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15]
  const spans = new Map<string, { on: number; off: number; vel: number }[]>()
  for (let b = 0; b < bars; b++) for (const n of p.bar(b).notes) {
    const { kind } = p.sounds[n.sound], drum = kind === 'drum' && n.midi === null
    const pitch = drum ? DRUMS[n.sound] : n.midi === null ? undefined : Math.round(n.midi)
    if (pitch === undefined || pitch < 0 || pitch > 127) { left.add(n.sound); continue }
    const loud = n.p.vol, vel = Math.min(127, Math.round(84 * n.vel * (typeof loud === 'function' ? loud(n.t) : typeof loud === 'number' ? loud : 1)))
    if (vel < 1) continue
    if (!channels.has(n.sound)) channels.set(n.sound, drum ? 9 : free[[...channels.values()].filter(c => c !== 9).length % free.length])
    const key = `${n.sound}|${drum ? 9 : channels.get(n.sound)}|${pitch}`, on = tick(n.t + (typeof n.p.strumAt === 'number' ? n.p.strumAt / p.bar(b).seconds : 0))
    spans.set(key, [...(spans.get(key) ?? []), { on, off: Math.max(on + 1, tick(n.t) + Math.round(n.d * p.bar(b).beats * PPQ)), vel }])
  }
  for (const [key, list] of spans) {
    const [sound, ch, pitch] = key.split('|'), c = Number(ch), k = Number(pitch), events = tracks.get(sound) ?? []
    list.sort((x, y) => x.on - y.on)
    list.forEach((s, i) => {
      if (list[i + 1]?.on === s.on) return
      // The same key can't be pressed twice at once.
      const off = Math.min(s.off, list[i + 1]?.on ?? Infinity)
      events.push({ at: s.on, order: 2, bytes: [0x90 | c, k, s.vel] }, { at: off, order: 1, bytes: [0x80 | c, k, 0] })
    })
    tracks.set(sound, events)
  }
  const chunks = [track(meta), ...[...tracks].map(([name, events]) => {
    const c = channels.get(name)!, program = PROGRAMS[name]
    return track([{ at: 0, order: -1, bytes: [0xff, 0x03, ...sized(new TextEncoder().encode(name))] }, ...(c !== 9 && program !== undefined ? [{ at: 0, order: -1, bytes: [0xc0 | c, program] }] : []), ...events])
  })]
  const data = new Uint8Array([...ascii('MThd'), 0, 0, 0, 6, 0, 1, 0, chunks.length, PPQ >> 8, PPQ & 255, ...chunks.flat()])
  return { data, left: [...left] }
}

const ascii = (s: string) => [...s].map(c => c.charCodeAt(0))
/** Numbers in MIDI files are 7 bits at a time. */
function vlq(n: number): number[] {
  const out = [n & 127]
  while ((n >>= 7)) out.unshift((n & 127) | 128)
  return out
}
const sized = (xs: Uint8Array) => [...vlq(xs.length), ...xs]
function track(events: Event[]): number[] {
  const body: number[] = []
  let at = 0
  for (const e of events.sort((a, b) => a.at - b.at || a.order - b.order)) { for (const x of vlq(e.at - at)) body.push(x); for (const x of e.bytes) body.push(x); at = e.at }
  body.push(0, 0xff, 0x2f, 0)
  const n = body.length
  return [...ascii('MTrk'), n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255, ...body]
}
