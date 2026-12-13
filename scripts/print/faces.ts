/**
 * The two card faces. Layer order is bottom to top: artwork, then the QR code or marker (always
 * above the art), then the cut guide.
 */
import {
  BLEED_MM,
  CARD_CORNER_RADIUS_MM,
  CARD_HEIGHT_MM,
  CARD_WIDTH_MM,
  FACE_HEIGHT_MM,
  FACE_WIDTH_MM,
  MARKER_CENTER_ON_BACK_MM,
  SAFE_MARGIN_MM,
} from '../../src/card/geometry.ts'
import { markerRects, type MarkerDesign } from '../../src/marker/design.ts'
import type { Art } from './art.ts'
import { escapeXml, INK_RGB, type Face, type Layer, type Rect } from './face.ts'
import { qrRects, type QrSymbol } from './qr.ts'

/** QR symbol edge, quiet zone excluded. The brief asks for at least 20 mm. */
export const QR_SIZE_MM = 22
/** White quiet zone around the symbol, in modules (the QR spec's minimum is 4). */
export const QR_QUIET_MODULES = 4
/** Gap between the white QR plate and the cut, bottom-right corner of the front. */
export const QR_INSET_MM = 4
const QR_PLATE_RADIUS_MM = 1.5

/** Cut guide stroke: thin enough to disappear in the cut, visible enough to cut along at home. */
export const CUT_STROKE_MM = 0.2

export const TRIM: Rect = { x: BLEED_MM, y: BLEED_MM, w: CARD_WIDTH_MM, h: CARD_HEIGHT_MM }
const FACE_RECT: Rect = { x: 0, y: 0, w: FACE_WIDTH_MM, h: FACE_HEIGHT_MM }

const artLayer = (art: Art): Layer => ({
  id: 'artwork',
  label: 'Artwork',
  shapes: [{ kind: 'image', art, rect: FACE_RECT }],
})

const cutLayer = (): Layer => ({
  id: 'cut-guide',
  label: 'Cut guide (CutContour)',
  shapes: [
    { kind: 'roundRect', rect: TRIM, r: CARD_CORNER_RADIUS_MM, stroke: { ink: 'cut', width: CUT_STROKE_MM } },
  ],
})

/** The white plate behind the QR code (symbol + quiet zone), in artboard mm. */
export function qrPlate(qr: QrSymbol): Rect {
  const size = QR_SIZE_MM * (1 + (2 * QR_QUIET_MODULES) / qr.size)
  return {
    x: TRIM.x + TRIM.w - QR_INSET_MM - size,
    y: TRIM.y + TRIM.h - QR_INSET_MM - size,
    w: size,
    h: size,
  }
}

export function buildFront(qr: QrSymbol, art: Art, title: string): Face {
  const plate = qrPlate(qr)
  const quiet = (plate.w - QR_SIZE_MM) / 2
  return {
    title,
    width: FACE_WIDTH_MM,
    height: FACE_HEIGHT_MM,
    trim: TRIM,
    layers: [
      artLayer(art),
      {
        id: 'qr-code',
        label: 'QR code',
        shapes: [
          { kind: 'roundRect', rect: plate, r: QR_PLATE_RADIUS_MM, fill: 'white' },
          { kind: 'rects', rects: qrRects(qr, plate.x + quiet, plate.y + quiet, QR_SIZE_MM), fill: 'black' },
        ],
      },
      cutLayer(),
    ],
  }
}

/** The marker's white footprint (black square + margin), in artboard mm. */
export function markerFootprint(marker: MarkerDesign): Rect {
  const f = marker.footprintMm
  return {
    x: TRIM.x + MARKER_CENTER_ON_BACK_MM.x - f / 2,
    y: TRIM.y + MARKER_CENTER_ON_BACK_MM.y - f / 2,
    w: f,
    h: f,
  }
}

export function buildBack(marker: MarkerDesign, art: Art, title: string): Face {
  const fp = markerFootprint(marker)
  const m = marker.marginMm
  return {
    title,
    width: FACE_WIDTH_MM,
    height: FACE_HEIGHT_MM,
    trim: TRIM,
    layers: [
      artLayer(art),
      {
        id: 'ar-marker',
        label: `AR marker (${marker.name})`,
        shapes: [
          { kind: 'rects', rects: [fp], fill: 'white' },
          { kind: 'rects', rects: markerRects(marker, fp.x + m, fp.y + m), fill: 'black' },
        ],
      },
      cutLayer(),
    ],
  }
}

