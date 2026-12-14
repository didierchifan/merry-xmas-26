/**
 * HTML for the two passes of npm run designs:
 *   1. backgroundHtml: one Aura gradient, drawn the way Aura draws it full screen, to be screenshotted
 *      at print resolution (blur and blend modes don't survive a PDF export as vectors).
 *   2. cardsHtml: every card as a PDF page at card size: the screenshot, then vector text and QR code.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AuraGradient } from './gradients.ts'

/**
 * CSS size of the card's long side when a background is drawn (portrait cards are drawn tall).
 * Aura's full-screen blur values (thumbnail blur × 3.6, see scaleBlurFull in its lib/gradients.ts)
 * are tuned for a desktop screen about this wide; keeping the long side fixed gives both
 * orientations the same softness.
 */
export const BACKGROUND_CSS_LONG_SIDE = 1440

const LIGHT_BACKDROP = '#faf8f2'
const DARK_BACKDROP = '#100e0b'

/** Aura's resolveBlendMode: on a light backdrop the lightening modes become multiply. */
function blendMode(mode: string, dark: boolean): string {
  if (dark) return mode
  return ['hard-light', 'soft-light', 'screen', 'overlay'].includes(mode) ? 'multiply' : mode
}

/** Aura's scaleBlurFull, desktop value. */
const fullBlur = (blur: number) => (blur <= 0 ? 0 : Math.min(260, Math.round(blur * 3.6)))

/** Aura's GrainOverlay: neutral grey fractal noise, overlay-blended. */
const GRAIN = `<div style="position:absolute;inset:0;mix-blend-mode:overlay;opacity:0.85"><svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="4" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0.181 0.608 0.061 0 0.075 0.181 0.608 0.061 0 0.075 0.181 0.608 0.061 0 0.075 0 0 0 1 0"/></filter><rect width="100%" height="100%" filter="url(#grain)"/></svg></div>`

export function backgroundHtml(g: AuraGradient): string {
  const layers = g.layers
    .map((l, i) => {
      const css = [
        `background-image:${l.background}`,
        `background-size:${l.backgroundSize ?? 'cover'}`,
        `mix-blend-mode:${blendMode(l.blendMode, g.dark)}`,
        fullBlur(l.blur) ? `filter:blur(${fullBlur(l.blur)}px)` : '',
        `opacity:${l.opacity ?? 1}`,
      ].filter(Boolean)
      return `#bg > .l${i} { ${css.join('; ')} }`
    })
    .join('\n')
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden }
#bg { position: absolute; inset: 0; overflow: hidden; isolation: isolate; background-color: ${g.dark ? DARK_BACKDROP : LIGHT_BACKDROP} }
#bg > div { position: absolute; inset: 0 }
${layers}
</style></head><body><div id="bg">${g.layers.map((_, i) => `<div class="l${i}"></div>`).join('')}${g.grain ? GRAIN : ''}</div></body></html>`
}

/* ── Card pages ── */

export interface CardFonts {
  css: string
  missing: string[]
}

/**
 * Fonts by file (SIL OFL, in ./fonts), so the PDF doesn't depend on what's installed: Henny Penny for
 * the headline, JetBrains Mono for the steps and the card number.
 */
export function cardFonts(): CardFonts {
  const faces: { family: string; file: string; weight: string }[] = [
    {
      family: 'Card Headline',
      file: join(import.meta.dirname, 'fonts/HennyPenny-Regular.ttf'),
      weight: '400',
    },
    {
      family: 'Card Mono',
      file: join(import.meta.dirname, 'fonts/JetBrainsMono[wght].ttf'),
      weight: '100 800',
    },
  ]
  const missing = faces.filter((f) => !existsSync(f.file)).map((f) => f.file)
  const css = faces
    .filter((f) => existsSync(f.file))
    .map(
      (f) =>
        `@font-face { font-family: '${f.family}'; src: url('${pathToFileURL(f.file).href}') format('truetype'); font-weight: ${f.weight}; font-style: normal }`,
    )
    .join('\n')
  return { css, missing }
}

/**
 * The card number's circle: outside diameter, and its gap to the steps or (unless the card is a
 * stack) the QR plate, in mm.
 */
const NUMBER_RING_MM = 5.6
const NUMBER_RING_GAP_MM = 2.5

export interface CardPage {
  /** Background screenshot, as a file: URL. */
  background: string
  /** Headline lines, card number and steps (drawn if the layout has them), already escaped. */
  headline: string[]
  number: string
  steps: string[]
  /** Colours of the headline (`headlineInk`) and of the steps and card number (`ink`). */
  headlineInk: string
  ink: string
  /** QR code SVG elements, in mm on the card. */
  qr: string
  label: string
}

export interface CardLayout {
  widthMm: number
  heightMm: number
  /**
   * Inset from the cut to the visible edges: left, right and top of the headline's glyphs, and the
   * bottom of the card number's circle on a stacked card.
   */
  marginMm: number
  /** Gap between the steps and the QR plate, and between the headline and the card number. */
  gapMm: number
  /**
   * The QR code's white plate, in mm from the card's top-left. With `stack`, layoutCards() works out
   * its y and moves the QR code there.
   */
  plate: { x: number; y: number; w: number; h: number }
  /**
   * Stack the headline, the plate and the card number (`number: under-plate`) in one column, from
   * the bottom up: the number's circle on the bottom margin, the plate the same distance above it,
   * and the headline centred between the plate and the top of the card. Without it, the headline
   * starts on the top margin and the plate stays where `plate` puts it.
   */
  stack?: boolean
  /** Where the steps go; leave it out for a card without them. */
  steps?: {
    /** The block of steps starts on the left margin, or is centred on the card. */
    align: 'margin' | 'centre'
    /** Baseline of the last step. */
    baselineMm: number
    /** The steps must end left of this. */
    maxRightMm: number
  }
  /** The card number's circle: just above the steps on their left edge, or centred under the plate. */
  number: { at: 'above-steps' } | { at: 'under-plate' }
}

/**
 * A single card page without text: the background screenshot with an SVG in mm over it (the card
 * back). Printed like cardsHtml's pages, with no layout step.
 */
export function plainCardHtml(
  title: string,
  widthMm: number,
  heightMm: number,
  background: string,
  svg: string,
): string {
  const W = widthMm
  const H = heightMm
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>
@page { size: ${W}mm ${H}mm; margin: 0 }
html, body { margin: 0; padding: 0; background: #000 }
.card {
  position: relative; width: ${W}mm; height: ${H}mm; overflow: hidden;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.bg, .overlay { position: absolute; left: 0; top: 0; display: block }
.bg { width: 100%; height: 100% }
</style></head><body>
<section class="card" aria-label="${title}">
  <img class="bg" src="${background}" alt="">
  <svg class="overlay" xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">${svg}</svg>
</section>
</body></html>`
}

