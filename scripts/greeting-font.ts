/**
 * npm run greeting-font
 * Turns the card's headline font (Henny Penny, scripts/designs/fonts/) into the outline file the 3D
 * greeting is built from: src/ar/greeting-font.json, in three.js's typeface format.
 *
 * Only the characters the greeting can need ship: A–Z, a–z, â î ă, a little punctuation, and every
 * character of the names in cards.json. Run it again after adding a name with a new character (the
 * tests say so if one is missing).
 *
 * Henny Penny has no breve, so ă and Ă are made here: the font's a and A with a breve drawn to sit
 * where the font puts its circumflex on â and Â. It has no ț either, so that is made from the font's
 * t and its comma. (It has no ș, Ș or Ț; a name that needs one stops the script with a message.)
 *
 * The TrueType outlines are read here directly (cmap, glyf with composite glyphs, hmtx), so no font
 * tool needs installing.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { parseCardsFile } from '../src/cards.ts'

const root = resolve(import.meta.dirname, '..')
const FONT = resolve(root, 'scripts/designs/fonts/HennyPenny-Regular.ttf')
const OUT = resolve(root, 'src/ar/greeting-font.json')
const BASE_CHARS = " ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzâîÂÎăĂ,.!'’-"

const rel = (p: string) => relative(process.cwd(), p) || p
const fail = (message: string): never => {
  console.error(`✗ ${message}`)
  process.exit(1)
}

// ---- TrueType reading ----------------------------------------------------------------------------

const buf = readFileSync(FONT)
const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
const u8 = (o: number) => view.getUint8(o)
const u16 = (o: number) => view.getUint16(o)
const i16 = (o: number) => view.getInt16(o)
const u32 = (o: number) => view.getUint32(o)
/** 2.14 fixed point, for composite glyph scales. */
const f2dot14 = (o: number) => i16(o) / 16384

const tables = new Map<string, number>()
for (let i = 0, n = u16(4); i < n; i++) {
  const rec = 12 + i * 16
  tables.set(buf.toString('latin1', rec, rec + 4), u32(rec + 8))
}
const table = (tag: string) => tables.get(tag) ?? fail(`${rel(FONT)} has no ${tag} table`)

const head = table('head')
const unitsPerEm = u16(head + 18)
const bbox = { xMin: i16(head + 36), yMin: i16(head + 38), xMax: i16(head + 40), yMax: i16(head + 42) }
const longLoca = i16(head + 50) === 1
const numGlyphs = u16(table('maxp') + 4)
const hhea = table('hhea')
const ascender = i16(hhea + 4)
const descender = i16(hhea + 6)
const numHMetrics = u16(hhea + 34)
const hmtx = table('hmtx')
const advance = (g: number) => u16(hmtx + Math.min(g, numHMetrics - 1) * 4)
const post = table('post')
const underlinePosition = i16(post + 8)
const underlineThickness = i16(post + 10)

const loca = table('loca')
const glyf = table('glyf')
const glyphRange = (g: number): [number, number] =>
  longLoca
    ? [glyf + u32(loca + g * 4), glyf + u32(loca + g * 4 + 4)]
    : [glyf + u16(loca + g * 2) * 2, glyf + u16(loca + g * 2 + 2) * 2]

