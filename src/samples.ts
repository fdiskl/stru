// The sample packs Strudel code links to: finding out what's in them, and where.
import { midi } from './hear.ts'
import type { SoundKind } from './lang/words.ts'

/** samples(what, base) as written: a list of names, or the address of one. */
export type Source = { what: string | Record<string, unknown>; base: string }
/** Each name has takes (bd:0, bd:1 …), or takes for each of several notes. */
export type Bank = Map<string, string[] | Record<string, string[]>>
/** A recording some imported code needs, and how it is to be played. */
export type Want = { name: string; url: string; kind: SoundKind; root: number; bars?: number }

const KINDS: SoundKind[] = ['drum', 'mono', 'poly', 'slice']
/** What goes in a share link: the code, and where its samples are. */
export function pack(code: string, wants: Want[]): string {
  return wants.length ? `${code}\0${JSON.stringify(wants.map(w => [w.name, w.url, w.kind, w.root, ...(w.bars ? [w.bars] : [])]))}` : code
}
/** Anyone can write a link, so only what makes sense gets through. */
export function unpack(text: string, taken: (name: string) => boolean = () => false): { code: string; wants: Want[] } {
  const at = text.indexOf('\0')
  if (at < 0) return { code: text, wants: [] }
  const code = text.slice(0, at), wants: Want[] = []
  try {
    const list: unknown = JSON.parse(text.slice(at + 1))
    if (Array.isArray(list)) for (const x of list.slice(0, 200)) {
      if (!Array.isArray(x)) continue
      const [name, url, kind, root, bars] = x as unknown[]
      if (typeof name !== 'string' || !/^[A-Za-z_]\w{0,40}$/.test(name) || taken(name) || wants.some(w => w.name === name)) continue
      if (typeof url !== 'string' || !/^https:\/\//.test(url) || !KINDS.includes(kind as SoundKind) || typeof root !== 'number' || !(root >= 0 && root <= 127)) continue
      wants.push({ name, url, kind: kind as SoundKind, root, ...(typeof bars === 'number' && bars > 0 && bars <= 1024 ? { bars } : {}) })
    }
  } catch { /* the code is still good */ }
  return { code, wants }
}

/** github:user/repo/branch/folder and friends → a real address. */
export function address(s: string, file = ''): string {
  s = s.replace(/^bubo:/, 'github:Bubobubobubobubo/dough-')
  if (s.startsWith('github:')) {
    const [user, repo = 'samples', branch = 'main', ...rest] = s.slice(7).replace(/\/$/, '').split('/')
    return `https://raw.githubusercontent.com/${[user, repo, branch, ...rest, file].join('/')}`
  }
  if (s.startsWith('shabda:') && file) return `https://shabda.ndre.gr/${s.slice(7)}.json?strudel=1`
  // shabda/speech/fr-FR/m:hello,world speaks the words.
  const say = /^shabda\/speech(?:\/([\w-]+))?(?:\/([mf]))?:(.+)$/.exec(s)
  if (say && file) return `https://shabda.ndre.gr/speech/${say[3]}.json?gender=${say[2] ?? 'f'}&language=${say[1] ?? 'en-GB'}&strudel=1`
  return s
}

const join = (base: string, path: string) => (/^https?:/.test(path) ? path : base + path).replace(/#/g, '%23')
export function addTo(bank: Bank, map: Record<string, unknown>, base: string) {
  base = address(typeof map._base === 'string' ? map._base : base)
  const list = (v: unknown) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter(x => typeof x === 'string') : []).map(p => join(base, p)).filter(u => /^https?:\/\//.test(u))
  for (const [name, v] of Object.entries(map)) {
    if (name === '_base') continue
    const takes = v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, list(x)]).filter(([, x]) => x.length)) as Record<string, string[]> : list(v)
    if (Object.keys(takes).length) bank.set(name, takes)
  }
}

/** Read every pack. The ones that can't be read come back by name. */
export async function openPacks(sources: Source[], read: (url: string) => Promise<unknown>): Promise<{ bank: Bank; lost: string[] }> {
  const bank: Bank = new Map(), lost: string[] = []
  const maps = await Promise.all(sources.map(async ({ what, base }) => {
    if (typeof what !== 'string') return { map: what, base }
    const url = address(what, 'strudel.json')
    try {
      const map = await read(url)
      if (!map || typeof map !== 'object' || Array.isArray(map)) throw 0
      return { map: map as Record<string, unknown>, base: base || new URL('.', url).href }
    } catch { lost.push(what); return null }
  }))
  // Later packs win, as they do in Strudel.
  for (const m of maps) if (m) addTo(bank, m.map, m.base)
  return { bank, lost }
}

/** Which recording “bd:3” means, near a given note. */
export function take(bank: Bank, id: string, note: number): { url: string; root: number | null } | null {
  const [name, n = '0'] = id.split(':'), at = bank.get(name)
  if (!at) return null
  let list: string[], root: number | null = null
  if (Array.isArray(at)) list = at
  else {
    const [key, urls] = Object.entries(at).map(([k, v]) => [midi(k) ?? 60, v] as const).sort((a, b) => Math.abs(a[0] - note) - Math.abs(b[0] - note))[0]
    list = urls; root = key
  }
  const i = Math.round(Number(n)) || 0
  return { url: list[((i % list.length) + list.length) % list.length], root }
}
