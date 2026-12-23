// A light scan of the text for colouring and for the controls that live in it.
// It never fails, so the code stays decorated while it is half typed.
import type { Src } from '../lang/pattern.ts'
import { FUNCS, KEYWORDS, MODS, SETTINGS, VALUES, type Sound } from '../lang/words.ts'

export type Cell = { from: number; to: number; ch: string; kind: 'hit' | 'accent' | 'ghost' | 'rest' | 'note' | 'hold' | 'bar' | 'other' }
export type Literal = { from: number; to: number; name: string; tuned: boolean; cells: Cell[]; bars: number[] }
export type Token = { from: number; to: number; cls: string }
export type Scan = {
  tokens: Token[]
  literals: Literal[]
  numbers: Src[]
  sliders: { from: number; to: number; value: Src; lo: number; hi: number; x: number }[]
  toggles: { from: number; to: number; on: boolean }[]
  /** Words to click for another roll. A bare .shuffle gets its number, in brackets, when it's first clicked. */
  dice: { from: number; to: number; seed: Src | null; what: 'dice' | 'shuffle' | 'bare' }[]
  names: { name: string; kind: 'fn' | 'value' }[]
  scenes: { name: string; from: number; to: number }[]
}

export function scan(text: string, sounds: Record<string, Sound>): Scan {
  const out: Scan = { tokens: [], literals: [], numbers: [], sliders: [], toggles: [], dice: [], names: [], scenes: [] }
  const push = (from: number, to: number, cls: string) => out.tokens.push({ from, to, cls })
  const words = /\/\/.*|\[|[A-Za-z_][A-Za-z0-9_]*|(?:\d+(?:\.\d+)?|(?<![\w.])\.\d+)k?|[~]|=>|\.\.=?/g
  let m: RegExpExecArray | null, prev = ''
  while ((m = words.exec(text))) {
    const w = m[0], at = m.index
    if (w.startsWith('//')) push(at, at + w.length, 'tk-comment')
    else if (w === '[') {
      const lit = literal(text, at, prev, sounds)
      out.literals.push(lit)
      for (const c of lit.cells) if (c.kind === 'other') push(c.from, c.to, 'tk-instep')
      words.lastIndex = lit.to
    } else if (/^[\d.]/.test(w)) {
      if (/^\.\./.test(w)) push(at, at + w.length, 'tk-move')
      else { push(at, at + w.length, 'tk-num'); out.numbers.push([at, at + w.length]) }
    } else if (w === '~') push(at, at + 1, 'tk-move')
    else if (/^[A-Za-z_]/.test(w)) {
      const dotted = text[at - 1] === '.' && text[at - 2] !== '.'
      const rest = text.slice(at + w.length)
      let cls = 'tk-name'
      if (dotted) cls = MODS[w] || prev === 'mouse' ? 'tk-mod' : 'tk-own'
      else if (KEYWORDS[w] || /^(in|let|mut|return|and|or|not|over|true|false)$/.test(w)) cls = 'tk-key'
      else if (sounds[w]) cls = 'tk-sound'
      else if (SETTINGS[w] || VALUES[w]) cls = 'tk-set'
      else if (FUNCS[w] || MODS[w]) cls = 'tk-mod'
      if (prev === 'fn') { cls = 'tk-own'; out.names.push({ name: w, kind: 'fn' }) }
      else if (prev === 'scene') { cls = 'tk-scene'; out.scenes.push({ name: w, from: at, to: at + w.length }) }
      else if (!dotted && !SETTINGS[w] && /^[^\S\n]*=(?![=>])/.test(rest)) { cls = 'tk-own'; out.names.push({ name: w, kind: 'value' }) }
      else if (out.names.some(n => n.name === w) && cls === 'tk-name') cls = 'tk-own'

      const args = /^\(\s*([^()]*?)\s*\)/.exec(rest)
      if (w === 'slider' && args) {
        const s = /^(-?[\d.]+)(k?)\s*(?:,\s*(-?[\d.]+)(k?)\s*)?(?:,\s*(-?[\d.]+)(k?)\s*)?$/.exec(args[1])
        if (s) {
          const from = at + w.length + rest.indexOf(args[1]), n = (v: string | undefined, k: string | undefined, d: number) => (v === undefined ? d : parseFloat(v) * (k ? 1000 : 1))
          out.sliders.push({ from: at, to: at + w.length + args[0].length, value: [from, from + s[1].length + s[2].length], x: n(s[1], s[2], 0), lo: n(s[3], s[4], 0), hi: n(s[5], s[6], 1) })
        }
      }
      if (w === 'toggle' && args && /^(true|false|)$/.test(args[1])) out.toggles.push({ from: at, to: at + w.length + args[0].length, on: args[1] !== 'false' })
      if (w === 'dice' && args) {
        const s = /^\d+/.exec(args[1]), from = at + w.length + rest.indexOf(args[1])
        out.dice.push({ from: at, to: at + w.length, seed: s ? [from, from + s[0].length] : args[1] ? null : [from, from], what: 'dice' })
        cls = 'tk-dice'
      }
      if (w === 'shuffle' && dotted) {
        const s = args && /^\d+$/.test(args[1]), from = at + w.length + (s ? rest.indexOf(args[1]) : 0)
        if (s || !/^\s*\(/.test(rest)) { out.dice.push({ from: at, to: at + w.length, seed: s ? [from, from + args[1].length] : [from, from], what: s ? 'shuffle' : 'bare' }); cls = 'tk-dice' }
      }
      push(at, at + w.length, cls)
    }
    prev = w
  }
  return out
}

function literal(text: string, at: number, name: string, sounds: Record<string, Sound>): Literal {
  let depth = 0, end = at
  for (; end < text.length; end++) {
    if (text[end] === '[') depth++
    if (text[end] === ']' && --depth === 0) break
    // An unclosed bracket shouldn't swallow the rest of the file.
    if (text[end] === '\n' && /^\s*\n|^\s*(kick|snare|if|for|fn|scene|\w+\s*=)/.test(text.slice(end + 1, end + 40)) && depth) break
  }
  const to = Math.min(text.length, end + 1), body = text.slice(at + 1, end), cells: Cell[] = [], bars: number[] = []
  const re = /\/\/.*|\d+of\d+(?:\+\d+)?|\d-\d|\d[#b]?(?:'+|,+)?|[xXo]+(?![A-Za-z])|[A-Za-z@][A-Za-z0-9#]*(?:\/[A-G][#b]?)?|\.|_|\||%\d*|[^\s]/g
  let m: RegExpExecArray | null, nest = 0, count = 0
  const add = (from: number, len: number, ch: string, kind: Cell['kind'], steps = 1) => {
    cells.push({ from: at + 1 + from, to: at + 1 + from + len, ch, kind })
    if (!nest) count += steps
  }
  while ((m = re.exec(body))) {
    const w = m[0], i = m.index
    if (w.startsWith('//')) continue
    if (/^[xXo]+$/.test(w)) for (let k = 0; k < w.length; k++) add(i + k, 1, w[k], w[k] === 'x' ? 'hit' : w[k] === 'X' ? 'accent' : 'ghost')
    else if (w === '.') add(i, 1, '.', 'rest')
    else if (w === '_') add(i, 1, '_', 'hold')
    else if (w === '|') { bars.push(count); count = 0; cells.push({ from: at + 1 + i, to: at + 2 + i, ch: '|', kind: 'bar' }) }
    else if (/^\d+of/.test(w)) add(i, w.length, w, 'other', Number(/of(\d+)/.exec(w)![1]))
    else if (/^\d-\d$/.test(w)) add(i, w.length, w, 'other', Math.abs(Number(w[0]) - Number(w[2])) + 1)
    else if (/^\d/.test(w)) add(i, w.length, w, 'note')
    else if (/^[A-Za-z@]/.test(w)) add(i, w.length, w, 'other')
    else if (/[[<{]/.test(w)) { if (!nest) count++; nest++; add(i, 1, w, 'other', 0) }
    else if (/[\]>}]/.test(w)) { nest = Math.max(0, nest - 1); add(i, 1, w, 'other', 0) }
    else {
      const num = /^[*/]\d+/.exec(body.slice(i))
      add(i, num?.[0].length ?? 1, w, 'other', w === '+' ? -1 : 0)
      if (num) re.lastIndex = i + num[0].length
    }
  }
  bars.push(count)
  const kind = sounds[name]?.kind ?? (/^(rhythm|every)$/.test(name) ? 'drum' : undefined)
  return { from: at, to, name, tuned: kind !== 'drum' && (cells.some(c => c.kind === 'note') || !cells.some(c => c.kind === 'hit')), cells, bars }
}
