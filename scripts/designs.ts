/**
 * npm run designs
 * Writes 30 card fronts, one per page at card size, each on a different Aura gradient, with
 * "Merry Christmas!" in Henny Penny, the card's number (01–30, in a circle, JetBrains Mono) and the
 * QR code, in two orientations:
 *   print/designs-landscape.pdf  85.6 × 54 mm: the four steps bottom left with the number above
 *                                them, the QR code bottom right
 *   print/designs-portrait.pdf   54 × 85.6 mm, no steps: the headline at the top, the number at the
 *                                bottom, the QR code centred between them
 *
 * Needs a local Chrome (or Chromium; set CHROME_PATH to use another one). The gradients rely on CSS
 * blur and blend modes, so Chrome draws each one and the screenshot goes into the PDF at 600 dpi;
 * the text and QR code stay vector.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { CARD_HEIGHT_MM, CARD_WIDTH_MM } from '../src/card/geometry.ts'
import { CardsFileError, parseCardsFile } from '../src/cards.ts'
import { Browser, findChrome } from './designs/chrome.ts'
import { GRADIENTS, type AuraGradient } from './designs/gradients.ts'
import {
  BACKGROUND_CSS_LONG_SIDE,
  backgroundHtml,
  cardFonts,
  cardsHtml,
  type CardLayout,
  type CardPage,
} from './designs/render.ts'
import { escapeXml } from './print/face.ts'
import { QR_INSET_MM, QR_SIZE_MM, qrPlate, TRIM } from './print/faces.ts'
import { encodeQr, qrRects } from './print/qr.ts'

/** Resolution of the gradient images in the PDF. */
const BACKGROUND_DPI = 600
const JPEG_QUALITY = 92

const HEADLINE = 'Merry Christmas!'
const STEPS = ['Scan QR', 'Give camera permission', 'Flip the card', 'Point the camera']
/** Printed in a small circle: 01 to 30, in the order of DESIGNS. */
const cardNumber = (i: number) => String(i + 1).padStart(2, '0')

/**
 * One design per gradient, in this order. Text is white unless `headlineInk` says otherwise, for a
 * gradient that's light behind the headline.
 */
interface Design {
  gradient: string
  headlineInk?: string
}
const DESIGNS: Design[] = [
  // Light at the top, deep blue at the bottom: the headline takes the gradient's own darkest blue.
  { gradient: 'midnight-sapphire', headlineInk: '#14193c' },
  { gradient: 'aurora-borealis' },
  { gradient: 'aurora-beams' },
  { gradient: 'phantom-arc' },
  { gradient: 'vercel-edge-glow' },
  { gradient: 'blood-aurora' },
  { gradient: 'prism-spectral-edge' },
  { gradient: 'deep-lagoon' },
  { gradient: 'eclipse-flare' },
  { gradient: 'arctic-dawn' },
  { gradient: 'mesh-ember-dusk' },
  { gradient: 'nebula-cosmic-dust' },
  { gradient: 'void-serpent' },
  { gradient: 'nebula-plasma' },
  { gradient: 'vercel-core' },
  { gradient: 'galactic-bloom' },
  { gradient: 'nebula-arctic-ice' },
  { gradient: 'nebula-witch-brew' },
  { gradient: 'nebula-cobalt-dream' },
  { gradient: 'nebula-sunset-orchid' },
  { gradient: 'prism-refract' },
  { gradient: 'prism-polaris' },
  { gradient: 'prism-aurora-glass' },
  { gradient: 'prism-dark-spectrum' },
  { gradient: 'prism-borealis-shard' },
  { gradient: 'grain-copper-patina' },
  { gradient: 'glass-prism-window' },
  { gradient: 'glass-neon-refraction' },
  { gradient: 'flux-volcanic-glass' },
  { gradient: 'chrome-inferno' },
]

const root = resolve(import.meta.dirname, '..')
const rel = (p: string) => relative(process.cwd(), p) || p
const warnings: string[] = []

function fail(message: string): never {
  console.error(`✗ ${message}`)
  process.exit(1)
}

/**
 * Chrome rounds a PDF page up to whole 1/300 inch (85.6 mm becomes 85.68 mm), drawing the card from
 * the page's bottom-left corner and leaving the extra as a strip along the top and right. Put the
 * page boxes back to the card size from that corner. The replacement is padded to the same length
 * so the cross-reference offsets stay valid.
 */
