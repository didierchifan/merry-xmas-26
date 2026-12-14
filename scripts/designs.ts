/**
 * npm run designs
 * Writes card fronts, one per page at card size, with "Merry Christmas!" in Henny Penny, the card's
 * number (01, 02…, in a circle, JetBrains Mono) and the QR code:
 *   print/designs-final.pdf      the final fronts: one per card in cards.json, in the portrait
 *                                layout, all on the FINAL_GRADIENT
 *   print/designs-final-back.pdf the back, the same for every card: the FINAL_GRADIENT with a white
 *                                plate centred on it, the size of the marker's footprint, for the
 *                                marker sticker
 *   print/markers-a4.pdf         the marker stickers, one per card, 30 to an A4 page: each with its
 *                                card number and name, to cut out and stick on the plate
 * and the 30 designs they were chosen from, each on a different Aura gradient:
 *   print/designs-landscape.pdf  85.6 × 54 mm: the four steps bottom left with the number above
 *                                them, the QR code bottom right
 *   print/designs-portrait.pdf   54 × 85.6 mm, no steps: the number at the bottom, the QR code just
 *                                above it, the headline centred above the QR code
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
import {
  analyzeMarkerSet,
  MarkerDesignError,
  markerNumber,
  parseMarkerSet,
  type MarkerSet,
} from '../src/marker/design.ts'
import { Browser, findChrome } from './designs/chrome.ts'
import { GRADIENTS, type AuraGradient } from './designs/gradients.ts'
import { A4_MM, markerSheet, sheetHtml } from './designs/markerSheet.ts'
import {
  BACKGROUND_CSS_LONG_SIDE,
  backgroundHtml,
  cardFonts,
  cardsHtml,
  plainCardHtml,
  type CardLayout,
  type CardPage,
} from './designs/render.ts'
import { escapeXml } from './print/face.ts'
import { QR_INSET_MM, QR_SIZE_MM, qrPlate } from './print/faces.ts'
import { encodeQr, qrRects } from './print/qr.ts'

/** Resolution of the gradient images in the PDF. */
const BACKGROUND_DPI = 600
const JPEG_QUALITY = 92

const HEADLINE = 'Merry Christmas!'
const STEPS = ['Scan QR', 'Give camera permission', 'Flip the card', 'Point the camera']
/** Printed in a small circle: 01, 02… in page order; also the card's marker number (and id). */
const cardNumber = markerNumber

/**
 * The final fronts, one per card in cards.json, all in the portrait layout on this gradient
 * (design 21).
 */