/** Layout problems that would make a card unusable. */
export function layoutProblems(marker: MarkerDesign, plates: Rect[]): string[] {
  const problems: string[] = []
  const inside = (r: Rect) =>
    r.x >= TRIM.x - 1e-9 &&
    r.y >= TRIM.y - 1e-9 &&
    r.x + r.w <= TRIM.x + TRIM.w + 1e-9 &&
    r.y + r.h <= TRIM.y + TRIM.h + 1e-9
  const fp = markerFootprint(marker)
  if (!inside(fp))
    problems.push(
      `the marker footprint (${marker.footprintMm} mm) does not fit on the ${CARD_WIDTH_MM} × ${CARD_HEIGHT_MM} mm card`,
    )
  for (const plate of plates)
    if (!inside(plate)) problems.push(`the QR plate (${plate.w.toFixed(1)} mm) does not fit on the card`)
  return problems
}

/**
 * A guide for drawing the artwork: bleed, cut, safe area and the area the QR code or marker covers.
 * Open it in your illustration app, draw on a layer below the guides, then delete the guides.
 */
export function artTemplateSvg(slot: 'front' | 'back', keepOut: Rect, keepOutLabel: string): string {
  const W = FACE_WIDTH_MM
  const H = FACE_HEIGHT_MM
  const safe = {
    x: TRIM.x + SAFE_MARGIN_MM,
    y: TRIM.y + SAFE_MARGIN_MM,
    w: TRIM.w - 2 * SAFE_MARGIN_MM,
    h: TRIM.h - 2 * SAFE_MARGIN_MM,
  }
  const label = (x: number, y: number, text: string, color: string, anchor = 'start') =>
    `<text x="${x}" y="${y}" font-family="Helvetica, Arial, sans-serif" font-size="1.6" fill="${color}" text-anchor="${anchor}">${escapeXml(text)}</text>`
  const kx = keepOut.x + keepOut.w / 2
  const ky = keepOut.y + keepOut.h / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">
<title>Card ${slot} artwork template: ${W} × ${H} mm including ${BLEED_MM} mm bleed</title>
<g id="your-artwork" inkscape:groupmode="layer" inkscape:label="Your artwork">
<rect width="${W}" height="${H}" fill="#f4f1ea"/>
</g>
<g id="guides" inkscape:groupmode="layer" inkscape:label="Guides (delete before export)">
<path d="M0 0H${W}V${H}H0Z M${TRIM.x} ${TRIM.y}V${TRIM.y + TRIM.h}H${TRIM.x + TRIM.w}V${TRIM.y}Z" fill="#ff4d4d" fill-opacity="0.18" fill-rule="evenodd"/>
<rect x="${TRIM.x}" y="${TRIM.y}" width="${TRIM.w}" height="${TRIM.h}" rx="${CARD_CORNER_RADIUS_MM}" fill="none" stroke="${INK_RGB.cut}" stroke-width="0.2"/>
<rect x="${safe.x}" y="${safe.y}" width="${safe.w}" height="${safe.h}" fill="none" stroke="#1c9bd6" stroke-width="0.15" stroke-dasharray="0.8 0.6"/>
<rect x="${keepOut.x}" y="${keepOut.y}" width="${keepOut.w}" height="${keepOut.h}" fill="#7a7a7a" fill-opacity="0.35" stroke="#555" stroke-width="0.15"/>
${label(kx, ky - 0.6, keepOutLabel, '#222', 'middle')}
${label(kx, ky + 1.6, 'printed on top of your art', '#222', 'middle')}
${label(1, 2.1, `Red band = ${BLEED_MM} mm bleed: extend the artwork to the outer edge (${W} × ${H} mm)`, '#b00020')}
${label(1, H - 0.9, `Magenta = cut (${CARD_WIDTH_MM} × ${CARD_HEIGHT_MM} mm, ${CARD_CORNER_RADIUS_MM} mm corners)  ·  Dashed blue = safe area, keep text inside`, '#333')}
</g>
</svg>
`
}
