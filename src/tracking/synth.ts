/**
 * Synthetic camera: renders the card back lying on a table, seen from a known pose, by casting a
 * ray through every (super)sample. Exact perspective, so tests can measure the tracker against
 * ground truth; also drives the debug page's "synthetic camera" without a phone or a print.
 */
import { CARD_HEIGHT_MM, CARD_WIDTH_MM, MARKER_CENTER_ON_BACK_MM } from '../card/geometry.ts'
import type { MarkerDesign } from '../marker/design.ts'
import { mulberry32 } from '../random.ts'
import { cross, dot, mat3T, mat3Vec, normalize, sub, type Mat3, type Vec3 } from './math.ts'
import type { Intrinsics } from './pose.ts'

/** Gray value (0–255) of the card back at (x, y) mm from its top-left corner; null = off the card. */
export type CardTexture = (xMm: number, yMm: number) => number | null

/** The card back as printed: dark artwork, the white margin and the marker. */
export function markerCardTexture(design: MarkerDesign, art = 62, paper = 238, ink = 18): CardTexture {
  const f = design.footprintMm
  const x0 = MARKER_CENTER_ON_BACK_MM.x - f / 2
  const y0 = MARKER_CENTER_ON_BACK_MM.y - f / 2
  const m = design.marginMm
  const G = design.gridCells
  const B = design.borderCells
  return (x, y) => {
    if (x < 0 || y < 0 || x > CARD_WIDTH_MM || y > CARD_HEIGHT_MM) return null
    const fx = x - x0
    const fy = y - y0
    if (fx < 0 || fy < 0 || fx >= f || fy >= f) return art
    const gx = Math.floor((fx - m) / design.cellMm)
    const gy = Math.floor((fy - m) / design.cellMm)
    if (gx < 0 || gy < 0 || gx >= G || gy >= G) return paper
    if (gx < B || gy < B || gx >= G - B || gy >= G - B) return ink
    return design.bits[(gy - B) * design.n + (gx - B)] ? ink : paper
  }
}

export interface SynthOptions {
  width: number
  height: number
  K: Intrinsics
  /** Marker → camera rotation and translation (metres), as in pose.ts. */
  R: Mat3
  t: Vec3
  texture: CardTexture
  /** Samples per pixel along each axis (antialiasing). */
  supersample?: number
  /** Gaussian blur sigma in pixels (defocus, motion). */
  blur?: number
  /** Gaussian noise sigma in gray levels. */
  noise?: number
  seed?: number
  /** Table brightness (left → right gradient). */
  table?: [number, number]
}

export function renderSynthetic(o: SynthOptions): Uint8Array {
  const { width: w, height: h, K, R, t, texture } = o
  const ss = o.supersample ?? 2
  const [tableA, tableB] = o.table ?? [150, 110]
  const n: Vec3 = [R[2], R[5], R[8]] // marker normal in camera coordinates
  const Rt = mat3T(R)
  const nt = dot(n, t)
  const out = new Float32Array(w * h)
  const cxMm = MARKER_CENTER_ON_BACK_MM.x
  const cyMm = MARKER_CENTER_ON_BACK_MM.y
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const u = x + (sx + 0.5) / ss
          const v = y + (sy + 0.5) / ss
          const d: Vec3 = [(u - K.cx) / K.f, (v - K.cy) / K.f, 1]
          const denom = dot(n, d)
          let value = tableA + ((tableB - tableA) * x) / w
          if (denom < -1e-9) {
            const lambda = nt / denom
            if (lambda > 0) {
              const P: Vec3 = [d[0] * lambda, d[1] * lambda, d[2] * lambda]
              const local = mat3Vec(Rt, sub(P, t))
              const g = texture(cxMm + local[0] * 1000, cyMm - local[1] * 1000)
              if (g !== null) value = g
            }
          }
          acc += value
        }
      out[y * w + x] = acc / (ss * ss)
    }
  }
  if (o.blur && o.blur > 0) gaussianBlur(out, w, h, o.blur)
  const gray = new Uint8Array(w * h)
  const rand = mulberry32(o.seed ?? 1)
  const sigma = o.noise ?? 0
  for (let i = 0; i < w * h; i++) {
    let v = out[i]
    if (sigma > 0) {
      const u1 = Math.max(1e-12, rand())
      v += sigma * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rand())
    }
    gray[i] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v)
  }
  return gray
}

function gaussianBlur(img: Float32Array, w: number, h: number, sigma: number): void {
  const r = Math.ceil(sigma * 3)
  const k = new Float32Array(2 * r + 1)
  let s = 0
  for (let i = -r; i <= r; i++) s += k[i + r] = Math.exp((-i * i) / (2 * sigma * sigma))
  for (let i = 0; i < k.length; i++) k[i] /= s
  const tmp = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0
      for (let i = -r; i <= r; i++) a += k[i + r] * img[y * w + Math.min(w - 1, Math.max(0, x + i))]
      tmp[y * w + x] = a
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0
      for (let i = -r; i <= r; i++) a += k[i + r] * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x]
      img[y * w + x] = a
    }
}

/**
 * A camera at `eye` (marker frame, metres) looking at `target`, with the image's up direction as
 * close as possible to `up`. Returns the marker → camera pose.
 */
export function lookAt(eye: Vec3, target: Vec3 = [0, 0, 0], up: Vec3 = [0, 1, 0]): { R: Mat3; t: Vec3 } {
  const z = normalize(sub(target, eye))
  const upPerp = normalize(sub(up, z.map((v) => v * dot(up, z)) as Vec3))
  const y: Vec3 = [-upPerp[0], -upPerp[1], -upPerp[2]] // camera y points down the image
  const x = cross(y, z)
  const R: Mat3 = [x[0], x[1], x[2], y[0], y[1], y[2], z[0], z[1], z[2]]
  const Re = mat3Vec(R, eye)
  return { R, t: [-Re[0], -Re[1], -Re[2]] }
}

/** Camera on a sphere around the marker: distance (m), tilt from the card normal and azimuth (degrees). */
export function orbitPose(distance: number, tiltDeg: number, azimuthDeg: number, rollUp: Vec3 = [0, 1, 0]) {
  const tilt = (tiltDeg * Math.PI) / 180
  const az = (azimuthDeg * Math.PI) / 180
  const eye: Vec3 = [
    distance * Math.sin(tilt) * Math.sin(az),
    -distance * Math.sin(tilt) * Math.cos(az),
    distance * Math.cos(tilt),
  ]
  return lookAt(eye, [0, 0, 0], rollUp)
}
