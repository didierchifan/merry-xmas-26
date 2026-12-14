/**
 * The AR markers: parsing and checking the design file (marker/marker.json, one marker per card)
 * and rendering them as SVG. Pure functions, shared by the app, the print scripts and tests.
 *
 * Layout, in cells: a white margin, a black border `borderCells` thick, then an
 * N×N grid of bits. `sizeMm` is the outer edge of the black border. Every marker in the file has
 * the same layout; only the bits differ, and they tell the cards apart.
 */

export interface MarkerDesign {
  name: string
  /** Edge of the black square (outer edge of the border), in mm. */
  sizeMm: number
  /** White quiet zone around the black square, in mm. */
  marginMm: number
  borderCells: number
  /** Bits per side, excluding the border. */
  n: number
  /** Row-major N×N, 1 = black. */
  bits: Uint8Array
  /** Cells per side including the border. */
  gridCells: number
  cellMm: number
  /** Printed footprint (black square + margin on both sides), in mm. */
  footprintMm: number
}

export class MarkerDesignError extends Error {
  readonly problems: string[]
  constructor(problems: string[]) {
    super(`Invalid marker design:\n  - ${problems.join('\n  - ')}`)
    this.name = 'MarkerDesignError'
    this.problems = problems
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const isPositive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

/** Validate the shape of a design file. Throws MarkerDesignError listing every problem. */
export function parseMarkerDesign(raw: unknown): MarkerDesign {
  const problems: string[] = []
  if (!isRecord(raw)) throw new MarkerDesignError(['design must be a JSON object'])

  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : null
  if (!name) problems.push('"name" must be a non-empty string')
  if (!isPositive(raw.sizeMm)) problems.push('"sizeMm" must be a positive number')
  if (typeof raw.marginMm !== 'number' || !(raw.marginMm >= 0))
    problems.push('"marginMm" must be a number ≥ 0')
  const borderCells = raw.borderCells
  if (!Number.isInteger(borderCells) || (borderCells as number) < 1)
    problems.push('"borderCells" must be an integer ≥ 1')

  const rows = raw.bits
  let n = 0
  let bits = new Uint8Array(0)
  if (!Array.isArray(rows) || rows.length === 0) {
    problems.push('"bits" must be a non-empty array of strings')
  } else {
    n = rows.length
    if (n < 3 || n > 10) problems.push(`"bits" must have 3–10 rows (has ${n})`)
    bits = new Uint8Array(n * n)
    rows.forEach((row, r) => {
      if (typeof row !== 'string') {
        problems.push(`bits row ${r} must be a string`)
        return
      }
      if (row.length !== n) problems.push(`bits row ${r} has ${row.length} cells, expected ${n}`)
      for (let c = 0; c < Math.min(row.length, n); c++) {
        const ch = row[c]
        if (ch === '#') bits[r * n + c] = 1
        else if (ch !== '.') problems.push(`bits row ${r} col ${c}: "${ch}" (use "#" or ".")`)
      }
    })
  }

  if (problems.length) throw new MarkerDesignError(problems)

  const sizeMm = raw.sizeMm as number
  const gridCells = n + 2 * (borderCells as number)
  return {
    name: name as string,
    sizeMm,
    marginMm: raw.marginMm as number,
    borderCells: borderCells as number,
    n,
    bits,
    gridCells,
    cellMm: sizeMm / gridCells,
    footprintMm: sizeMm + 2 * (raw.marginMm as number),
  }
}

/** The markers of marker/marker.json: one per card, all with the same layout. */
export interface MarkerSet {
  name: string
  sizeMm: number
  marginMm: number
  borderCells: number
  n: number
  gridCells: number
  cellMm: number
  footprintMm: number
  /** In card order: markers[0] goes on card 01. */
  markers: MarkerDesign[]
}

/**
 * The card number a marker belongs to: index 0 → "01". It is also that card's id in cards.json and
 * the number printed on its front, so the marker says whose card it is.
 */
export const markerNumber = (index: number): string => String(index + 1).padStart(2, '0')

/** The marker of the card with this id ("01" → 0), or null if the id isn't one of `count` marker numbers. */
export function cardMarkerIndex(id: string, count: number): number | null {
  if (!/^\d+$/.test(id)) return null
  const index = Number(id) - 1
  return index >= 0 && index < count && markerNumber(index) === id ? index : null
}

/** Validate marker/marker.json. Throws MarkerDesignError listing every problem. */
export function parseMarkerSet(raw: unknown): MarkerSet {
  if (!isRecord(raw)) throw new MarkerDesignError(['the marker file must be a JSON object'])
  const problems: string[] = []
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : null
  if (!name) problems.push('"name" must be a non-empty string')
  const list = raw.markers
  const markers: MarkerDesign[] = []
  if (!Array.isArray(list) || list.length === 0) {
    problems.push('"markers" must be a non-empty array of bit grids')
  } else {
    list.forEach((bits, i) => {
      try {
        markers.push(
          parseMarkerDesign({
            name: `${name ?? 'marker'}-${markerNumber(i)}`,
            sizeMm: raw.sizeMm,
            marginMm: raw.marginMm,
            borderCells: raw.borderCells,
            bits,
          }),
        )
      } catch (err) {
        if (!(err instanceof MarkerDesignError)) throw err
        // Layout problems are the same for every marker: report them once.
        for (const p of err.problems) {
          const message = /bits/.test(p) ? `marker ${markerNumber(i)}: ${p}` : p
          if (!problems.includes(message)) problems.push(message)
        }
      }
    })
    if (markers.some((m) => m.n !== markers[0].n))
      problems.push('every marker must have the same number of rows of bits')
  }
  if (problems.length) throw new MarkerDesignError(problems)
  const first = markers[0]
  return {
    name: name as string,
    sizeMm: first.sizeMm,
    marginMm: first.marginMm,
    borderCells: first.borderCells,
    n: first.n,
    gridCells: first.gridCells,
    cellMm: first.cellMm,
    footprintMm: first.footprintMm,
    markers,
  }
}

/** Rotate an N×N bit grid 90° clockwise. */
export function rotateBits(bits: Uint8Array, n: number): Uint8Array {
  const out = new Uint8Array(n * n)
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) out[c * n + (n - 1 - r)] = bits[r * n + c]
  return out
}

export function hamming(a: Uint8Array, b: Uint8Array): number {
  let d = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++
  return d
}

/** Size of the largest 4-connected same-colour region inside the bit grid. */
function largestBlob(bits: Uint8Array, n: number): number {
  const seen = new Uint8Array(n * n)
  let largest = 0
  for (let start = 0; start < n * n; start++) {
    if (seen[start]) continue
    seen[start] = 1
    const stack = [start]
    let size = 0
    while (stack.length) {
      const k = stack.pop() as number
      size++
      const r = Math.floor(k / n)
      const c = k % n
      const neighbours = [
        [r - 1, c],
        [r + 1, c],
        [r, c - 1],
        [r, c + 1],
      ]
      for (const [rr, cc] of neighbours) {
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue
        const j = rr * n + cc
        if (!seen[j] && bits[j] === bits[k]) {
          seen[j] = 1
          stack.push(j)
        }
      }
    }
    largest = Math.max(largest, size)
  }
  return largest
}

export interface MarkerIssue {
  level: 'error' | 'warn'
  message: string
}

export interface MarkerAnalysis {
  blackBits: number
  blackRatio: number
  /** Minimum Hamming distance between the bits and their 90°, 180° and 270° rotations. */
  rotationDistance: number
  /** Bit errors the decoder can absorb and still know the orientation: ⌊(d − 1) / 2⌋. */
  correctableBits: number
  /** Adjacent bit pairs of different colour (higher = more detail to resolve). */
  transitions: number
  largestBlob: number
  issues: MarkerIssue[]
}

/** Thresholds a design must meet. Errors fail `marker:check`; warnings are printed. */
export const MARKER_RULES = {
  minRotationDistance: 6,
  goodRotationDistance: 12,
  /**
   * Between two markers, over every rotation. The detector accepts up to 3 misread bits, so two
   * markers must differ by more than twice that for one never to be read as the other.
   */
  minSetDistance: 7,
  goodSetDistance: 12,
  blackRatio: [0.3, 0.7] as const,
  minMarginCells: 1,
}

/** Fewest bits between `a` and any rotation of `b`. */
export function rotatedDistance(a: Uint8Array, b: Uint8Array, n: number): number {
  let best = hamming(a, b)
  let r = b
  for (let k = 1; k < 4; k++) {
    r = rotateBits(r, n)
    best = Math.min(best, hamming(a, r))
  }
  return best
}

export interface MarkerSetAnalysis {
  markers: MarkerAnalysis[]
  /** Fewest bits between any two markers, over every rotation; Infinity with one marker. */
  setDistance: number
  /** The two marker indexes that are closest. */
  closest: [number, number] | null
  issues: MarkerIssue[]
}

/** Checks every marker on its own, then that no two can be mistaken for each other. */
export function analyzeMarkerSet(set: MarkerSet): MarkerSetAnalysis {
  const markers = set.markers.map(analyzeMarker)
  const issues: MarkerIssue[] = []
  markers.forEach((a, i) => {
    for (const issue of a.issues)
      issues.push({ ...issue, message: `marker ${markerNumber(i)}: ${issue.message}` })
  })
  let setDistance = Infinity
  let closest: [number, number] | null = null
  for (let i = 0; i < set.markers.length; i++)
    for (let j = i + 1; j < set.markers.length; j++) {
      const d = rotatedDistance(set.markers[i].bits, set.markers[j].bits, set.n)
      if (d < setDistance) {
        setDistance = d
        closest = [i, j]
      }
    }
  if (closest) {
    const pair = `markers ${markerNumber(closest[0])} and ${markerNumber(closest[1])}`
    if (setDistance < MARKER_RULES.minSetDistance)
      issues.push({
        level: 'error',
        message: `${pair} differ by only ${setDistance} bits (need ≥ ${MARKER_RULES.minSetDistance}): the tracker could mistake one card for the other`,
      })
    else if (setDistance < MARKER_RULES.goodSetDistance)
      issues.push({
        level: 'warn',
        message: `${pair} differ by ${setDistance} bits; ≥ ${MARKER_RULES.goodSetDistance} tolerates glare and blur better`,
      })
  }
  return { markers, setDistance, closest, issues }
}

export function analyzeMarker(design: MarkerDesign): MarkerAnalysis {
  const { bits, n } = design
  const issues: MarkerIssue[] = []

  const blackBits = bits.reduce((s, v) => s + v, 0)
  const blackRatio = blackBits / (n * n)

  const r90 = rotateBits(bits, n)
  const r180 = rotateBits(r90, n)
  const r270 = rotateBits(r180, n)
  const rotationDistance = Math.min(hamming(bits, r90), hamming(bits, r180), hamming(bits, r270))

  let transitions = 0
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (c + 1 < n && bits[r * n + c] !== bits[r * n + c + 1]) transitions++
      if (r + 1 < n && bits[r * n + c] !== bits[(r + 1) * n + c]) transitions++
    }

