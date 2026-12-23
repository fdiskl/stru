// Patterns: what the characters on a line mean, and when they happen.
import type { Chord } from './theory.ts'

export type Src = [from: number, to: number]
export type Val =
  | { k: 'hit' }
  | { k: 'deg'; n: number; acc: number; oct: number }
  | { k: 'note'; midi: number; loose?: boolean } // loose: no octave written, so it sits where the sound sits
  | { k: 'chord'; chord: Chord }
  | { k: 'now' } // "@": whichever chord is current

export type Node =
  | { k: 'atom'; v: Val; src: Src; vel: number }
  | { k: 'rest' }
  | { k: 'seq'; items: { n: Node; w: number }[]; lead: number; total: number }
  | { k: 'turn'; items: Node[] }
  | { k: 'bars'; items: Node[] }
  | { k: 'pick'; items: Node[]; id: number }
  | { k: 'stack'; items: Node[] }
  | { k: 'speed'; n: number; child: Node }
  | { k: 'maybe'; p: number; child: Node; id: number }
  | { k: 'ref'; name: string; src: Src } // a variable used inside [ ]…
  | { k: 'named'; pat: Pat; src: Src } // …and once it has been looked up

/** t and d are in bars, relative to the start of the queried cycle. */
export type Ev = { t: number; d: number; v: Val; vel: number; src: Src[]; cut?: Cut }
/** Which part of a recording to play, from 0 to 1. */
export type Cut = [from: number, to: number]

/** A pattern as a value: a function from bar number to events. */
export type Pat = { q: (c: number) => Ev[]; len: number; steps: number }

const EPS = 1e-7
const mod = (a: number, n: number) => ((a % n) + n) % n

/** Deterministic 0–1 noise: the same bar always rolls the same dice. */
export function rand(...xs: number[]): number {
  let h = 0x9e3779b9
  for (const x of xs) {
    h = Math.imul(h ^ Math.round(x * 4096), 0x85ebca6b)
    h ^= h >>> 13
    h = Math.imul(h, 0xc2b2ae35)
    h ^= h >>> 16
  }
  return (h >>> 0) / 4294967296
}

const leadOf = (n: Node) => (n.k === 'seq' ? n.lead / n.total : 0)

/** Patterns can multiply out of hand ([x*64]*64…), so each bar gets a budget. */
export class TooMuch extends Error {}
let spent = 0
export const refill = () => { spent = 0 }
export const spend = (n: number) => { if ((spent += n) > 60000) throw new TooMuch() }

export function query(n: Node, c: number): Ev[] {
  spend(1)
  switch (n.k) {
    case 'rest': case 'ref': return []
    case 'atom': return [{ t: 0, d: 1, v: n.v, vel: n.vel, src: [n.src] }]
    case 'stack': return n.items.flatMap(i => query(i, c))
    case 'seq': {
      const out: Ev[] = []
      let at = n.lead
      for (const it of n.items) {
        for (const e of query(it.n, c)) out.push({ ...e, t: (at + e.t * it.w) / n.total, d: (e.d * it.w) / n.total })
        at += it.w
      }
      return out
    }
    case 'turn': return query(n.items[mod(c, n.items.length)], Math.floor(c / n.items.length))
    case 'bars': {
      const len = n.items.length
      const evs = query(n.items[mod(c, len)], Math.floor(c / len))
      // A bar that opens with _ holds on to the last note of the bar before.
      let tie = 0
      for (let i = 1; i <= len; i++) {
        const lead = leadOf(n.items[mod(c + i, len)])
        tie += lead
        if (lead < 1) break
      }
      return tie ? evs.map(e => (Math.abs(e.t + e.d - 1) < EPS ? { ...e, d: e.d + tie } : e)) : evs
    }
    case 'pick': return query(n.items[Math.floor(rand(n.id, c, 7) * n.items.length)], c)
    case 'maybe': return rand(n.id, c, 13) < n.p ? query(n.child, c) : []
    case 'speed': return speed(k => query(n.child, k), n.n, c)
    case 'named': return n.pat.q(c).map(e => ({ ...e, src: [...e.src, n.src] }))
  }
}

/** Run a cycle function n times faster, keeping only events that start inside cycle c. */
export function speed(q: (c: number) => Ev[], n: number, c: number): Ev[] {
  const a = c * n, b = (c + 1) * n, out: Ev[] = []
  for (let k = Math.floor(a + EPS); k < b - EPS; k++) {
    spend(1)
    for (const e of q(k)) {
      const t = k + e.t
      if (t >= a - EPS && t < b - EPS) out.push({ ...e, t: Math.max(0, (t - a) / n), d: e.d / n })
    }
  }
  return out
}

export function barsIn(n: Node): number {
  switch (n.k) {
    case 'bars': case 'turn': return n.items.length * Math.max(...n.items.map(barsIn))
    case 'seq': return Math.max(1, ...n.items.map(i => barsIn(i.n)))
    case 'stack': case 'pick': return Math.max(1, ...n.items.map(barsIn))
    case 'speed': return Math.max(1, Math.round(barsIn(n.child) / n.n))
    case 'maybe': return barsIn(n.child)
    case 'named': return n.pat.len
    default: return 1
  }
}

export function toPat(n: Node): Pat {
  const first = n.k === 'bars' ? n.items[0] : n
  return { q: c => query(n, c), len: Math.min(64, barsIn(n)), steps: first.k === 'seq' ? first.total : 1 }
}
