/**
 * The final cards on A4, to print on both sides and cut out on a plotter-cutter.
 *
 * Each sheet is two pages, the fronts and then the backs. The fronts are all the same; each back is
 * placed where a flip on the long edge (a duplex printer's default for portrait pages) puts it behind
 * its own front. The cards stand upright, 2 across and 3 down, with:
 * - bleed: each face's background runs BLEED_MM past its cut, mirrored from the card's own edge, so
 *   neither a cut slightly off the line nor a back printed slightly off its front leaves a white edge;
 * - gaps of twice the bleed between cards, so the bleeds meet without overlapping;
 * - wide margins left and right (48 mm), so the page's corners and long sides stay blank for the
 *   cutter's registration marks and pinch rollers; only a short header is printed, at the top centre.
 *
 * The cut lines are the same on every sheet: cutSvg() draws them, lined up with the fronts, to load
 * into the cutter's software.
 */
import { BLEED_MM, CARD_CORNER_RADIUS_MM, CARD_HEIGHT_MM, CARD_WIDTH_MM } from '../../src/card/geometry.ts'
import { escapeXml } from '../print/face.ts'

export const A4_MM = { w: 210, h: 297 }
const COLUMNS = 2
const ROWS = 3
/** Between neighbouring cuts: the two bleeds side by side. */
const GAP_MM = 2 * BLEED_MM
/** The header: font size, and its baselines above the top of the cards' bleed. */
const HEADER_SIZE_MM = 2.2
const HEADER_LINES_ABOVE_INK_MM = [5.4, 2.2]
/** Nearest a home printer prints to the paper's edge (most manage 3–5 mm). */
const PRINTER_MARGIN_MM = 3
const HEADER_INK = '#6b6b6b'
/** The cut file's line: magenta, thin, as cutter software expects a cut contour. */
const CUT_COLOUR = '#ff00ff'
const CUT_STROKE_MM = 0.1

/** A card's top-left corner at its cut, in mm from the page's top-left. */
export interface Slot {
  x: number
  y: number
}

export interface SheetGeometry {
  paper: { w: number; h: number }
  card: { w: number; h: number }
  bleedMm: number
  /** Where the cards go on the fronts page, in reading order. */
  slots: Slot[]
  /** From each edge of the paper to the nearest cut, left and right (`x`) and top and bottom (`y`). */
  marginMm: { x: number; y: number }
  problems: string[]
}

export function sheetGeometry(paper = A4_MM): SheetGeometry {
  const card = { w: CARD_WIDTH_MM, h: CARD_HEIGHT_MM }
  const problems: string[] = []
  const blockW = COLUMNS * card.w + (COLUMNS - 1) * GAP_MM
  const blockH = ROWS * card.h + (ROWS - 1) * GAP_MM
  const marginMm = { x: (paper.w - blockW) / 2, y: (paper.h - blockH) / 2 }
  const inkTop = marginMm.y - BLEED_MM
  if (inkTop - HEADER_LINES_ABOVE_INK_MM[0]! - HEADER_SIZE_MM < PRINTER_MARGIN_MM)
    problems.push(
      `the header doesn't fit above the cards (they start ${marginMm.y.toFixed(1)} mm from the top)`,
    )
  const slots: Slot[] = []
  for (let row = 0; row < ROWS; row++)
    for (let col = 0; col < COLUMNS; col++)
      slots.push({ x: marginMm.x + col * (card.w + GAP_MM), y: marginMm.y + row * (card.h + GAP_MM) })
  return { paper, card, bleedMm: BLEED_MM, slots, marginMm, problems }
}

/**
 * Where the back of the card at `slot` goes on the backs page. Flipping a portrait sheet on its long
 * edge turns it over left to right: a card's left edge on the front lies under its right edge on
 * the back, at the same height.
 */
export function backSlot(g: SheetGeometry, slot: Slot): Slot {
  return { x: g.paper.w - slot.x - g.card.w, y: slot.y }
}

/** One sheet: cards `first` to `end` (exclusive), by index, and its group's title ('' for none). */
export interface PlannedSheet {
  first: number
  end: number
  title: string
}

/**
 * The cards, in order, on sheets of `perSheet`. Each group starts a new sheet: `groups[i].start` is
 * the index of its first card.
 */
export function planSheets(
  count: number,
  perSheet: number,
  groups: { start: number; title: string }[] = [],
): { sheets: PlannedSheet[]; problems: string[] } {
  const problems: string[] = []
  const titles = new Map<number, string>([[0, '']])
  for (const g of groups)
    if (Number.isInteger(g.start) && g.start >= 0 && g.start < count) titles.set(g.start, g.title)
    else problems.push(`group "${g.title}" starts at card ${g.start + 1}, which isn't printed`)
  const starts = [...titles.keys()].sort((a, b) => a - b)
  const sheets: PlannedSheet[] = []
  starts.forEach((start, k) => {
    const end = starts[k + 1] ?? count
    for (let first = start; first < end; first += perSheet)
      sheets.push({ first, end: Math.min(end, first + perSheet), title: titles.get(start)! })
  })
  return { sheets, problems }
}

/** A card face laid out by render.ts: its overlay's SVG elements in mm, and the overlay's style. */
export interface SheetFace {
  background: string
  style: string
  svg: string
}

export interface SheetPage {
  label: string
  header: string[]
  faces: { slot: Slot; face: SheetFace }[]
}

/**
 * The pages to print, two per sheet: `front` in every slot that has a card, then each card's back
 * (`backs[i]` for card i) behind it. `ids[i]` is card i's number, for the headers; `notes` are the
 * headers' second lines, on the fronts and on the backs.
 */
