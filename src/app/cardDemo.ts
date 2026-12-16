/**
 * The greeting's card animation: card 01 as it's printed lies front up on a table, flips over, a
 * phone comes over it and finds the marker; then it turns back and starts again. What the phone
 * shows then is left for the real thing. Every card looks like this: the fronts are all the same, and
 * only the marker and the number on the back differ, too small to tell here.
 *
 * The faces are drawn from the same numbers as the print files (scripts/designs.ts,
 * scripts/designs/render.ts, scripts/print/faces.ts). The motion is CSS (style.css, "card demo"):
 * transforms and opacity only, so it runs off the main thread, and it stops with the greeting hidden.
 */
import rawDesign from '../../marker/marker.json'
import { CARD_CORNER_RADIUS_MM, CARD_HEIGHT_MM, CARD_WIDTH_MM } from '../card/geometry.ts'
import { markerPathData, parseMarkerSet } from '../marker/design.ts'
import cardQr from './card-qr.json'

const design = parseMarkerSet(rawDesign).markers[0]

const W = CARD_WIDTH_MM
const H = CARD_HEIGHT_MM

/** Corner radius of the white plates, the QR code's and the marker's (PLATE_RADIUS_MM in scripts/designs.ts). */
const PLATE_RADIUS_MM = 1.5
/**
 * The cards' frame, which the back's number circle sits on, and the front's QR code (QR_INSET_MM,
 * QR_SIZE_MM, QR_QUIET_MODULES in scripts/print/faces.ts).
 */
const MARGIN_MM = 4
const QR_SIZE_MM = 22
const QR_QUIET_MODULES = 4
/** The card number's circle on the back (NUMBER_RING_MM in scripts/designs/render.ts) and its 7.5 pt number. */
const RING_MM = 5.6
const RING_STROKE_MM = 0.2
const NUMBER_SIZE_MM = (7.5 * 25.4) / 72
/**
 * The headline, "Merry / X-mas!": its size and baselines as layoutCards() sets them on the final
 * front (print/designs-final.pdf), the wider line filling the card inside the margins.
 */
const HEADLINE_SIZE_MM = 14.05
const HEADLINE_BASELINES_MM = [18.62, 34.78]

/**
 * The final card's gradient, Aura's "Refract" (FINAL_GRADIENT in scripts/designs.ts), as style.css
 * draws it behind the page: the colour band and its white sheen, stops at 0–1 along the gradient.
 */
const REFRACT_BAND: [number, string, number][] = [
  [0.25, '#22d3ee', 0],
  [0.34, '#22d3ee', 1],
  [0.4, '#3b82f6', 1],
  [0.46, '#8b5cf6', 1],
  [0.52, '#ec4899', 1],
  [0.58, '#f59e0b', 1],
  [0.64, '#22c55e', 1],
  [0.74, '#22c55e', 0],
]
const REFRACT_SHEEN: [number, string, number][] = [
  [0.34, '#fff', 0],
  [0.47, '#fff', 0.26],
  [0.53, '#fff', 0.05],
  [0.67, '#fff', 0],
]

