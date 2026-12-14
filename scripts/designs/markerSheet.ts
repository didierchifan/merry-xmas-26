/**
 * The marker stickers on one A4 page: every card's marker at true size, its card number in a circle
 * (like the number on the card's front) and the name it belongs to above it, and grey lines to cut
 * along. Each sticker goes on the white plate on the back of the card with the same number.
 *
 * Only the black square and a thin white edge are on the sticker: the card's white plate (the
 * markers' full footprint) gives the tracker the rest of its white margin.
 */
import { markerNumber, markerPathData, type MarkerSet } from '../../src/marker/design.ts'
import { escapeXml } from '../print/face.ts'

export const A4_MM = { w: 210, h: 297 }
const PAGE_MARGIN_MM = 8
const COLUMNS = 5
/** Header: title and printing note, then the grid. */
const HEADER_MM = 15
/** Band above each sticker for its number and name. */
const LABEL_MM = 5.2
const RING_MM = 4.4
const STROKE_MM = 0.2
const CUT_STROKE_MM = 0.15
const INK = '#1a1a1a'
const CUT = '#9a9a9a'

export interface MarkerSheet {
  svg: string
  /** Width of the white edge around each black square, inside its cut lines, in mm. */
  edgeMm: number
  problems: string[]
}

/** `names[i]` is the name on the card with marker i (empty when no card has it yet). */
export function markerSheet(set: MarkerSet, names: string[]): MarkerSheet {
  const { w: W, h: H } = A4_MM
  const problems: string[] = []
  const rows = Math.ceil(set.markers.length / COLUMNS)
  // Stickers side by side, sharing cut lines, so the sheet can be cut in straight lines.
  const cell = (W - 2 * PAGE_MARGIN_MM) / COLUMNS
  const edge = (cell - set.sizeMm) / 2
  const pitchY = LABEL_MM + cell
  const top = PAGE_MARGIN_MM + HEADER_MM
  if (edge < 1) problems.push(`the stickers' white edge is only ${edge.toFixed(2)} mm`)
  if (top + rows * pitchY > H - PAGE_MARGIN_MM)
    problems.push(`${rows} rows of stickers don't fit on the page (${set.markers.length} markers)`)
  const r = (n: number) => +n.toFixed(3)
  const x0 = PAGE_MARGIN_MM

  const out: string[] = []
  // Header.
  const tx = x0
  out.push(
    `<text x="${r(tx)}" y="${r(PAGE_MARGIN_MM + 3.6)}" class="title">Card markers: one sticker for each card</text>`,
    `<text x="${r(tx)}" y="${r(PAGE_MARGIN_MM + 8.2)}" class="note">Print at 100% (Actual size): each black square must measure ${set.sizeMm} mm.</text>`,
    `<text x="${r(tx)}" y="${r(PAGE_MARGIN_MM + 11.6)}" class="note">Cut out one marker at a time, on its grey lines, and stick it in the middle of the white square on the back of its card.</text>`,
  )

  set.markers.forEach((m, i) => {
    const col = i % COLUMNS
    const row = Math.floor(i / COLUMNS)
    const cx = x0 + col * cell
    const cy = top + row * pitchY + LABEL_MM
    const label = top + row * pitchY
    // Number in its circle, then the name, on the band above the sticker.
    const ringC = { x: cx + 0.4 + RING_MM / 2, y: label + LABEL_MM / 2 - 0.1 }
    const name = names[i] ?? ''
    out.push(
      `<g class="label">`,
      `<circle cx="${r(ringC.x)}" cy="${r(ringC.y)}" r="${r(RING_MM / 2 - STROKE_MM / 2)}" fill="none" stroke="${INK}" stroke-width="${STROKE_MM}"/>`,
      `<text x="${r(ringC.x)}" y="${r(ringC.y + 0.73)}" class="number">${markerNumber(i)}</text>`,
      name
        ? `<text x="${r(ringC.x + RING_MM / 2 + 1.4)}" y="${r(ringC.y + 0.95)}" class="name">${escapeXml(name)}</text>`
        : '',
      `</g>`,
      `<rect x="${r(cx)}" y="${r(cy)}" width="${r(cell)}" height="${r(cell)}" fill="none" stroke="${CUT}" stroke-width="${CUT_STROKE_MM}"/>`,
      `<path d="${markerPathData(m, cx + edge, cy + edge)}" fill="#000" aria-label="Marker ${markerNumber(i)}"/>`,
    )
  })
  return { svg: out.join(''), edgeMm: edge, problems }
}

/** An A4 page of SVG in mm, with the card fonts' CSS. */
export function sheetHtml(title: string, fontsCss: string, svg: string): string {
  const { w: W, h: H } = A4_MM
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeXml(title)}</title><style>
${fontsCss}
@page { size: ${W}mm ${H}mm; margin: 0 }
html, body { margin: 0; padding: 0; background: #fff }
svg { display: block; -webkit-print-color-adjust: exact; print-color-adjust: exact }
text { font-family: 'Card Mono', ui-monospace, monospace; fill: ${INK} }
.title { font-size: 3.6px; font-weight: 700 }
.note { font-size: 2.3px; font-weight: 400 }
.number { font-size: 2px; font-weight: 600; text-anchor: middle }
.name { font-size: 2.6px; font-weight: 500 }
</style></head><body>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeXml(title)}">${svg}</svg>
</body></html>`
}