const FINAL_GRADIENT = 'prism-refract'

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
 * Chrome rounds a PDF page to whole 1/300 inch (85.6 mm becomes 85.68 mm, A4's 210 mm 209.89 mm). Put
 * the page boxes back to the exact size, keeping the top-left corner where the page is drawn. The
 * replacement is padded to the same length so the cross-reference offsets stay valid.
 */
function fixPageSize(pdf: Buffer, widthMm: number, heightMm: number): { pdf: Buffer; fixed: number } {
  const pt = (mm: number) => (mm / 25.4) * 72
  const text = pdf.toString('latin1')
  let fixed = 0
  const out = text.replace(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g, (match, w: string, h: string) => {
    const pageW = Number(w)
    const pageH = Number(h)
    if (Math.abs(pageW - pt(widthMm)) > 1 || Math.abs(pageH - pt(heightMm)) > 1) return match
    const num = (n: number) =>
      n
        .toFixed(3)
        .replace(/\.?0+$/, '')
        .replace(/^0\./, '.')
    const box = `/MediaBox [0 ${num(pageH - pt(heightMm))} ${num(pt(widthMm))} ${num(pageH)}]`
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
const finalDesign =
  designs.find((d) => d.gradient.id === FINAL_GRADIENT) ??
  fail(`designs: FINAL_GRADIENT "${FINAL_GRADIENT}" is not in DESIGNS`)

let baseUrl: string
/** Names by card number ("01" → "Deli"), for the marker sheet. */
let names: Map<string, string>
/** How many final fronts to print, numbered 01, 02…: one per card. */
let finalCards: number
try {
  const cardsFile = parseCardsFile(JSON.parse(readFileSync(join(root, 'cards.json'), 'utf8')))
  baseUrl = cardsFile.baseUrl
  names = new Map(cardsFile.cards.map((c) => [c.id, c.name]))
  finalCards = cardsFile.cards.length
} catch (err) {
  if (err instanceof CardsFileError) fail(`cards.json\n  - ${err.problems.join('\n  - ')}`)
  fail(`Could not read cards.json: ${(err as Error).message}`)
}
/** The card markers, one per card (marker/marker.json): for the back plate and the sticker sheet. */
let markers: MarkerSet
try {
  markers = parseMarkerSet(JSON.parse(readFileSync(join(root, 'marker/marker.json'), 'utf8')))
  const errors = analyzeMarkerSet(markers).issues.filter((i) => i.level === 'error')
  if (errors.length)
    fail(`marker/marker.json: ${errors.map((e) => e.message).join('; ')}. Run npm run marker:check.`)
} catch (err) {
  if (err instanceof MarkerDesignError) fail(`marker/marker.json\n  - ${err.problems.join('\n  - ')}`)
  fail(`Could not read marker/marker.json: ${(err as Error).message}`)
}
/**
 * White plate on the back for the marker sticker: the markers' footprint (the black square plus
 * its white margin), so the plate gives the tracker its margin even if the sticker is only the
 * black square.
 */
const BACK_PLATE_MM = markers.footprintMm
if (BACK_PLATE_MM > CARD_WIDTH_MM)
  fail(`the marker footprint (${BACK_PLATE_MM} mm) is wider than the card (${CARD_WIDTH_MM} mm)`)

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
/** Corner radius of the white plates: the QR code's on the front, the marker's on the back. */
const PLATE_RADIUS_MM = 1.5

interface Variant {
  name: 'landscape' | 'portrait'
  widthMm: number
  heightMm: number
  headline: string[]
  layout: CardLayout
}

/** The card's sides: portrait is the card as geometry.ts has it, landscape is it turned. */
const LONG_MM = Math.max(CARD_WIDTH_MM, CARD_HEIGHT_MM)
const SHORT_MM = Math.min(CARD_WIDTH_MM, CARD_HEIGHT_MM)

function variant(name: Variant['name']): Variant {
  if (name === 'landscape') {
    // QR code bottom right, inset like the print-shop fronts (npm run cards); steps bottom left,
    // ending level with the plate's bottom edge.
    const plate = {
      x: LONG_MM - QR_INSET_MM - plateSize,
      y: SHORT_MM - QR_INSET_MM - plateSize,
      w: plateSize,
      h: plateSize,
    }
    return {
      name,
      widthMm: LONG_MM,
      heightMm: SHORT_MM,
      headline: [HEADLINE],
      layout: {
        widthMm: LONG_MM,
        heightMm: SHORT_MM,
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
  const W = SHORT_MM
  const H = LONG_MM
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
  return `<g class="qr" aria-label="QR code: ${escapeXml(qrUrl)}"><rect x="${r(plate.x)}" y="${r(plate.y)}" width="${r(plate.w)}" height="${r(plate.h)}" rx="${PLATE_RADIUS_MM}" fill="#fff"/><path fill="#000" shape-rendering="crispEdges" d="${modules.map((m) => `M${r(m.x)} ${r(m.y)}h${r(m.w)}v${r(m.h)}h${r(-m.w)}z`).join('')}"/></g>`
}

/** One PDF: a layout, and the design of each card in it, in page order. */
interface Output {
  file: string
  title: string
  variant: Variant
  cards: (typeof designs)[number][]
}
const outputs: Output[] = [
  {
    file: 'designs-final.pdf',
    title: 'card fronts',
    variant: variant('portrait'),
    cards: Array.from({ length: finalCards }, () => finalDesign),
  },
  {
    file: 'designs-landscape.pdf',
    title: '30 card designs (landscape)',
    variant: variant('landscape'),
    cards: designs,
  },
  {
    file: 'designs-portrait.pdf',
    title: '30 card designs (portrait)',
    variant: variant('portrait'),
    cards: designs,
  },
]

// Render
mkdirSync(join(root, 'print'), { recursive: true })
// designs.pdf was the landscape file before there were two orientations.
rmSync(join(root, 'print', 'designs.pdf'), { force: true })
const work = mkdtempSync(join(tmpdir(), 'mcar-designs-'))
const browser = await Browser.launch(chrome)
try {
  const page = await browser.newPage()
  /** Background images by orientation and gradient, drawn once each. */
  const backgrounds = new Map<string, string>()
  const bgKey = (v: Variant, g: AuraGradient) => `${v.name}-${g.id}`

  /** Screenshots the gradients that aren't drawn yet in this orientation. */
  const drawBackgrounds = async (v: Variant, gradients: AuraGradient[]) => {
    const { widthMm: W, heightMm: H } = v
    const todo = [...new Set(gradients)].filter((g) => !backgrounds.has(bgKey(v, g)))
    if (todo.length) {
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
      for (const [i, gradient] of todo.entries()) {
        process.stdout.write(`\r${v.name} gradients ${i + 1}/${todo.length} ${gradient.name.padEnd(20)}`)
        const key = bgKey(v, gradient)
        const html = join(work, `bg-${key}.html`)
        writeFileSync(html, backgroundHtml(gradient))
        await page.goto(pathToFileURL(html).href)
        await page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
        const { data } = await page.send<{ data: string }>('Page.captureScreenshot', {
          format: 'jpeg',
          quality: JPEG_QUALITY,
        })
        const jpg = join(work, `bg-${key}.jpg`)
        writeFileSync(jpg, Buffer.from(data, 'base64'))
        backgrounds.set(key, pathToFileURL(jpg).href)
      }
      process.stdout.write('\n')
      await page.send('Emulation.clearDeviceMetricsOverride')
    }
  }

  /** Prints the loaded page to print/<file>, at the card size, and returns its path. */
  const savePdf = async (file: string, W: number, H: number, pageCount: number) => {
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
    if (fixed !== pageCount)
      warnings.push(
        `${file}: set the card size on ${fixed} of ${pageCount} pages; the others are slightly larger`,
      )
    const outPath = join(root, 'print', file)
    writeFileSync(outPath, pdf)
    return outPath
  }
  const mb = (path: string) => `${(statSync(path).size / 1024 / 1024).toFixed(1)} MB`

  for (const out of outputs) {
    const { variant: v, cards } = out
    const { widthMm: W, heightMm: H } = v
    await drawBackgrounds(
      v,
      cards.map((c) => c.gradient),
    )

    const qrSvg = qrMarkup(v.layout.plate)
    const pages: CardPage[] = cards.map(({ gradient, headlineInk }, i) => ({
      background: backgrounds.get(bgKey(v, gradient))!,
      headline: v.headline.map(escapeXml),
      number: cardNumber(i),
      steps: STEPS.map(escapeXml),
      headlineInk: headlineInk ?? '#ffffff',
      ink: '#ffffff',
      qr: qrSvg,
      label: escapeXml(`${cardNumber(i)}, ${gradient.name}: ${HEADLINE}`),
    }))
    const cardsPath = join(work, out.file.replace(/\.pdf$/, '.html'))
    writeFileSync(cardsPath, cardsHtml(`Merry Christmas AR: ${out.title}`, fonts, v.layout, pages))
    await page.goto(pathToFileURL(cardsPath).href)
    const sizes = await page.evaluate<{
      headlines: number[]
      steps: number | null
      problems: string[]
    }>('layoutCards()')
    warnings.push(...sizes.problems.map((p) => `${out.file}: ${p}`))
    const outPath = await savePdf(out.file, W, H, cards.length)

    const gradientCount = new Set(cards.map((c) => c.gradient)).size
    const headlineSizes = [...new Set(sizes.headlines)].join(', ')
    console.log(
      `${rel(outPath)}: ${cards.length} cards, ${v.name} ${W} × ${H} mm, ` +
        (gradientCount === 1 ? cards[0]!.gradient.name : `${gradientCount} gradients`) +
        `, headline ${headlineSizes} pt` +
        (sizes.steps === null ? ', no steps' : `, steps ${sizes.steps} pt`) +
        `, ${mb(outPath)}`,
    )
  }

  // The final back, the same on every card: the final gradient with a white plate centred on the
  // card for the marker sticker.
  {
    const v = variant('portrait')
    const { widthMm: W, heightMm: H } = v
    await drawBackgrounds(v, [finalDesign.gradient])
    const plate = {
      x: (W - BACK_PLATE_MM) / 2,
      y: (H - BACK_PLATE_MM) / 2,
      w: BACK_PLATE_MM,
      h: BACK_PLATE_MM,
    }
    const r = (n: number) => +n.toFixed(4)
    const svg = `<rect class="marker-plate" x="${r(plate.x)}" y="${r(plate.y)}" width="${r(plate.w)}" height="${r(plate.h)}" rx="${PLATE_RADIUS_MM}" fill="#fff"/>`
    const html = join(work, 'designs-final-back.html')
    writeFileSync(
      html,
      plainCardHtml(
        'Merry Christmas AR: card back',
        W,
        H,
        backgrounds.get(bgKey(v, finalDesign.gradient))!,
        svg,
      ),
    )
    await page.goto(pathToFileURL(html).href)
    const outPath = await savePdf('designs-final-back.pdf', W, H, 1)
    console.log(
      `${rel(outPath)}: 1 card back, ${v.name} ${W} × ${H} mm, ${finalDesign.gradient.name}, ` +
        `white plate ${BACK_PLATE_MM} × ${BACK_PLATE_MM} mm centred (${r(plate.x)} mm from the sides, ` +
        `${r(plate.y)} mm from the top and bottom), ${mb(outPath)}`,
    )
  }

  // The marker stickers, one per card, with the card's number and name.
  {
    const cardNames = markers.markers.map((_, i) => names.get(markerNumber(i)) ?? '')
    const sheet = markerSheet(markers, cardNames)
    warnings.push(...sheet.problems.map((p) => `markers-a4.pdf: ${p}`))
    const unnamed = cardNames.flatMap((n, i) => (n ? [] : [markerNumber(i)]))
    if (unnamed.length)
      warnings.push(
        `markers-a4.pdf: no card in cards.json has the id ${unnamed.join(', ')}; those markers have no name`,
      )
    const html = join(work, 'markers-a4.html')
    writeFileSync(html, sheetHtml('Merry Christmas AR: card markers', fonts.css, sheet.pages))
    await page.goto(pathToFileURL(html).href)
    await page.evaluate('document.fonts.ready.then(() => true)')
    const outPath = await savePdf('markers-a4.pdf', A4_MM.w, A4_MM.h, sheet.pages.length)
    const perPage = sheet.pages.map((_, p) =>
      Math.min(sheet.perPage, markers.markers.length - p * sheet.perPage),
    )
    console.log(
      `${rel(outPath)}: ${markers.markers.length} markers on ${sheet.pages.length} A4 page${sheet.pages.length === 1 ? '' : 's'} (${perPage.join(' + ')}), ` +
        `${markers.sizeMm} mm black squares with a ${sheet.edgeMm.toFixed(1)} mm white edge inside the cut lines, ${mb(outPath)}`,
    )
  }
  console.log(
    `QR  ${qrUrl}   v${qr.version}, ${qr.size} modules, ${(QR_SIZE_MM / qr.size).toFixed(2)} mm each`,
  )
} finally {
  await browser.close()
  rmSync(work, { recursive: true, force: true })
}
for (const w of warnings) console.log(`! ${w}`)