const num = (n: number) => +n.toFixed(3)
const stops = (list: [number, string, number][]) =>
  list
    .map(([at, color, alpha]) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${alpha}"/>`)
    .join('')

/** One face of the card: the final gradient, a faint edge, and `content` on top (mm, from the top-left). */
function faceSvg(id: string, content: string): string {
  // CSS's 135deg gradient line: through the centre, pointing down-right, as long as the corners need.
  const reach = ((W + H) / 2) * Math.SQRT1_2 * Math.SQRT1_2
  const line = `gradientUnits="userSpaceOnUse" x1="${num(W / 2 - reach)}" y1="${num(H / 2 - reach)}" x2="${num(W / 2 + reach)}" y2="${num(H / 2 + reach)}"`
  // The card's background was drawn with its long side 1440 CSS px and Aura's blur × 3.6
  // (scripts/designs/render.ts); the same blur here, in mm.
  const blur = (aura: number) => num((aura * 3.6 * Math.max(W, H)) / 1440)
  return (
    `<svg viewBox="0 0 ${W} ${H}">` +
    `<defs>` +
    `<clipPath id="${id}-clip"><rect width="${W}" height="${H}" rx="${CARD_CORNER_RADIUS_MM}"/></clipPath>` +
    `<linearGradient id="${id}-band" ${line}>${stops(REFRACT_BAND)}</linearGradient>` +
    `<linearGradient id="${id}-sheen" ${line}>${stops(REFRACT_SHEEN)}</linearGradient>` +
    `<filter id="${id}-blur-band"><feGaussianBlur stdDeviation="${blur(42)}"/></filter>` +
    `<filter id="${id}-blur-sheen"><feGaussianBlur stdDeviation="${blur(14)}"/></filter>` +
    `</defs>` +
    `<g clip-path="url(#${id}-clip)">` +
    `<rect width="${W}" height="${H}" fill="#100e0b"/>` +
    `<rect width="${W}" height="${H}" fill="url(#${id}-band)" opacity="0.68" filter="url(#${id}-blur-band)"/>` +
    `<rect width="${W}" height="${H}" fill="url(#${id}-sheen)" opacity="0.9" filter="url(#${id}-blur-sheen)"/>` +
    // A faint edge, so the dark card still reads against the dark page.
    `<rect width="${W}" height="${H}" rx="${CARD_CORNER_RADIUS_MM}" fill="none" stroke="#fff" stroke-opacity="0.2" stroke-width="0.8"/>` +
    `</g>` +
    content +
    `</svg>`
  )
}

/** The front (print/designs-final.pdf), the same on every card: the headline and the QR code on its plate. */
function frontSvg(): string {
  // As layoutCards() stacks it: the plate as far from the bottom as from the sides.
  const plate = QR_SIZE_MM * (1 + (2 * QR_QUIET_MODULES) / cardQr.size)
  const px = (W - plate) / 2
  const py = H - px - plate
  const quiet = (plate - QR_SIZE_MM) / 2
  const headline = ['Merry', 'X-mas!']
    .map(
      (line, i) =>
        `<text x="${W / 2}" y="${HEADLINE_BASELINES_MM[i]}" text-anchor="middle" font-family="'Card Headline', serif" font-size="${HEADLINE_SIZE_MM}" fill="#fff">${line}</text>`,
    )
    .join('')
  return faceSvg(
    'card-front',
    headline +
      `<rect x="${num(px)}" y="${num(py)}" width="${num(plate)}" height="${num(plate)}" rx="${PLATE_RADIUS_MM}" fill="#fff"/>` +
      `<path transform="translate(${num(px + quiet)} ${num(py + quiet)}) scale(${num(QR_SIZE_MM / cardQr.size)})" d="${cardQr.path}" fill="#000"/>`,
  )
}

/**
 * Card 01's back (print/designs-final-back.pdf): its marker on the white plate in the middle, and its
 * number in a circle at the bottom, the circle on the margin.
 */
function backSvg(): string {
  const f = design.footprintMm
  const x = (W - f) / 2
  const y = (H - f) / 2
  const cy = H - MARGIN_MM - RING_MM / 2
  return faceSvg(
    'card-back',
    `<rect x="${num(x)}" y="${num(y)}" width="${f}" height="${f}" rx="${PLATE_RADIUS_MM}" fill="#fff"/>` +
      `<path d="${markerPathData(design, x + design.marginMm, y + design.marginMm)}" fill="#000"/>` +
      `<circle cx="${W / 2}" cy="${num(cy)}" r="${num(RING_MM / 2 - RING_STROKE_MM / 2)}" fill="none" stroke="#fff" stroke-width="${RING_STROKE_MM}"/>` +
      `<text x="${W / 2}" y="${num(cy)}" text-anchor="middle" dominant-baseline="central" font-family="'JetBrains Mono', monospace" font-weight="600" font-size="${num(NUMBER_SIZE_MM)}" fill="#fff">01</text>`,
  )
}

/** The phone's view locking onto the marker: four corners around its plate. */
const LOCK_SVG =
  '<svg class="demo-lock" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M3 22V3h19M78 3h19v19M97 78v19H78M22 97H3V78"/></svg>'

/**
 * The phone, outlined at an iPhone 16's size (71.6 × 147.6 mm, its corners about 11 mm): the body, the
 * Dynamic Island, the action and volume buttons on the left and the side button on the right. In mm,
 * the viewBox 2:1 with room for the buttons and the line; the line stays 2.5 CSS px however big.
 */
const PHONE = { w: 71.6, h: 147.6, r: 11 }
const ISLAND = { w: 20.8, h: 6.1, top: 3.4 }
/** Side (-1 left, 1 right), top and length of each button, in mm. */
const BUTTONS: [number, number, number][] = [
  [-1, 27, 6],
  [-1, 40, 11],
  [-1, 54, 11],
  [1, 44, 17],
]
const PHONE_SVG =
  `<svg class="demo-phone" viewBox="-1.6 -1 74.8 149.6">` +
  `<rect width="${PHONE.w}" height="${PHONE.h}" rx="${PHONE.r}" fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke"/>` +
  `<rect x="${num((PHONE.w - ISLAND.w) / 2)}" y="${ISLAND.top}" width="${ISLAND.w}" height="${ISLAND.h}" rx="${ISLAND.h / 2}" fill="currentColor"/>` +
  BUTTONS.map(
    ([side, top, length]) =>
      `<rect x="${side < 0 ? -1.4 : num(PHONE.w + 0.4)}" y="${top}" width="1" height="${length}" rx="0.5" fill="currentColor"/>`,
  ).join('') +
  `</svg>`

/**
 * The scene, laid out in style.css: a table tilted away from the viewer with the card on it (a lift
 * around a turn around the two faces), its shadow and the lock in the table's plane, and the phone in
 * front.
 */
export function cardDemoHtml(): string {
  return (
    `<div class="card-demo" aria-hidden="true">` +
    `<div class="demo-table">` +
    `<div class="demo-shadow"></div>` +
    `<div class="demo-lift"><div class="demo-card">` +
    `<div class="demo-face demo-front">${frontSvg()}</div>` +
    `<div class="demo-face demo-back">${backSvg()}</div>` +
    `</div></div>` +
    LOCK_SVG +
    `</div>` +
    PHONE_SVG +
    `</div>`
  )
}