/** Unicode → glyph, from the Windows Unicode cmap (format 4, or 12 when there is one). */
function readCmap(): (code: number) => number {
  const cmap = table('cmap')
  let fmt4 = -1
  let fmt12 = -1
  for (let i = 0, n = u16(cmap + 2); i < n; i++) {
    const rec = cmap + 4 + i * 8
    const platform = u16(rec)
    const encoding = u16(rec + 2)
    const sub = cmap + u32(rec + 4)
    const format = u16(sub)
    if (format === 12 && (platform === 0 || (platform === 3 && encoding === 10))) fmt12 = sub
    if (format === 4 && (platform === 0 || (platform === 3 && encoding === 1))) fmt4 = sub
  }
  if (fmt12 >= 0) {
    const groups = u32(fmt12 + 12)
    return (code) => {
      for (let i = 0; i < groups; i++) {
        const g = fmt12 + 16 + i * 12
        const start = u32(g)
        if (code >= start && code <= u32(g + 4)) return u32(g + 8) + code - start
      }
      return 0
    }
  }
  if (fmt4 < 0) fail(`${rel(FONT)} has no Unicode cmap`)
  const segs = u16(fmt4 + 6) / 2
  const ends = fmt4 + 14
  const starts = ends + segs * 2 + 2
  const deltas = starts + segs * 2
  const offsets = deltas + segs * 2
  return (code) => {
    for (let s = 0; s < segs; s++) {
      if (code > u16(ends + s * 2)) continue
      const start = u16(starts + s * 2)
      if (code < start) return 0
      const delta = i16(deltas + s * 2)
      const ro = u16(offsets + s * 2)
      if (!ro) return (code + delta) & 0xffff
      const g = u16(offsets + s * 2 + ro + (code - start) * 2)
      return g ? (g + delta) & 0xffff : 0
    }
    return 0
  }
}

interface Point {
  x: number
  y: number
  on: boolean
}

/** A glyph's contours in font units, composite glyphs resolved. */
function contours(g: number, depth = 0): Point[][] {
  if (depth > 8) fail(`glyph ${g}: composite glyphs nest too deep`)
  const [start, end] = glyphRange(g)
  if (end <= start) return []
  const nContours = i16(start)
  if (nContours >= 0) {
    const endPts: number[] = []
    for (let i = 0; i < nContours; i++) endPts.push(u16(start + 10 + i * 2))
    const nPoints = nContours ? endPts[nContours - 1] + 1 : 0
    let p = start + 10 + nContours * 2
    p += 2 + u16(p) // instructions
    const flags: number[] = []
    while (flags.length < nPoints) {
      const f = u8(p++)
      flags.push(f)
      if (f & 8) for (let r = u8(p++); r > 0; r--) flags.push(f)
    }
    const coords = (short: number, same: number) => {
      const out: number[] = []
      let v = 0
      for (const f of flags) {
        if (f & short) {
          const d = u8(p++)
          v += f & same ? d : -d
        } else if (!(f & same)) {
          v += i16(p)
          p += 2
        }
        out.push(v)
      }
      return out
    }
    const xs = coords(2, 16)
    const ys = coords(4, 32)
    const result: Point[][] = []
    let first = 0
    for (const last of endPts) {
      const c: Point[] = []
      for (let i = first; i <= last; i++) c.push({ x: xs[i], y: ys[i], on: (flags[i] & 1) === 1 })
      result.push(c)
      first = last + 1
    }
    return result
  }
  // Composite: pieces of other glyphs, each moved (and maybe scaled).
  const result: Point[][] = []
  let p = start + 10
  for (;;) {
    const flags = u16(p)
    const component = u16(p + 2)
    p += 4
    let dx: number
    let dy: number
    if (flags & 1) {
      dx = i16(p)
      dy = i16(p + 2)
      p += 4
    } else {
      dx = view.getInt8(p)
      dy = view.getInt8(p + 1)
      p += 2
    }
    if (!(flags & 2)) fail(`glyph ${g}: composite glyphs placed by point numbers aren't supported`)
    let [a, b, c, d] = [1, 0, 0, 1]
    if (flags & 8) {
      a = d = f2dot14(p)
      p += 2
    } else if (flags & 0x40) {
      a = f2dot14(p)
      d = f2dot14(p + 2)
      p += 4
    } else if (flags & 0x80) {
      a = f2dot14(p)
      b = f2dot14(p + 2)
      c = f2dot14(p + 4)
      d = f2dot14(p + 6)
      p += 8
    }
    for (const contour of contours(component, depth + 1))
      result.push(contour.map((q) => ({ x: a * q.x + c * q.y + dx, y: b * q.x + d * q.y + dy, on: q.on })))
    if (!(flags & 0x20)) break
  }
  return result
}