  if (rotationDistance < MARKER_RULES.minRotationDistance)
    issues.push({
      level: 'error',
      message: `rotations differ by only ${rotationDistance} bits (need ≥ ${MARKER_RULES.minRotationDistance}): the tracker could read the card upside down`,
    })
  else if (rotationDistance < MARKER_RULES.goodRotationDistance)
    issues.push({
      level: 'warn',
      message: `rotations differ by ${rotationDistance} bits; ≥ ${MARKER_RULES.goodRotationDistance} tolerates glare and blur better`,
    })

  const [lo, hi] = MARKER_RULES.blackRatio
  if (blackRatio < lo || blackRatio > hi)
    issues.push({
      level: 'warn',
      message: `${Math.round(blackRatio * 100)}% of bits are black; ${lo * 100}–${hi * 100}% thresholds more reliably`,
    })

  const marginCells = design.marginMm / design.cellMm
  if (marginCells < MARKER_RULES.minMarginCells - 1e-9)
    issues.push({
      level: 'error',
      message: `white margin is ${design.marginMm} mm (${marginCells.toFixed(2)} cells); it must be ≥ 1 cell (${design.cellMm.toFixed(2)} mm) so the border is found against the artwork`,
    })

  return {
    blackBits,
    blackRatio,
    rotationDistance,
    correctableBits: Math.max(0, Math.floor((rotationDistance - 1) / 2)),
    transitions,
    largestBlob: largestBlob(bits, n),
    issues,
  }
}

