/**
 * The marker stickers on A4 pages: every card's marker at true size, its card number in a circle
 * (like the number on the card's front) and the name it belongs to above it, and grey lines to cut
 * along. Each sticker goes on the white plate on the back of the card with the same number.
 *
 * A page takes as many rows of stickers as fit (6 rows of 5, so 30); the rest go on the next page,
 * which has the same header.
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
  /** One A4 page of SVG (in mm) each. */
  pages: string[]
  /** Stickers on a full page. */
  perPage: number
  /** Width of the white edge around each black square, inside its cut lines, in mm. */
  edgeMm: number
  problems: string[]
}

/** `names[i]` is the name on the card with marker i (empty when no card has it yet). */
export function markerSheet(set: MarkerSet, names: string[]): MarkerSheet {
  const { w: W, h: H } = A4_MM
  const problems: string[] = []
  // Stickers side by side, sharing cut lines, so the sheet can be cut in straight lines.
  const cell = (W - 2 * PAGE_MARGIN_MM) / COLUMNS
  const edge = (cell - set.sizeMm) / 2
  const pitchY = LABEL_MM + cell
  const top = PAGE_MARGIN_MM + HEADER_MM
  const rowsPerPage = Math.floor((H - PAGE_MARGIN_MM - top) / pitchY)
  const perPage = rowsPerPage * COLUMNS
  if (edge < 1) problems.push(`the stickers' white edge is only ${edge.toFixed(2)} mm`)
  if (perPage < 1) {
    problems.push(`a ${set.sizeMm} mm sticker doesn't fit on the page`)
    return { pages: [], perPage, edgeMm: edge, problems }
  }
  const pageCount = Math.ceil(set.markers.length / perPage)
  const r = (n: number) => +n.toFixed(3)
  const x0 = PAGE_MARGIN_MM

  const pages: string[] = []
  for (let p = 0; p < pageCount; p++) {
    const out: string[] = []
    // Header, on every page: each one may be printed on its own.
    const of = pageCount > 1 ? ` (page ${p + 1} of ${pageCount})` : ''
    out.push(
      `<text x="${r(x0)}" y="${r(PAGE_MARGIN_MM + 3.6)}" class="title">Card markers: one sticker for each card${of}</text>`,
      `<text x="${r(x0)}" y="${r(PAGE_MARGIN_MM + 8.2)}" class="note">Print at 100% (Actual size): each black square must measure ${set.sizeMm} mm.</text>`,
      `<text x="${r(x0)}" y="${r(PAGE_MARGIN_MM + 11.6)}" class="note">Cut out one marker at a time, on its grey lines, and stick it in the middle of the white square on the back of its card.</text>`,
    )

    for (let i = p * perPage; i < Math.min(set.markers.length, (p + 1) * perPage); i++) {
      const k = i - p * perPage
      const col = k % COLUMNS
      const row = Math.floor(k / COLUMNS)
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
        `<path d="${markerPathData(set.markers[i], cx + edge, cy + edge)}" fill="#000" aria-label="Marker ${markerNumber(i)}"/>`,
      )
    }
    pages.push(out.join(''))
  }
  return { pages, perPage, edgeMm: edge, problems }
}

/** A4 pages of SVG in mm, one per entry of `pages`, with the card fonts' CSS. */
export function sheetHtml(title: string, fontsCss: string, pages: string[]): string {
  const { w: W, h: H } = A4_MM
  const body = pages
    .map(
      (svg, i) =>
        `<section class="page"><svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeXml(pages.length > 1 ? `${title}, page ${i + 1} of ${pages.length}` : title)}">${svg}</svg></section>`,
    )
    .join('\n')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeXml(title)}</title><style>
${fontsCss}
@page { size: ${W}mm ${H}mm; margin: 0 }
html, body { margin: 0; padding: 0; background: #fff }
.page { width: ${W}mm; height: ${H}mm; overflow: hidden; break-after: page }
.page:last-child { break-after: auto }
svg { display: block; -webkit-print-color-adjust: exact; print-color-adjust: exact }
text { font-family: 'Card Mono', ui-monospace, monospace; fill: ${INK} }
.title { font-size: 3.6px; font-weight: 700 }
.note { font-size: 2.3px; font-weight: 400 }
.number { font-size: 2px; font-weight: 600; text-anchor: middle }
.name { font-size: 2.6px; font-weight: 500 }
</style></head><body>
${body}
</body></html>`
}