/**
 * One contour as three.js outline commands: m x y, l x y, and q x y cpx cpy (three.js lists the
 * end point before the control point).
 */
function outline(c: Point[]): string[] {
  const n = c.length
  if (n < 2) return []
  const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true })
  // Start on an on-curve point; with none, between the first two control points.
  const s = c.findIndex((q) => q.on)
  const pts = s >= 0 ? [...c.slice(s), ...c.slice(0, s)] : [mid(c[0], c[1]), ...c.slice(1), c[0]]
  const r = (v: number) => String(Math.round(v))
  const out = ['m', r(pts[0].x), r(pts[0].y)]
  let control: Point | null = null
  for (let i = 1; i <= pts.length; i++) {
    const q = pts[i % pts.length]
    if (q.on) {
      if (control) out.push('q', r(q.x), r(q.y), r(control.x), r(control.y))
      else if (i < pts.length) out.push('l', r(q.x), r(q.y))
      control = null
    } else {
      if (control) {
        const m = mid(control, q)
        out.push('q', r(m.x), r(m.y), r(control.x), r(control.y))
      }
      control = q
    }
  }
  return out
}

const glyphOf = readCmap()

// ---- made here: ă, Ă and ț -------------------------------------------------------------------

/** Twice the signed area: positive when the points run anticlockwise (y up). */
const area2 = (c: Point[]) =>
  c.reduce((s, q, i) => {
    const r = c[(i + 1) % c.length]
    return s + q.x * r.y - r.x * q.y
  }, 0)

/**
 * A breve: a round cup, thick at the bottom and thin at the tips, centred on x with its tips at
 * `top`, about the size of the font's circumflex. Clockwise, like the font's outer contours (so it
 * is filled, not a hole). Each side of the cup is a quarter-round: tip → corner control → bottom.
 */
function breve(cx: number, top: number): Point[] {
  const outer = { w: 282, bottom: top - 330 }
  const inner = { w: 224, bottom: top - 215 }
  const cap = top + 38
  const c: Point[] = [
    { x: cx - outer.w, y: top, on: true },
    { x: cx - (outer.w + inner.w) / 2, y: cap, on: false },
    { x: cx - inner.w, y: top, on: true },
    { x: cx - inner.w, y: inner.bottom, on: false },
    { x: cx, y: inner.bottom, on: true },
    { x: cx + inner.w, y: inner.bottom, on: false },
    { x: cx + inner.w, y: top, on: true },
    { x: cx + (outer.w + inner.w) / 2, y: cap, on: false },
    { x: cx + outer.w, y: top, on: true },
    { x: cx + outer.w, y: outer.bottom, on: false },
    { x: cx, y: outer.bottom, on: true },
    { x: cx - outer.w, y: outer.bottom, on: false },
  ]
  return area2(c) > 0 ? c.reverse() : c
}

/** Where the font puts the circumflex on â / Â: its centre, and the top of its bowl. */
function circumflexSpot(base: string, withCircumflex: string): { cx: number; top: number } {
  const plain = contours(glyphOf(base.codePointAt(0)!)).flat()
  const accented = contours(glyphOf(withCircumflex.codePointAt(0)!)).flat()
  const baseTop = Math.max(...plain.map((q) => q.y))
  const accent = accented.filter((q) => q.y > baseTop + 40)
  const xs = accent.map((q) => q.x)
  const ys = accent.map((q) => q.y)
  return { cx: (Math.min(...xs) + Math.max(...xs)) / 2, top: Math.max(...ys) - 20 }
}

/**
 * A comma below a letter (ț): the font's own comma, a little smaller, centred under the letter's
 * lowest point and just clear of it.
 */