/** 1 if the grid cell (including the border) is black. */
function gridCellBlack(design: MarkerDesign, r: number, c: number): boolean {
  const b = design.borderCells
  if (r < b || c < b || r >= b + design.n || c >= b + design.n) return true
  return design.bits[(r - b) * design.n + (c - b)] === 1
}

const fmt = (v: number): string => String(Math.round(v * 1000) / 1000)

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Black cells (border included) merged into horizontal runs, with the black square's top-left at (x, y) mm. */
export function markerRects(design: MarkerDesign, x = 0, y = 0): Rect[] {
  const s = design.cellMm
  const rects: Rect[] = []
  for (let r = 0; r < design.gridCells; r++) {
    let c = 0
    while (c < design.gridCells) {
      if (!gridCellBlack(design, r, c)) {
        c++
        continue
      }
      const start = c
      while (c < design.gridCells && gridCellBlack(design, r, c)) c++
      rects.push({ x: x + start * s, y: y + r * s, w: (c - start) * s, h: s })
    }
  }
  return rects
}

/** Rectangles as one SVG path, so renderers don't draw hairline seams between neighbouring cells. */
export function rectsPathData(rects: Rect[]): string {
  return rects.map((r) => `M${fmt(r.x)} ${fmt(r.y)}h${fmt(r.w)}v${fmt(r.h)}h${fmt(-r.w)}z`).join('')
}

/** Path data for every black cell, with the black square's top-left at (x, y) mm. */
export function markerPathData(design: MarkerDesign, x = 0, y = 0): string {
  return rectsPathData(markerRects(design, x, y))
}

/** The marker with its white margin, as an SVG group whose top-left corner (margin included) is at (x, y) mm. */
export function markerSvgGroup(design: MarkerDesign, x = 0, y = 0): string {
  const f = design.footprintMm
  const m = design.marginMm
  return (
    `<g id="ar-marker" data-marker="${design.name}">` +
    `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(f)}" height="${fmt(f)}" fill="#ffffff"/>` +
    `<path d="${markerPathData(design, x + m, y + m)}" fill="#000000"/>` +
    `</g>`
  )
}

/** A standalone SVG document at true size (mm units). */
export function renderMarkerSvg(design: MarkerDesign): string {
  const f = fmt(design.footprintMm)
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f}mm" height="${f}mm" viewBox="0 0 ${f} ${f}">`,
    `<title>AR marker "${design.name}": ${fmt(design.sizeMm)} mm black square, ${fmt(design.marginMm)} mm white margin</title>`,
    markerSvgGroup(design),
    `</svg>`,
    '',
  ].join('\n')
}