function fixPageSize(pdf: Buffer, widthMm: number, heightMm: number): { pdf: Buffer; fixed: number } {
  const pt = (mm: number) => (mm / 25.4) * 72
  const text = pdf.toString('latin1')
  let fixed = 0
  const out = text.replace(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g, (match, w: string, h: string) => {
    const pageW = Number(w)
    const pageH = Number(h)
    if (
      pageW < pt(widthMm) - 0.01 ||
      pageW - pt(widthMm) > 1 ||
      pageH < pt(heightMm) - 0.01 ||
      pageH - pt(heightMm) > 1
    )
      return match
    const num = (n: number) =>
      n
        .toFixed(3)
        .replace(/\.?0+$/, '')
        .replace(/^0\./, '.')
    const box = `/MediaBox [0 0 ${num(pt(widthMm))} ${num(pt(heightMm))}]`
    if (box.length > match.length) return match
    fixed++
    return box.padEnd(match.length, ' ')
  })
  return { pdf: Buffer.from(out, 'latin1'), fixed }
}

// Inputs
const byId = new Map(GRADIENTS.map((g) => [g.id, g]))
const designs = DESIGNS.map((d) => {
  const gradient = byId.get(d.gradient)
  if (!gradient) fail(`designs: unknown gradient "${d.gradient}"`)
  return { ...d, gradient }
})
if (new Set(designs.map((d) => d.gradient.id)).size !== designs.length)
  fail('designs: a gradient is used twice')

