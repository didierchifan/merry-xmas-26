/**
 * npm run designs
 * Writes the final card, both faces on the FINAL_GRADIENT, at card size with no bleed:
 *   print/designs-final.pdf      the front, the same on every card: "Merry X-mas!" in Henny Penny and
 *                                the QR code
 *   print/designs-final-back.pdf the backs, one per card in cards.json: the card's own AR marker on a
 *                                white plate in the middle, and its number (01, 02…, in a circle,
 *                                JetBrains Mono) at the bottom
 * the same cards laid out to print on both sides of A4 and cut on a plotter-cutter (duplex.ts):
 *   print/designs-final-a4.pdf   per sheet, a page of fronts and a page of the backs behind them
 *                                (flip on the long edge), 6 cards a sheet with 3 mm bleed; each of
 *                                cards.json's "printGroups" starts a new sheet under its title
 *   print/designs-final-a4-cut.svg  the cut lines for those fronts, the same on every sheet
 * and the 30 designs the final one was chosen from, each on a different Aura gradient, numbered:
 *   print/designs-landscape.pdf  85.6 × 54 mm: the four steps bottom left with the number above
 *                                them, the QR code bottom right
 *   print/designs-portrait.pdf   54 × 85.6 mm, no steps: the number at the bottom, the QR code just
 *                                above it, the headline centred above the QR code
 *
 * Needs a local Chrome (or Chromium; set CHROME_PATH to use another one). The gradients rely on CSS
 * blur and blend modes, so Chrome draws each one and the screenshot goes into the PDF at 600 dpi;
 * the text, QR code and markers stay vector.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  CARD_CORNER_RADIUS_MM,
  CARD_HEIGHT_MM,
  CARD_WIDTH_MM,
  MARKER_CENTER_ON_BACK_MM,
} from '../src/card/geometry.ts'
import { CardsFileError, parseCardsFile, type CardEntry, type PrintGroup } from '../src/cards.ts'
import {
  analyzeMarkerSet,
  cardMarkerIndex,
  MarkerDesignError,
  markerNumber,
  markerPathData,
  parseMarkerSet,
  type MarkerSet,
} from '../src/marker/design.ts'
import { Browser, findChrome } from './designs/chrome.ts'
import {
  A4_MM,
  cutSvg,
  duplexHtml,
  duplexPages,
  planSheets,
  sheetGeometry,
  type SheetFace,
} from './designs/duplex.ts'
import { GRADIENTS, type AuraGradient } from './designs/gradients.ts'
import {
  BACKGROUND_CSS_LONG_SIDE,
  backgroundHtml,
  backNumberTopMm,
  backsHtml,
  cardFonts,
  cardsHtml,
  OVERLAY_CSS,
  type BackPage,
  type CardLayout,
  type CardPage,
} from './designs/render.ts'
import { escapeXml } from './print/face.ts'
import { QR_INSET_MM, QR_SIZE_MM, qrPlate } from './print/faces.ts'
import { encodeQr, qrRects } from './print/qr.ts'

/** Resolution of the gradient images in the PDF. */
const BACKGROUND_DPI = 600
const JPEG_QUALITY = 92

const HEADLINE = 'Merry X-mas!'
const STEPS = ['Scan QR', 'Give camera permission', 'Flip the card', 'Point the camera']
/**
 * Printed in a small circle: on the 30 designs, 01, 02… in page order; on the final cards, the
 * card's id, which is its marker's number.
 */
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
/** The final cards to print, in cards.json's order: a back each, numbered with its id. */
let cards: CardEntry[]
/** Groups of cards that each start a new A4 sheet under a title, by card id. */
let printGroups: PrintGroup[]
try {
  const cardsFile = parseCardsFile(JSON.parse(readFileSync(join(root, 'cards.json'), 'utf8')))
  baseUrl = cardsFile.baseUrl
  cards = cardsFile.cards
  printGroups = cardsFile.printGroups
} catch (err) {
  if (err instanceof CardsFileError) fail(`cards.json\n  - ${err.problems.join('\n  - ')}`)
  fail(`Could not read cards.json: ${(err as Error).message}`)
}
/** The card markers, one per card (marker/marker.json), for the backs. */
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
// Each card's id is its marker's number (01, 02…): that's how the app knows whose card it sees.
const unmatched = cards.filter((c) => cardMarkerIndex(c.id, markers.markers.length) === null)
if (unmatched.length)
  fail(
    `cards.json: ${unmatched.map((c) => `"${c.id}"`).join(', ')}: each card's id must be its marker's number, 01 to ${markerNumber(markers.markers.length - 1)} (marker/marker.json has ${markers.markers.length} markers)`,
  )
/**
 * White plate on the back under the marker: the markers' footprint (the black square plus its white
 * margin), which the tracker needs to find the square's edge against the gradient.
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

/** The layout in `name`'s orientation; the final front has no card number (it's on the back). */
function variant(name: Variant['name'], { number = true } = {}): Variant {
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
  // No steps: one centred column, the headline on two lines at the top, the card number (if any) at
  // the bottom, and the QR code centred between them. layoutCards() works out the plate's y.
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
      ...(number ? { number: { at: 'under-plate' } as const } : {}),
    },
  }
}

