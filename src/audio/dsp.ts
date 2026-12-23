// Small offline DSP helpers. Drums and struck/plucked sounds are drawn into
// buffers once, then played back like samples.

export type Rand = () => number
export function noise(seed = 1): Rand {
  let a = seed * 0x9e3779b1 >>> 0 || 1
  return () => {
    a ^= a << 13; a >>>= 0
    a ^= a >>> 17
    a ^= a << 5; a >>>= 0
    return a / 2147483648 - 1
  }
}

type FilterType = 'lp' | 'hp' | 'bp'
export class Biquad {
  b0 = 1; b1 = 0; b2 = 0; a1 = 0; a2 = 0; x1 = 0; x2 = 0; y1 = 0; y2 = 0
  sr: number
  type: FilterType
  constructor(sr: number, type: FilterType, f: number, q = 0.707) { this.sr = sr; this.type = type; this.set(f, q) }
  set(f: number, q = 0.707) {
    const w = (2 * Math.PI * Math.min(f, this.sr * 0.48)) / this.sr, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al
    if (this.type === 'lp') { this.b0 = this.b2 = (1 - c) / 2 / a0; this.b1 = (1 - c) / a0 }
    else if (this.type === 'hp') { this.b0 = this.b2 = (1 + c) / 2 / a0; this.b1 = -(1 + c) / a0 }
    else { this.b0 = al / a0; this.b1 = 0; this.b2 = -al / a0 }
    this.a1 = (-2 * c) / a0
    this.a2 = (1 - al) / a0
  }
  run(x: number) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y
    return y
  }
}

export const make = (sr: number, secs: number, f: (t: number, i: number) => number): Float32Array<ArrayBuffer> => {
  const out = new Float32Array(Math.ceil(sr * secs))
  for (let i = 0; i < out.length; i++) out[i] = f(i / sr, i)
  return out
}
export const decay = (t: number, tau: number) => (t < 0 ? 0 : Math.exp(-t / tau))

export function finish(x: Float32Array<ArrayBuffer>, peak: number, sr: number): Float32Array<ArrayBuffer> {
  let m = 1e-9
  for (const v of x) m = Math.max(m, Math.abs(v))
  const fade = Math.min(x.length, Math.floor(sr * 0.008))
  for (let i = 0; i < x.length; i++) x[i] *= (peak / m) * Math.min(1, (x.length - i) / fade)
  return x
}