let baseUrl: string
try {
  baseUrl = parseCardsFile(JSON.parse(readFileSync(join(root, 'cards.json'), 'utf8'))).baseUrl
} catch (err) {
  if (err instanceof CardsFileError) fail(`cards.json\n  - ${err.problems.join('\n  - ')}`)
  fail(`Could not read cards.json: ${(err as Error).message}`)
}
const qrUrl = baseUrl.replace(/\/*$/, '/')
const host = new URL(qrUrl).hostname
if (/^(?:.*\.)?example\.(?:com|org|net)$/.test(host) || host === 'localhost')
  warnings.push(
    `cards.json "baseUrl" is ${baseUrl}: the QR codes will not open your app. Set it to your deployed URL and run this again.`,
  )

const chrome = findChrome()
if (!chrome)
  fail(
    process.env.CHROME_PATH
      ? `CHROME_PATH (${process.env.CHROME_PATH}) does not exist`
      : 'Chrome not found. Install Google Chrome or set CHROME_PATH to a Chrome/Chromium executable.',
  )

const fonts = cardFonts()
for (const f of fonts.missing) warnings.push(`font not found, using a fallback: ${f}`)

// QR code: the same symbol in both orientations, opening the app.
const qr = encodeQr(qrUrl)
const plateSize = qrPlate(qr).w
/** Text inset from the cut on every side: the QR plate's inset, so the frame is even all round. */
const MARGIN_MM = QR_INSET_MM
const GAP_MM = 3

interface Variant {
  name: 'landscape' | 'portrait'
  widthMm: number
  heightMm: number
  headline: string[]
  layout: CardLayout
}

function variant(name: Variant['name']): Variant {
  if (name === 'landscape') {
    // Bottom right, where the print-shop fronts (npm run cards) have it; steps bottom left, ending
    // level with the plate's bottom edge.
    const artboard = qrPlate(qr)
    const plate = { ...artboard, x: artboard.x - TRIM.x, y: artboard.y - TRIM.y }
    return {
      name,
      widthMm: CARD_WIDTH_MM,
      heightMm: CARD_HEIGHT_MM,
      headline: [HEADLINE],
      layout: {
        widthMm: CARD_WIDTH_MM,
        heightMm: CARD_HEIGHT_MM,
        marginMm: MARGIN_MM,
        gapMm: GAP_MM,
        plate,
        steps: { align: 'margin', baselineMm: plate.y + plate.h, maxRightMm: plate.x - GAP_MM },
        number: { at: 'above-steps' },
      },
    }
  }
  // No steps: one centred column, the headline on two lines at the top, the card number at the
  // bottom, and the QR code centred between them. layoutCards() works out the plate's y.
  const W = CARD_HEIGHT_MM
  const H = CARD_WIDTH_MM
  const plate = { x: (W - plateSize) / 2, y: 0, w: plateSize, h: plateSize }
  return {
    name,
    widthMm: W,
    heightMm: H,
    headline: HEADLINE.split(' '),
    layout: {
      widthMm: W,
      heightMm: H,
      marginMm: MARGIN_MM,
      gapMm: GAP_MM,
      plate,
      stack: true,
      number: { at: 'under-plate' },
    },
  }
}

function qrMarkup(plate: CardLayout['plate']): string {
  const quiet = (plate.w - QR_SIZE_MM) / 2
  const modules = qrRects(qr, plate.x + quiet, plate.y + quiet, QR_SIZE_MM)
  const r = (n: number) => +n.toFixed(4)
  return `<g class="qr" aria-label="QR code: ${escapeXml(qrUrl)}"><rect x="${r(plate.x)}" y="${r(plate.y)}" width="${r(plate.w)}" height="${r(plate.h)}" rx="1.5" fill="#fff"/><path fill="#000" shape-rendering="crispEdges" d="${modules.map((m) => `M${r(m.x)} ${r(m.y)}h${r(m.w)}v${r(m.h)}h${r(-m.w)}z`).join('')}"/></g>`
}

// Render
mkdirSync(join(root, 'print'), { recursive: true })
// designs.pdf was the landscape file before there were two orientations.
rmSync(join(root, 'print', 'designs.pdf'), { force: true })
const work = mkdtempSync(join(tmpdir(), 'mcar-designs-'))
const browser = await Browser.launch(chrome)
try {
  const page = await browser.newPage()
  for (const v of [variant('landscape'), variant('portrait')]) {
    const { widthMm: W, heightMm: H } = v
    const long = Math.max(W, H)
    const cssWidth = Math.round((BACKGROUND_CSS_LONG_SIDE * W) / long)
    const cssHeight = Math.round((BACKGROUND_CSS_LONG_SIDE * H) / long)
    const pixelWidth = Math.round((W / 25.4) * BACKGROUND_DPI)
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: cssWidth,
      height: cssHeight,
      deviceScaleFactor: pixelWidth / cssWidth,
      mobile: false,
    })

    const backgrounds = new Map<AuraGradient, string>()
    for (const [i, { gradient }] of designs.entries()) {
      process.stdout.write(`\r${v.name} gradients ${i + 1}/${designs.length} ${gradient.name.padEnd(20)}`)
      const html = join(work, `bg-${v.name}-${i}.html`)
      writeFileSync(html, backgroundHtml(gradient))
      await page.goto(pathToFileURL(html).href)
      await page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
      const { data } = await page.send<{ data: string }>('Page.captureScreenshot', {
        format: 'jpeg',
        quality: JPEG_QUALITY,
      })
      const jpg = join(work, `bg-${v.name}-${i}.jpg`)
      writeFileSync(jpg, Buffer.from(data, 'base64'))
      backgrounds.set(gradient, pathToFileURL(jpg).href)
    }
    process.stdout.write('\n')

    const qrSvg = qrMarkup(v.layout.plate)
    const pages: CardPage[] = designs.map(({ gradient, headlineInk }, i) => ({
      background: backgrounds.get(gradient)!,
      headline: v.headline.map(escapeXml),
      number: cardNumber(i),
      steps: STEPS.map(escapeXml),
      headlineInk: headlineInk ?? '#ffffff',
      ink: '#ffffff',
      qr: qrSvg,
      label: escapeXml(`${cardNumber(i)}, ${gradient.name}: ${HEADLINE}`),
    }))
    const cardsPath = join(work, `cards-${v.name}.html`)
    writeFileSync(
      cardsPath,
      cardsHtml(`Merry Christmas AR: 30 card designs (${v.name})`, fonts, v.layout, pages),
    )
    await page.send('Emulation.clearDeviceMetricsOverride')
    await page.goto(pathToFileURL(cardsPath).href)
    const sizes = await page.evaluate<{
      headlines: number[]
      steps: number | null
      problems: string[]
    }>('layoutCards()')
    warnings.push(...sizes.problems.map((p) => `${v.name}: ${p}`))

    const { stream } = await page.send<{ stream: string }>('Page.printToPDF', {
      preferCSSPageSize: true,
      printBackground: true,
      marginTop: 0,
      marginBottom: 0,
      marginLeft: 0,
      marginRight: 0,
      transferMode: 'ReturnAsStream',
    })
    const { pdf, fixed } = fixPageSize(await page.readStream(stream), W, H)
    if (fixed !== designs.length)
      warnings.push(
        `${v.name}: set the card size on ${fixed} of ${designs.length} pages; the others are slightly larger`,
      )
    const outPath = join(root, 'print', `designs-${v.name}.pdf`)
    writeFileSync(outPath, pdf)

    const headlineSizes = [...new Set(sizes.headlines)].join(', ')
    console.log(
      `${v.name}: ${designs.length} cards, ${W} × ${H} mm, headline ${headlineSizes} pt` +
        (sizes.steps === null ? ', no steps' : `, steps ${sizes.steps} pt`),
    )
    console.log(`  wrote ${rel(outPath)}  ${(statSync(outPath).size / 1024 / 1024).toFixed(1)} MB`)
  }
  console.log(
    `QR  ${qrUrl}   v${qr.version}, ${qr.size} modules, ${(QR_SIZE_MM / qr.size).toFixed(2)} mm each`,
  )
} finally {
  await browser.close()
  rmSync(work, { recursive: true, force: true })
}
for (const w of warnings) console.log(`! ${w}`)