/**
 * Each card's text, number and QR code are one SVG in mm, laid out by layoutCards() from the glyphs'
 * measured outlines (not line boxes, and with nothing snapped to CSS pixels):
 * - the headline's widest line spans the card with the same margin left, right and above its
 *   glyphs; each line is centred;
 * - the steps ("1. Scan QR"…), if the layout has them, are set at a normal line spacing, ending on
 *   `steps.baselineMm`;
 * - the card number sits in a small circle: just above the steps with its left edge on theirs, or
 *   centred under the QR code;
 * - on a stacked card, the QR code is moved to halfway between the headline and the card number.
 */
export function cardsHtml(title: string, fonts: CardFonts, layout: CardLayout, pages: CardPage[]): string {
  const { widthMm: W, heightMm: H } = layout
  const body = pages
    .map(
      (p) => `<section class="card" aria-label="${p.label}">
  <img class="bg" src="${p.background}" alt="">
  <svg class="overlay" xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" style="--headline-ink:${p.headlineInk}; --ink:${p.ink}">
    ${p.headline.map((l) => `<text class="headline">${l}</text>`).join('\n    ')}
    ${layout.steps ? p.steps.map((s, i) => `<text class="step">${i + 1}. ${s}</text>`).join('\n    ') : ''}
    <circle class="number-ring"/><text class="number">${p.number}</text>
    ${p.qr}
  </svg>
</section>`,
    )
    .join('\n')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>
${fonts.css}
@page { size: ${W}mm ${H}mm; margin: 0 }
html, body { margin: 0; padding: 0; background: #000 }
.card {
  position: relative; width: ${W}mm; height: ${H}mm; overflow: hidden; break-after: page;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.card:last-child { break-after: auto }
.bg, .overlay { position: absolute; left: 0; top: 0; display: block }
.bg { width: 100%; height: 100% }
.overlay text { font-synthesis: none }
.headline { fill: var(--headline-ink); font-family: 'Card Headline', fantasy, cursive; font-weight: 400 }
.step, .number { fill: var(--ink); font-family: 'Card Mono', ui-monospace, monospace }
.step { font-weight: 500 }
.number { font-weight: 600 }
.number-ring { fill: none; stroke: var(--ink) }
</style></head><body>
${body}
<script>
const L = ${JSON.stringify(layout)}
const HEADLINE = "'Card Headline'", MONO = "'Card Mono'"
const PT = 25.4 / 72
const HEADLINE_LINE = 1.15 // headline: baseline to baseline, × its size
const STEP_SIZE = 7 * PT // steps: 7 pt
const STEP_LINE = 1.5 // steps: baseline to baseline, × their size
const NUMBER_SIZE = 7.5 * PT // card number: 7.5 pt
const RING = ${NUMBER_RING_MM} // card number circle, outside diameter in mm
const RING_GAP = ${NUMBER_RING_GAP_MM} // card number circle to the first step's capitals, mm
const STROKE = 0.2 // circle outline, mm

const ctx = document.createElement('canvas').getContext('2d')
/** Glyph outline extents of a string, per 1 unit of font size. */
function ink(text, family, weight) {
  ctx.font = weight + ' 100px ' + family
  const m = ctx.measureText(text)
  return {
    left: m.actualBoundingBoxLeft / 100,
    right: m.actualBoundingBoxRight / 100,
    ascent: m.actualBoundingBoxAscent / 100,
    descent: m.actualBoundingBoxDescent / 100,
  }
}
function set(el, attrs) {
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, typeof v === 'number' ? +v.toFixed(4) : v)
}

window.layoutCards = async () => {
  await Promise.all(['400 10px ' + HEADLINE, '500 10px ' + MONO, '600 10px ' + MONO].map((f) => document.fonts.load(f)))
  await document.fonts.ready
  const s = STEP_SIZE
  const cap = ink('H', MONO, 500).ascent * s
  const problems = new Set()

  const headlineSizes = [...document.querySelectorAll('.overlay')].map((card) => {
    const lines = [...card.querySelectorAll('.headline')]
    const his = lines.map((l) => ink(l.textContent, HEADLINE, 400))
    const hs = (L.widthMm - 2 * L.marginMm) / Math.max(...his.map((hi) => hi.left + hi.right))
    // Baselines measured from the top of the headline's glyphs, and the glyphs' total height.
    const baselines = his.map((_, i) => his[0].ascent * hs + i * HEADLINE_LINE * hs)
    const headHeight = Math.max(...his.map((hi, i) => baselines[i] + hi.descent * hs))

    let top = L.marginMm
    let p = L.plate
    let ringGap = RING_GAP
    if (L.stack) {
      if (L.number.at !== 'under-plate') throw new Error('a stacked card has its number under the plate')
      ringGap = L.marginMm
      p = { ...p, y: L.heightMm - L.marginMm - RING - ringGap - p.h }
      top = (p.y - headHeight) / 2
      if (top < L.marginMm) problems.add('the headline crosses the top margin')
      set(card.querySelector('.qr'), { transform: 'translate(0 ' + +(p.y - L.plate.y).toFixed(4) + ')' })
    }
    lines.forEach((line, i) => {
      const hi = his[i]
      set(line, { 'font-size': hs, x: L.widthMm / 2 - ((hi.right - hi.left) / 2) * hs, y: top + baselines[i] })
    })
    const headBottom = top + headHeight
    if (headBottom > p.y - 1) problems.add('the headline comes within 1 mm of the QR code')

    // One x for every line keeps the monospace columns (numbers, dots) aligned.
    let block = null
    if (L.steps) {
      const steps = [...card.querySelectorAll('.step')]
      const inks = steps.map((t) => ink(t.textContent, MONO, 500))
      const maxLeft = Math.max(...inks.map((i) => i.left))
      const maxRight = Math.max(...inks.map((i) => i.right))
      const x = L.steps.align === 'margin' ? L.marginMm + maxLeft * s : L.widthMm / 2 - ((maxRight - maxLeft) / 2) * s
      if (x + maxRight * s > L.steps.maxRightMm) problems.add('the steps run into the QR code or the edge')
      const last = L.steps.baselineMm
      steps.forEach((t, i) => set(t, { 'font-size': s, x, y: last - (steps.length - 1 - i) * STEP_LINE * s }))
      block = { left: x - maxLeft * s, capTop: last - (steps.length - 1) * STEP_LINE * s - cap }
      if (block.capTop < headBottom + L.gapMm) problems.add('the steps run into the headline')
    }

    let ring
    if (L.number.at === 'under-plate') ring = { cx: p.x + p.w / 2, cy: p.y + p.h + ringGap + RING / 2 }
    else if (block) ring = { cx: block.left + RING / 2, cy: block.capTop - RING_GAP - RING / 2 }
    else throw new Error('the card number goes above the steps, but the card has no steps')
    if (ring.cy - RING / 2 < headBottom + L.gapMm) problems.add('the card number runs into the headline')
    if (ring.cy + RING / 2 > L.heightMm - L.marginMm) problems.add('the card number crosses the bottom margin')
    set(card.querySelector('.number-ring'), { ...ring, r: RING / 2 - STROKE / 2, 'stroke-width': STROKE })
    const num = card.querySelector('.number')
    const ni = ink(num.textContent, MONO, 600)
    set(num, {
      'font-size': NUMBER_SIZE,
      x: ring.cx - ((ni.right - ni.left) / 2) * NUMBER_SIZE,
      y: ring.cy + ((ni.ascent - ni.descent) / 2) * NUMBER_SIZE,
    })
    return hs
  })
  const pt = (mm) => Math.round((mm / PT) * 100) / 100
  return { headlines: headlineSizes.map(pt), steps: L.steps ? pt(s) : null, problems: [...problems] }
}
</script>
</body></html>`
}