function withCommaBelow(base: string): Point[][] {
  const letter = contours(glyphOf(base.codePointAt(0)!))
  const on = letter.flat().filter((q) => q.on)
  const bottom = Math.min(...on.map((q) => q.y))
  const foot = on.filter((q) => q.y < bottom + 40).map((q) => q.x)
  const cx = (Math.min(...foot) + Math.max(...foot)) / 2
  const comma = contours(glyphOf(0x2c))
  const xs = comma.flat().map((q) => q.x)
  const commaCx = (Math.min(...xs) + Math.max(...xs)) / 2
  const commaTop = Math.max(...comma.flat().map((q) => q.y))
  const scale = 0.78
  const top = bottom - 120
  const moved = comma.map((c) =>
    c.map((q) => ({ x: cx + (q.x - commaCx) * scale, y: top + (q.y - commaTop) * scale, on: q.on })),
  )
  return [...letter, ...moved]
}

/** Characters the font lacks, built from ones it has. */
const MADE: Record<string, { from: string; contours: () => Point[][] }> = {
  ț: { from: 't', contours: () => withCommaBelow('t') },
  ă: {
    from: 'a',
    contours: () => {
      const { cx, top } = circumflexSpot('a', 'â')
      return [...contours(glyphOf(0x61)), breve(cx, top)]
    },
  },
  Ă: {
    from: 'A',
    contours: () => {
      const { cx, top } = circumflexSpot('A', 'Â')
      return [...contours(glyphOf(0x41)), breve(cx, top)]
    },
  },
}

// ---- the subset --------------------------------------------------------------------------------

let names: string[] = []
try {
  names = parseCardsFile(JSON.parse(readFileSync(resolve(root, 'cards.json'), 'utf8'))).cards.map(
    (c) => c.name,
  )
} catch (err) {
  fail(`cards.json: ${(err as Error).message}`)
}
const chars = [...new Set([...BASE_CHARS, ...names.join('')])].sort()
const missing = chars.filter((ch) => ch !== ' ' && !MADE[ch] && !glyphOf(ch.codePointAt(0)!))
const missingInNames = missing.filter((ch) => names.some((n) => n.includes(ch)))
if (missingInNames.length)
  fail(
    `the font has no ${missingInNames.map((ch) => `"${ch}"`).join(', ')}, used in ${names.filter((n) => missingInNames.some((ch) => n.includes(ch))).join(', ')}`,
  )

const glyphs: Record<string, { ha: number; x_min: number; x_max: number; o: string }> = {}
for (const ch of chars) {
  const made = MADE[ch]
  const g = glyphOf((made?.from ?? ch).codePointAt(0)!)
  if (!g && ch !== ' ') continue
  const cs = made ? made.contours() : contours(g)
  const xs = cs.flat().map((q) => q.x)
  glyphs[ch] = {
    ha: advance(g),
    x_min: xs.length ? Math.min(...xs) : 0,
    x_max: xs.length ? Math.max(...xs) : 0,
    o: cs.flatMap(outline).join(' '),
  }
}
if (numGlyphs < Object.keys(glyphs).length) fail('glyph count mismatch')

const font = {
  glyphs,
  familyName: 'Henny Penny',
  ascender,
  descender,
  underlinePosition,
  underlineThickness,
  boundingBox: bbox,
  resolution: unitsPerEm,
  original_font_information: {
    copyright: 'Copyright (c) 2011, BrownFox (www.brownfox.org). SIL Open Font License 1.1.',
    source: 'scripts/designs/fonts/HennyPenny-Regular.ttf, subset by scripts/greeting-font.ts',
  },
}
writeFileSync(OUT, JSON.stringify(font) + '\n')
const skipped = missing.length ? ` (not in the font, skipped: ${missing.join(' ')})` : ''
console.log(
  `✓ ${rel(OUT)}: ${Object.keys(glyphs).length} characters, ${(JSON.stringify(font).length / 1024).toFixed(1)} KB${skipped}`,
)
