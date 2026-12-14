/**
 * Finds the card's marker in a grayscale frame.
 *
 *  1. Adaptive threshold (local mean over a window ~8% of the short side, from an integral image).
 *  2. Dark connected components (8-connected) with a plausible size.
 *  3. Outer contour of each (Moore tracing) → Douglas–Peucker → convex quadrilaterals.
 *  4. Sub-pixel refinement: each edge is re-measured at many points along its normal (gradient peak,
 *     parabola fit), a line is fitted, and the corners become the intersections of adjacent lines.
 *  5. Decode: sample the cell grid through the quad's homography, threshold halfway between the
 *     black border and the white margin, and compare the bits with all four rotations of every
 *     marker (one per card): the closest says which card it is and which way up.
 *
 * Output corners are in the printed order TL, TR, BR, BL, in continuous image coordinates (see image.ts).
 */
import { hamming, rotateBits, type MarkerDesign } from '../marker/design.ts'
import { project, squareToQuad } from './homography.ts'
import { inImage, sampleBilinear, type GrayImage } from './image.ts'

export interface DetectorOptions {
  /** Threshold window as a fraction of the image's short side. */
  windowFraction: number
  /** How much darker than its surroundings a pixel must be to count as dark (gray levels). */
  thresholdOffset: number
  /** Smallest marker edge to consider, in pixels. */
  minSidePx: number
  /** Most bit errors accepted when matching the design. */
  maxBitErrors: number
  /** Sub-pixel corner refinement. */
  refine: boolean
  /** Accept only this marker (an index into the detector's markers), or any of them when null. */
  onlyMarker: number | null
}

export const DEFAULT_DETECTOR_OPTIONS: DetectorOptions = {
  windowFraction: 0.08,
  thresholdOffset: 7,
  minSidePx: 14,
  maxBitErrors: 3,
  refine: true,
  onlyMarker: null,
}

export interface MarkerDetection {
  /** TL, TR, BR, BL of the printed marker: [x0, y0, x1, y1, x2, y2, x3, y3]. */
  corners: number[]
  /** Corners before sub-pixel refinement, same order. */
  coarse: number[]
  /** Which marker: an index into the detector's markers (0 = card 01). */
  markerIndex: number
  bitErrors: number
  /** Gray-level difference between the white margin and the black border. */
  contrast: number
  refined: boolean
}

export interface DetectionTimings {
  threshold: number
  components: number
  quads: number
  decode: number
  total: number
}

export interface DetectionOutput {
  marker: MarkerDetection | null
  /** Every quadrilateral considered, for debugging (8 numbers each, image order). */
  candidates: number[][]
  timings: DetectionTimings
}

// 8-neighbourhood, clockwise on screen (y down), starting west.
const DX = [-1, -1, 0, 1, 1, 1, 0, -1]
const DY = [0, -1, -1, -1, 0, 1, 1, 1]
const DIR_OF = new Int8Array(9) // (dx + 1) * 3 + (dy + 1) → direction index
for (let d = 0; d < 8; d++) DIR_OF[(DX[d] + 1) * 3 + (DY[d] + 1)] = d

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

export interface Detector {
  detect(img: GrayImage, options?: Partial<DetectorOptions>): DetectionOutput
}