export function duplexPages(
  g: SheetGeometry,
  sheets: PlannedSheet[],
  front: SheetFace,
  backs: SheetFace[],
  ids: string[],
  notes: { front: string; back: string },
): SheetPage[] {
  return sheets.flatMap(({ first, end, title }, s) => {
    const of = `Sheet ${s + 1} of ${sheets.length}`
    const cards = first === end - 1 ? `card ${ids[first]}` : `cards ${ids[first]}–${ids[end - 1]}`
    const head = (side: string) => [title, `${of}, ${side}`, cards].filter(Boolean).join(' · ')
    const slots = g.slots.slice(0, end - first)
    return [
      {
        label: `${of}: fronts of ${cards}`,
        header: [head('front'), notes.front],
        faces: slots.map((slot) => ({ slot, face: front })),
      },
      {
        label: `${of}: backs of ${cards}`,
        header: [head('back'), notes.back],
        faces: slots.map((slot, k) => ({ slot: backSlot(g, slot), face: backs[first + k]! })),
      },
    ]
  })
}

const r = (n: number) => +n.toFixed(3)

/**
 * The mirrored copies reach this far under the card's own image, so PDF viewers don't draw a hairline
 * where two images would only touch along the cut.
 */
const MIRROR_OVERLAP_MM = 0.1

/**
 * One face at its slot: the background with its bleed, then the overlay. The bleed is the background
 * mirrored about each edge (and corner), clipped to `clipId`, so it carries on the card's colours
 * without moving the design inside the cut.
 */
function faceSvg(g: SheetGeometry, slot: Slot, face: SheetFace, clipId: string): string {
  const { w: W, h: H } = g.card
  const o = MIRROR_OVERLAP_MM
  const tiles: string[] = []
  // The mirrored copies first and the card itself last, on top along the cut. Each copy is mirrored
  // about a line o/2 inside the cut, so it ends o inside the card, under the card's image.
  for (const [i, j] of [
    [-1, -1],
    [0, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [0, 1],
    [1, 1],
    [0, 0],
  ] as const) {
    const sx = i === 0 ? 1 : -1
    const sy = j === 0 ? 1 : -1
    const tx = i === 1 ? 2 * W - o : i === -1 ? o : 0
    const ty = j === 1 ? 2 * H - o : j === -1 ? o : 0
    const transform = i === 0 && j === 0 ? '' : ` transform="matrix(${sx} 0 0 ${sy} ${r(tx)} ${r(ty)})"`
    tiles.push(
      `<image href="${face.background}" width="${W}" height="${H}" preserveAspectRatio="none"${transform}/>`,
    )
  }
  return (
    `<g transform="translate(${r(slot.x)} ${r(slot.y)})">` +
    `<g clip-path="url(#${clipId})">${tiles.join('')}</g>` +
    `<g class="overlay" style="${face.style}">${face.svg}</g>` +
    `</g>`
  )
}

/** The pages as A4 HTML, for Chrome to print to PDF. `fontsCss` and `overlayCss` style the faces. */
export function duplexHtml(
  title: string,
  fontsCss: string,
  overlayCss: string,
  g: SheetGeometry,
  pages: SheetPage[],
): string {
  const { w: W, h: H } = g.paper
  const b = g.bleedMm
  const inkTop = g.marginMm.y - b
  const body = pages
    .map((page, p) => {
      const clipId = `bleed-${p}`
      const header = page.header
        .map(
          (line, i) =>
            `<text x="${r(W / 2)}" y="${r(inkTop - HEADER_LINES_ABOVE_INK_MM[i]!)}" class="header${i === 0 ? ' first' : ''}">${escapeXml(line)}</text>`,
        )
        .join('')
      return `<section class="page"><svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeXml(page.label)}">
<defs><clipPath id="${clipId}"><rect x="${-b}" y="${-b}" width="${r(g.card.w + 2 * b)}" height="${r(g.card.h + 2 * b)}"/></clipPath></defs>
${header}
${page.faces.map(({ slot, face }) => faceSvg(g, slot, face, clipId)).join('\n')}
</svg></section>`
    })
    .join('\n')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeXml(title)}</title><style>
${fontsCss}
@page { size: ${W}mm ${H}mm; margin: 0 }
html, body { margin: 0; padding: 0; background: #fff }
.page { width: ${W}mm; height: ${H}mm; overflow: hidden; break-after: page }
.page:last-child { break-after: auto }
svg { display: block; -webkit-print-color-adjust: exact; print-color-adjust: exact }
.header { font-family: 'Card Mono', ui-monospace, monospace; font-size: ${HEADER_SIZE_MM}px; font-weight: 400; fill: ${HEADER_INK}; text-anchor: middle }
.header.first { font-weight: 600 }
${overlayCss}
</style></head><body>
${body}
</body></html>`
}

/**
 * The cut lines for the fronts page, the same on every sheet: each card's outline with its rounded
 * corners, in magenta hairlines on an A4 page, so the cutter's software can lay them over the
 * printed fronts. Nothing else is in the file.
 */
export function cutSvg(g: SheetGeometry): string {
  const { w: W, h: H } = g.paper
  const rad = CARD_CORNER_RADIUS_MM
  const outlines = g.slots
    .map(
      (s) =>
        `<rect x="${r(s.x)}" y="${r(s.y)}" width="${r(g.card.w)}" height="${r(g.card.h)}" rx="${rad}" ry="${rad}"/>`,
    )
    .join('\n    ')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">
  <title>Merry X-mas AR: cut lines for the fronts of an A4 sheet (${g.slots.length} cards, ${g.card.w} × ${g.card.h} mm, ${rad} mm corners)</title>
  <g id="CutContour" fill="none" stroke="${CUT_COLOUR}" stroke-width="${CUT_STROKE_MM}">
    ${outlines}
  </g>
</svg>
`
}