function qrMarkup(plate: CardLayout['plate']): string {
  const quiet = (plate.w - QR_SIZE_MM) / 2
  const modules = qrRects(qr, plate.x + quiet, plate.y + quiet, QR_SIZE_MM)
  const r = (n: number) => +n.toFixed(4)
  return `<g class="qr" aria-label="QR code: ${escapeXml(qrUrl)}"><rect x="${r(plate.x)}" y="${r(plate.y)}" width="${r(plate.w)}" height="${r(plate.h)}" rx="${PLATE_RADIUS_MM}" fill="#fff"/><path fill="#000" shape-rendering="crispEdges" d="${modules.map((m) => `M${r(m.x)} ${r(m.y)}h${r(m.w)}v${r(m.h)}h${r(-m.w)}z`).join('')}"/></g>`
}

/** One PDF of fronts: a layout, and the design of each card in it, in page order. */
interface Output {
  file: string
  title: string
  variant: Variant
  cards: (typeof designs)[number][]
}
/** The final front, the same on every card: printed once, and on every slot of the A4 sheets. */
const FINAL_FRONT = 'designs-final.pdf'
const outputs: Output[] = [
  {
    file: FINAL_FRONT,
    title: 'card front',
    variant: variant('portrait', { number: false }),
    cards: [finalDesign],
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
// Files this script no longer writes: designs.pdf was the landscape file before there were two
// orientations, markers-a4.pdf the marker stickers before the markers were printed on the backs.
for (const old of ['designs.pdf', 'markers-a4.pdf']) rmSync(join(root, 'print', old), { force: true })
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

  /** The overlays of the faces on the loaded page, as layout left them, for the A4 sheets. */
  const laidOutFaces = (background: string) =>
    page
      .evaluate<{ style: string; svg: string }[]>(
        `[...document.querySelectorAll('.overlay')].map((s) => ({ style: s.getAttribute('style') ?? '', svg: s.innerHTML }))`,
      )
      .then((faces) => faces.map((f): SheetFace => ({ background, ...f })))
  let frontFace: SheetFace | undefined

  for (const out of outputs) {
    const { variant: v, cards: designsInFile } = out
    const { widthMm: W, heightMm: H } = v
    await drawBackgrounds(
      v,
      designsInFile.map((c) => c.gradient),
    )

    const qrSvg = qrMarkup(v.layout.plate)
    const pages: CardPage[] = designsInFile.map(({ gradient, headlineInk }, i) => ({
      background: backgrounds.get(bgKey(v, gradient))!,
      headline: v.headline.map(escapeXml),
      number: cardNumber(i),
      steps: STEPS.map(escapeXml),
      headlineInk: headlineInk ?? '#ffffff',
      ink: '#ffffff',
      qr: qrSvg,
      label: escapeXml(`${v.layout.number ? `${cardNumber(i)}, ` : ''}${gradient.name}: ${HEADLINE}`),
    }))
    const cardsPath = join(work, out.file.replace(/\.pdf$/, '.html'))
    writeFileSync(cardsPath, cardsHtml(`Merry X-mas AR: ${out.title}`, fonts, v.layout, pages))
    await page.goto(pathToFileURL(cardsPath).href)
    const sizes = await page.evaluate<{
      headlines: number[]
      steps: number | null
      problems: string[]
    }>('layoutCards()')
    warnings.push(...sizes.problems.map((p) => `${out.file}: ${p}`))
    if (out.file === FINAL_FRONT) frontFace = (await laidOutFaces(pages[0]!.background))[0]
    const outPath = await savePdf(out.file, W, H, designsInFile.length)

    const gradientCount = new Set(designsInFile.map((c) => c.gradient)).size
    const headlineSizes = [...new Set(sizes.headlines)].join(', ')
    const count = designsInFile.length
    console.log(
      `${rel(outPath)}: ${count === 1 ? '1 card' : `${count} cards`}, ${v.name} ${W} × ${H} mm, ` +
        (gradientCount === 1 ? designsInFile[0]!.gradient.name : `${gradientCount} gradients`) +
        `, headline ${headlineSizes} pt` +
        (sizes.steps === null ? ', no steps' : `, steps ${sizes.steps} pt`) +
        `, ${mb(outPath)}`,
    )
  }

  // The final backs, one per card: the final gradient, the card's own marker on its white plate where
  // the AR scene expects it (MARKER_CENTER_ON_BACK_MM, the middle), and the card's number at the
  // bottom, where the fronts of the 30 designs have it.
  let backFaces: SheetFace[]
  {
    const v = variant('portrait', { number: false })
    const { widthMm: W, heightMm: H } = v
    await drawBackgrounds(v, [finalDesign.gradient])
    const background = backgrounds.get(bgKey(v, finalDesign.gradient))!
    const plate = {
      x: MARKER_CENTER_ON_BACK_MM.x - BACK_PLATE_MM / 2,
      y: MARKER_CENTER_ON_BACK_MM.y - BACK_PLATE_MM / 2,
      w: BACK_PLATE_MM,
      h: BACK_PLATE_MM,
    }
    const numberGap = backNumberTopMm(H, MARGIN_MM) - (plate.y + plate.h)
    if (numberGap < GAP_MM)
      fail(`the card number on the back comes within ${numberGap.toFixed(1)} mm of the marker's white plate`)
    const r = (n: number) => +n.toFixed(4)
    const pages: BackPage[] = cards.map((card) => {
      const marker = markers.markers[cardMarkerIndex(card.id, markers.markers.length)!]!
      const at = { x: plate.x + markers.marginMm, y: plate.y + markers.marginMm }
      return {
        background,
        marker:
          `<g class="marker" aria-label="AR marker ${escapeXml(card.id)}">` +
          `<rect x="${r(plate.x)}" y="${r(plate.y)}" width="${r(plate.w)}" height="${r(plate.h)}" rx="${PLATE_RADIUS_MM}" fill="#fff"/>` +
          `<path fill="#000" d="${markerPathData(marker, at.x, at.y)}"/></g>`,
        number: escapeXml(card.id),
        ink: '#ffffff',
        label: escapeXml(`Card ${card.id}, back: its AR marker and number`),
      }
    })
    const html = join(work, 'designs-final-back.html')
    writeFileSync(
      html,
      backsHtml('Merry X-mas AR: card backs', fonts, { widthMm: W, heightMm: H, marginMm: MARGIN_MM }, pages),
    )
    await page.goto(pathToFileURL(html).href)
    await page.evaluate('layoutBacks()')
    backFaces = await laidOutFaces(background)
    const outPath = await savePdf('designs-final-back.pdf', W, H, pages.length)
    console.log(
      `${rel(outPath)}: ${pages.length} card backs (${cards[0]!.id}–${cards.at(-1)!.id}), ${v.name} ${W} × ${H} mm, ` +
        `${finalDesign.gradient.name}, each card's ${markers.sizeMm} mm marker on a ${BACK_PLATE_MM} mm white plate ` +
        `centred (${r(plate.x)} mm from the sides, ${r(plate.y)} mm from the top), its number ${r(numberGap)} mm ` +
        `below the plate, ${mb(outPath)}`,
    )
  }

  // The A4 sheets: the fronts and, behind them, the backs, to print on both sides and cut out on a
  // plotter-cutter, with the cut lines to load into its software.
  {
    const file = 'designs-final-a4.pdf'
    const cutFile = 'designs-final-a4-cut.svg'
    const g = sheetGeometry(A4_MM)
    warnings.push(...g.problems.map((p) => `${file}: ${p}`))
    const plan = planSheets(
      cards.length,
      g.slots.length,
      printGroups.map((group) => ({
        start: cards.findIndex((c) => c.id === group.from),
        title: group.title,
      })),
    )
    warnings.push(...plan.problems.map((p) => `${file}: ${p}`))
    const pages = duplexPages(
      g,
      plan.sheets,
      frontFace ?? fail(`${FINAL_FRONT} was not laid out`),
      backFaces,
      cards.map((c) => c.id),
      {
        front: 'Print at 100% (Actual size) on both sides, flipping on the long edge.',
        back: `Each black square must measure ${markers.sizeMm} mm. Cut lines: ${cutFile}`,
      },
    )
    const html = join(work, 'designs-final-a4.html')
    writeFileSync(
      html,
      duplexHtml('Merry X-mas AR: cards to print on both sides', fonts.css, OVERLAY_CSS, g, pages),
    )
    await page.goto(pathToFileURL(html).href)
    await page.evaluate(
      `Promise.all(["400 10px 'Card Headline'", "400 10px 'Card Mono'", "600 10px 'Card Mono'"].map((f) => document.fonts.load(f))).then(() => document.fonts.ready).then(() => true)`,
    )
    const outPath = await savePdf(file, A4_MM.w, A4_MM.h, pages.length)
    const cutPath = join(root, 'print', cutFile)
    writeFileSync(cutPath, cutSvg(g))
    const r = (n: number) => +n.toFixed(1)
    const titled = printGroups.map((group) => `"${group.title}" from ${group.from}`).join(', ')
    console.log(
      `${rel(outPath)}: ${plan.sheets.length} sheets (${pages.length} pages, front then back), ` +
        `${plan.sheets.map((s) => s.end - s.first).join(' + ')} cards${titled ? `, a new sheet for ${titled}` : ''}; ` +
        `${g.bleedMm} mm bleed, ${r(g.marginMm.x)} mm left and right and ${r(g.marginMm.y)} mm top and bottom to the cut, ${mb(outPath)}`,
    )
    console.log(
      `${rel(cutPath)}: the cut lines of a sheet's ${g.slots.length} fronts, ${CARD_CORNER_RADIUS_MM} mm corners`,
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