/** Finds any of `markers` (which share one layout: size, border and bits per side). */
export function createDetector(markers: MarkerDesign | readonly MarkerDesign[]): Detector {
  const list = Array.isArray(markers) ? markers : [markers as MarkerDesign]
  if (!list.length) throw new Error('createDetector needs at least one marker')
  const design = list[0]
  let capacity = 0
  let integral = new Uint32Array(0)
  let dark = new Uint8Array(0)
  let labels = new Int32Array(0)
  let stack = new Int32Array(0)

  /** rotations[m][r]: marker m turned r quarter-turns clockwise. */
  const rotations = list.map((m) => {
    if (m.n !== design.n || m.borderCells !== design.borderCells)
      throw new Error('createDetector: every marker needs the same layout')
    const r = [m.bits]
    for (let k = 1; k < 4; k++) r.push(rotateBits(r[k - 1], m.n))
    return r
  })

  function ensure(w: number, h: number) {
    const n = w * h
    if (n <= capacity && integral.length >= (w + 1) * (h + 1)) return
    capacity = n
    integral = new Uint32Array((w + 1) * (h + 1))
    dark = new Uint8Array(n)
    labels = new Int32Array(n)
    stack = new Int32Array(n)
  }

  function threshold(img: GrayImage, o: DetectorOptions) {
    const { width: w, height: h, data: g } = img
    const W1 = w + 1
    integral.fill(0, 0, W1)
    for (let y = 0; y < h; y++) {
      let row = 0
      const gi = y * w
      const ii = (y + 1) * W1
      const ip = y * W1
      integral[ii] = 0
      for (let x = 0; x < w; x++) {
        row += g[gi + x]
        integral[ii + x + 1] = integral[ip + x + 1] + row
      }
    }
    const r = Math.max(3, Math.round((Math.min(w, h) * o.windowFraction) / 2))
    const C = o.thresholdOffset
    for (let y = 0; y < h; y++) {
      const y0 = y - r < 0 ? 0 : y - r
      const y1 = y + r + 1 > h ? h : y + r + 1
      const r0 = y0 * W1
      const r1 = y1 * W1
      for (let x = 0; x < w; x++) {
        const x0 = x - r < 0 ? 0 : x - r
        const x1 = x + r + 1 > w ? w : x + r + 1
        const area = (x1 - x0) * (y1 - y0)
        const sum = integral[r1 + x1] - integral[r0 + x1] - integral[r1 + x0] + integral[r0 + x0]
        const i = y * w + x
        dark[i] = (g[i] + C) * area < sum ? 1 : 0
      }
    }
  }

  /** Label dark components; returns [label, startIndex] of the plausibly sized ones. */
  function components(w: number, h: number, o: DetectorOptions): number[] {
    labels.fill(0, 0, w * h)
    const found: number[] = []
    let next = 0
    const n = w * h
    for (let start = 0; start < n; start++) {
      if (!dark[start] || labels[start]) continue
      const label = ++next
      let sp = 0
      stack[sp++] = start
      labels[start] = label
      let count = 0
      let minX = w
      let maxX = 0
      let minY = h
      let maxY = 0
      while (sp) {
        const i = stack[--sp]
        count++
        const x = i % w
        const y = (i - x) / w
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        for (let d = 0; d < 8; d++) {
          const nx = x + DX[d]
          const ny = y + DY[d]
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const j = ny * w + nx
          if (dark[j] && !labels[j]) {
            labels[j] = label
            stack[sp++] = j
          }
        }
      }
      const bw = maxX - minX + 1
      const bh = maxY - minY + 1
      if (
        bw >= o.minSidePx &&
        bh >= o.minSidePx &&
        Math.max(bw, bh) <= 8 * Math.min(bw, bh) &&
        count >= 0.1 * bw * bh &&
        (bw < w || bh < h)
      )
        found.push(label, start)
    }
    return found
  }

  /** Outer boundary of a component, as pixel coordinates (x, y interleaved). */
  function trace(label: number, start: number, w: number, h: number): number[] {
    const sx = start % w
    const sy = (start - sx) / w
    const pts = [sx, sy]
    let x = sx
    let y = sy
    let back = 0 // west of the top-left pixel is outside
    let secondX = -1
    let secondY = -1
    const limit = 4 * (w + h) * 4
    for (let iter = 0; iter < limit; iter++) {
      let found = -1
      for (let k = 1; k <= 8; k++) {
        const d = (back + k) & 7
        const nx = x + DX[d]
        const ny = y + DY[d]
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && labels[ny * w + nx] === label) {
          found = d
          break
        }
      }
      if (found < 0) break
      const cx = x + DX[found]
      const cy = y + DY[found]
      if (x === sx && y === sy && pts.length > 2 && cx === secondX && cy === secondY) break
      if (pts.length === 2) {
        secondX = cx
        secondY = cy
      }
      const prev = (found + 7) & 7
      back = DIR_OF[(x + DX[prev] - cx + 1) * 3 + (y + DY[prev] - cy + 1)]
      x = cx
      y = cy
      pts.push(x, y)
    }
    if (pts.length > 2 && pts[pts.length - 2] === sx && pts[pts.length - 1] === sy) pts.length -= 2
    return pts
  }

  /** Closed-contour Douglas–Peucker; returns the indices of the kept points in contour order. */
  function simplify(pts: number[], eps: number): number[] {
    const n = pts.length / 2
    let cx = 0
    let cy = 0
    for (let i = 0; i < n; i++) {
      cx += pts[2 * i]
      cy += pts[2 * i + 1]
    }
    cx /= n
    cy /= n
    let a = 0
    let best = -1
    for (let i = 0; i < n; i++) {
      const d = (pts[2 * i] - cx) ** 2 + (pts[2 * i + 1] - cy) ** 2
      if (d > best) {
        best = d
        a = i
      }
    }
    let b = a
    best = -1
    for (let i = 0; i < n; i++) {
      const d = (pts[2 * i] - pts[2 * a]) ** 2 + (pts[2 * i + 1] - pts[2 * a + 1]) ** 2
      if (d > best) {
        best = d
        b = i
      }
    }
    const keep = new Set([a, b])
    const spans: [number, number][] = [
      [a, b],
      [b, a],
    ]
    while (spans.length) {
      const [s, e] = spans.pop() as [number, number]
      const len = (e - s + n) % n
      if (len < 2) continue
      const x0 = pts[2 * s]
      const y0 = pts[2 * s + 1]
      const dx = pts[2 * e] - x0
      const dy = pts[2 * e + 1] - y0
      const L = Math.hypot(dx, dy) || 1
      let far = -1
      let farD = -1
      for (let k = 1; k < len; k++) {
        const i = (s + k) % n
        const d = Math.abs((pts[2 * i] - x0) * dy - (pts[2 * i + 1] - y0) * dx) / L
        if (d > farD) {
          farD = d
          far = i
        }
      }
      if (farD > eps) {
        keep.add(far)
        spans.push([s, far], [far, e])
      }
      if (keep.size > 8) break
    }
    return [...keep].sort((p, q) => ((p - a + n) % n) - ((q - a + n) % n))
  }

  /** Clockwise (on screen) convex quad from a contour, or null. Corners at pixel centres. */
  function quadFromContour(pts: number[], o: DetectorOptions): number[] | null {
    const n = pts.length / 2
    if (n < 4 * 3) return null
    const idx = simplify(pts, Math.max(2, 0.04 * n))
    if (idx.length !== 4) return null
    const q = idx.flatMap((i) => [pts[2 * i] + 0.5, pts[2 * i + 1] + 0.5])
    let area = 0
    let sign = 0
    for (let i = 0; i < 4; i++) {
      const [x0, y0] = [q[2 * i], q[2 * i + 1]]
      const [x1, y1] = [q[(2 * i + 2) % 8], q[(2 * i + 3) % 8]]
      const [x2, y2] = [q[(2 * i + 4) % 8], q[(2 * i + 5) % 8]]
      area += x0 * y1 - x1 * y0
      const c = (x1 - x0) * (y2 - y1) - (y1 - y0) * (x2 - x1)
      if (Math.hypot(x1 - x0, y1 - y0) < o.minSidePx * 0.5) return null
      if (c === 0 || (sign && Math.sign(c) !== sign)) return null
      sign = Math.sign(c)
    }
    if (Math.abs(area) / 2 < o.minSidePx * o.minSidePx) return null
    if (area < 0) {
      // make it clockwise on screen: reverse, keeping the first corner
      return [q[0], q[1], q[6], q[7], q[4], q[5], q[2], q[3]]
    }
    return q
  }

  /** Sub-pixel corners from lines fitted to each edge's measured gradient peaks. */
  function refine(img: GrayImage, q: number[]): number[] | null {
    const lines: { px: number; py: number; dx: number; dy: number }[] = []
    let perimeter = 0
    for (let i = 0; i < 4; i++)
      perimeter += Math.hypot(q[(2 * i + 2) % 8] - q[2 * i], q[(2 * i + 3) % 8] - q[2 * i + 1])
    const cell = perimeter / 4 / design.gridCells
    const R = Math.max(2, Math.min(8, Math.ceil(cell * 0.6)))
    const prof = new Float64Array(2 * R + 3)

    for (let e = 0; e < 4; e++) {
      const ax = q[2 * e]
      const ay = q[2 * e + 1]
      const bx = q[(2 * e + 2) % 8]
      const by = q[(2 * e + 3) % 8]
      const len = Math.hypot(bx - ax, by - ay)
      const dx = (bx - ax) / len
      const dy = (by - ay) / len
      // Outward normal of a clockwise (on screen) polygon.
      const nx = dy
      const ny = -dx
      const samples = Math.max(6, Math.min(80, Math.round(len / 1.5)))
      const xs: number[] = []
      const ys: number[] = []
      for (let k = 0; k < samples; k++) {
        const t = 0.1 + (0.8 * (k + 0.5)) / samples
        const sx = ax + (bx - ax) * t
        const sy = ay + (by - ay) * t
        for (let s = -R - 1; s <= R + 1; s++) prof[s + R + 1] = sampleBilinear(img, sx + s * nx, sy + s * ny)
        // Dark inside → light outside: the edge is the largest positive step along the outward normal.
        let best = 0
        let bestS = 0
        for (let s = -R; s <= R; s++) {
          const D = prof[s + R + 2] - prof[s + R]
          if (D > best) {
            best = D
            bestS = s
          }
        }
        if (best < 8) continue
        let off = 0
        if (bestS > -R && bestS < R) {
          const Dm = prof[bestS + R + 1] - prof[bestS + R - 1]
          const Dp = prof[bestS + R + 3] - prof[bestS + R + 1]
          const den = Dm - 2 * best + Dp
          if (den < 0) off = (0.5 * (Dm - Dp)) / den
        }
        const s = bestS + Math.max(-0.5, Math.min(0.5, off))
        xs.push(sx + s * nx)
        ys.push(sy + s * ny)
      }
      const line = fitLine(xs, ys)
      if (!line) return null
      lines.push(line)
    }

    const out: number[] = []
    for (let i = 0; i < 4; i++) {
      const l1 = lines[(i + 3) % 4]
      const l2 = lines[i]
      const den = l1.dx * l2.dy - l1.dy * l2.dx
      if (Math.abs(den) < 1e-6) return null
      const a = ((l2.px - l1.px) * l2.dy - (l2.py - l1.py) * l2.dx) / den
      const x = l1.px + a * l1.dx
      const y = l1.py + a * l1.dy
      if (Math.hypot(x - q[2 * i], y - q[2 * i + 1]) > Math.max(2.5, cell)) return null
      out.push(x, y)
    }
    return out
  }

  interface Decoded {
    corners: number[]
    markerIndex: number
    bitErrors: number
    contrast: number
  }

  /** Read the marker inside a clockwise quad; returns the corners in printed order. */
  function decode(img: GrayImage, q: number[], only: number | null): Decoded | null {
    const G = design.gridCells
    const B = design.borderCells
    const n = design.n
    const H = squareToQuad(q)
    const p = new Float64Array(2)
    const at = (gx: number, gy: number) => {
      project(H, gx / G, gy / G, p)
      return p
    }
    const cellValue = (r: number, c: number) => {
      let s = 0
      let k = 0
      for (const oy of [-0.2, 0, 0.2])
        for (const ox of [-0.2, 0, 0.2]) {
          const pt = at(c + 0.5 + ox, r + 0.5 + oy)
          s += sampleBilinear(img, pt[0], pt[1])
          k++
        }
      return s / k
    }
    const values = new Float64Array(G * G)
    for (let r = 0; r < G; r++) for (let c = 0; c < G; c++) values[r * G + c] = cellValue(r, c)

    const border: number[] = []
    for (let r = 0; r < G; r++)
      for (let c = 0; c < G; c++)
        if (r < B || c < B || r >= G - B || c >= G - B) border.push(values[r * G + c])
    const margin: number[] = []
    for (let i = 0; i < G; i++) {
      for (const [gx, gy] of [
        [i + 0.5, -0.5],
        [i + 0.5, G + 0.5],
        [-0.5, i + 0.5],
        [G + 0.5, i + 0.5],
      ]) {
        const pt = at(gx, gy)
        if (inImage(img, pt[0], pt[1])) margin.push(sampleBilinear(img, pt[0], pt[1]))
      }
    }
    const median = (a: number[]) => {
      const s = [...a].sort((x, y) => x - y)
      return s[s.length >> 1]
    }
    const black = median(border)
    const white = margin.length >= G ? median(margin) : Math.max(...values)
    const contrast = white - black
    if (contrast < 25) return null
    const thr = (white + black) / 2
    let borderDark = 0
    for (const v of border) if (v < thr) borderDark++
    if (borderDark < 0.85 * border.length) return null

    const bits = new Uint8Array(n * n)
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) bits[r * n + c] = values[(r + B) * G + c + B] < thr ? 1 : 0
    let bestM = -1
    let bestR = 0
    let bestD = Infinity
    for (let m = 0; m < rotations.length; m++) {
      if (only !== null && m !== only) continue
      for (let r = 0; r < 4; r++) {
        const d = hamming(bits, rotations[m][r])
        if (d < bestD) {
          bestD = d
          bestR = r
          bestM = m
        }
      }
    }
    if (bestM < 0) return null
    // The design rotated r quarter-turns clockwise matches: its top-left corner is quad corner r.
    const corners: number[] = []
    for (let k = 0; k < 4; k++) corners.push(q[((bestR + k) % 4) * 2], q[((bestR + k) % 4) * 2 + 1])
    return { corners, markerIndex: bestM, bitErrors: bestD, contrast }
  }

  function detect(img: GrayImage, partial?: Partial<DetectorOptions>): DetectionOutput {
    const o = { ...DEFAULT_DETECTOR_OPTIONS, ...partial }
    const { width: w, height: h } = img
    const t0 = now()
    ensure(w, h)
    threshold(img, o)
    const t1 = now()
    const comps = components(w, h, o)
    const t2 = now()
    const quads: number[][] = []
    for (let i = 0; i < comps.length; i += 2) {
      const contour = trace(comps[i], comps[i + 1], w, h)
      const q = quadFromContour(contour, o)
      if (q) quads.push(q)
    }
    const t3 = now()
    let best: MarkerDetection | null = null
    let bestArea = 0
    for (const q of quads) {
      const coarse = decode(img, q, o.onlyMarker)
      if (!coarse || coarse.bitErrors > o.maxBitErrors) continue
      let result: MarkerDetection = { ...coarse, coarse: coarse.corners, refined: false }
      if (o.refine) {
        const fine = refine(img, q)
        // Re-read the same marker through the refined corners.
        const again = fine && decode(img, fine, coarse.markerIndex)
        if (again && again.bitErrors <= coarse.bitErrors)
          result = { ...again, coarse: coarse.corners, refined: true }
      }
      const c = result.corners
      const area = Math.abs((c[4] - c[0]) * (c[7] - c[3]) - (c[6] - c[2]) * (c[5] - c[1])) / 2
      if (
        !best ||
        result.bitErrors < best.bitErrors ||
        (result.bitErrors === best.bitErrors && area > bestArea)
      ) {
        best = result
        bestArea = area
      }
    }
    const t4 = now()
    return {
      marker: best,
      candidates: quads.slice(0, 32),
      timings: { threshold: t1 - t0, components: t2 - t1, quads: t3 - t2, decode: t4 - t3, total: t4 - t0 },
    }
  }

  return { detect }
}

/** Total-least-squares line with one outlier-rejection pass. */
function fitLine(xs: number[], ys: number[]): { px: number; py: number; dx: number; dy: number } | null {
  const fit = (idx: number[]) => {
    let mx = 0
    let my = 0
    for (const i of idx) {
      mx += xs[i]
      my += ys[i]
    }
    mx /= idx.length
    my /= idx.length
    let sxx = 0
    let sxy = 0
    let syy = 0
    for (const i of idx) {
      const a = xs[i] - mx
      const b = ys[i] - my
      sxx += a * a
      sxy += a * b
      syy += b * b
    }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy)
    return { px: mx, py: my, dx: Math.cos(th), dy: Math.sin(th) }
  }
  if (xs.length < 4) return null
  const all = xs.map((_, i) => i)
  const first = fit(all)
  const res = all.map((i) => Math.abs((xs[i] - first.px) * first.dy - (ys[i] - first.py) * first.dx))
  const sorted = [...res].sort((a, b) => a - b)
  const limit = Math.max(0.5, 2.5 * sorted[sorted.length >> 1])
  const inliers = all.filter((i) => res[i] <= limit)
  return inliers.length >= 4 ? fit(inliers) : first
}
