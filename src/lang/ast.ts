import type { Node, Src } from './pattern.ts'

export class Oops extends Error {
  src: Src
  /** Replacement text for `src` that would probably fix it. */
  fix?: string
  constructor(msg: string, src: Src, fix?: string) { super(msg); this.src = src; this.fix = fix }
}
export type Problem = { msg: string; src: Src; fix?: string }

/** Every node knows where it came from. `id` seeds randomness and names tracks. */
type At = { src: Src; id: number }
export type Expr = At & (
  | { k: 'num'; x: number }
  | { k: 'bool'; b: boolean }
  | { k: 'name'; name: string }
  | { k: 'steps'; node: Node }
  | { k: 'key'; text: string }
  | { k: 'tuple'; items: Expr[] }
  | { k: 'bin'; op: string; a: Expr; b: Expr }
  | { k: 'un'; op: string; a: Expr }
  | { k: 'call'; f: Expr; args: Expr[]; nameSrc: Src }
  | { k: 'method'; on: Expr; name: string; nameSrc: Src; args: Expr[] }
  | { k: 'lambda'; params: Param[]; body: Expr }
  | { k: 'if'; cond: Expr; then: Expr; other: Expr | null }
  | { k: 'for'; name: string; list: Expr; body: Expr }
  | { k: 'match'; on: Expr; arms: { when: (Expr | null)[]; body: Expr }[] }
  | { k: 'block'; body: Stmt[] }
)
export type Param = { name: string; def: Expr | null }
export type Stmt =
  | { k: 'expr'; e: Expr; src: Src }
  | { k: 'set'; name: string; nameSrc: Src; e: Expr; fresh: boolean; src: Src }
  | { k: 'fn'; name: string; nameSrc: Src; params: Param[]; body: Expr; src: Src }
  | { k: 'return'; e: Expr | null; src: Src }
export type Scene = { name: string; nameSrc: Src; bars: number; body: Expr; src: Src }
export type Ast = {
  body: Stmt[]
  scenes: Scene[]
  song: { name: string; src: Src }[]
  /** Every [ ] in the program, for the editor's step buttons. */
  literals: { src: Src; id: number; sound: string | null }[]
}
