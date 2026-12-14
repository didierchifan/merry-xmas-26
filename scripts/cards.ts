/**
 * npm run cards
 * Reads cards.json, marker/marker.json and art/, and writes to print/:
 *   front-<id>.svg      one per card (QR code to /c/<id>)
 *   back-<id>.svg       one per card: its own AR marker, which tells the app whose card it is (a
 *                       card's id is its marker's number: 01, 02…)
 *   cards-print.pdf     for a print shop: card-size pages with 3 mm bleed, front, back, front, back…
 *   cards-home-<paper>.pdf  for a home printer: cards tiled on A4/Letter, backs mirrored for duplex
 *   art-template-front.svg / art-template-back.svg  guides for drawing the artwork
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { cardUrl, CardsFileError, parseCardsFile, type CardsFile } from '../src/cards.ts'
import {
  analyzeMarkerSet,
  cardMarkerIndex,
  MarkerDesignError,
  markerNumber,
  parseMarkerSet,
  type MarkerSet,
} from '../src/marker/design.ts'
import { loadArt, rasterizeArt, type Art, type RasterImage } from './print/art.ts'
import { faceToSvg } from './print/face.ts'
import {
  artTemplateSvg,
  buildBack,
  buildFront,
  layoutProblems,
  markerFootprint,
  qrPlate,
  QR_SIZE_MM,
} from './print/faces.ts'
import { faceOps, PrintDocument } from './print/pdf.ts'
import { encodeQr } from './print/qr.ts'
import { homeSheetPages, PAPER_MM, sheetGrid } from './print/sheet.ts'

const root = resolve(import.meta.dirname, '..')
const outDir = join(root, 'print')
const rel = (p: string) => relative(process.cwd(), p) || p
const warnings: string[] = []

function fail(message: string): never {
  console.error(`✗ ${message}`)
  process.exit(1)
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    fail(`Could not read ${rel(path)}: ${(err as Error).message}`)
  }
}

function loadCards(): CardsFile {
  try {
    return parseCardsFile(readJson(join(root, 'cards.json')))
  } catch (err) {
    if (err instanceof CardsFileError) fail(`cards.json\n  - ${err.problems.join('\n  - ')}`)
    throw err
  }
}

function loadMarkers(): MarkerSet {
  try {
    const set = parseMarkerSet(readJson(join(root, 'marker/marker.json')))
    const errors = analyzeMarkerSet(set).issues.filter((i) => i.level === 'error')
    if (errors.length)
      fail(`marker/marker.json: ${errors.map((e) => e.message).join('; ')}. Run npm run marker:check.`)
    return set
  } catch (err) {
    if (err instanceof MarkerDesignError) fail(`marker/marker.json\n  - ${err.problems.join('\n  - ')}`)
    throw err
  }
}

const cardsFile = loadCards()
const markers = loadMarkers()
// Each card's id is its marker's number (01, 02…): that's how the app knows whose card it sees.
const unmatched = cardsFile.cards.filter((c) => cardMarkerIndex(c.id, markers.markers.length) === null)
if (unmatched.length)
  fail(
    `cards.json: ${unmatched.map((c) => `"${c.id}"`).join(', ')}: each card's id must be its marker's number, 01 to ${markerNumber(markers.markers.length - 1)} (marker/marker.json has ${markers.markers.length} markers)`,
  )
/** Every marker has the same layout: this one stands for all of them in sizes and checks. */
const marker = markers.markers[0]
const art = { front: loadArt(root, 'front'), back: loadArt(root, 'back') }
warnings.push(...art.front.warnings, ...art.back.warnings)

const host = new URL(cardsFile.baseUrl).hostname
if (/^(?:.*\.)?example\.(?:com|org|net)$/.test(host) || host === 'localhost')
  warnings.push(
    `cards.json "baseUrl" is ${cardsFile.baseUrl}: the QR codes will not open your app. Set it to your deployed URL before printing for real.`,
  )
else if (cardsFile.baseUrl.startsWith('http:'))
  warnings.push('cards.json "baseUrl" uses http://; the camera only works over https://')

// Faces
const fronts = cardsFile.cards.map((card) => {
  const url = cardUrl(cardsFile.baseUrl, card.id)
  const qr = encodeQr(url)
  const moduleMm = QR_SIZE_MM / qr.size
  if (moduleMm < 0.5)
    warnings.push(
      `${card.id}: QR modules are ${moduleMm.toFixed(2)} mm; shorten baseUrl or the id for easier scanning`,
    )
  const index = cardMarkerIndex(card.id, markers.markers.length)!
  const own = markers.markers[index]
  return {
    card,
    url,
    qr,
    face: buildFront(qr, art.front, `Card front: ${card.name} (${card.id})`),
    back: buildBack(own, art.back, `Card back: ${card.name} (${card.id}), AR marker ${markerNumber(index)}`),
  }
})

const problems = layoutProblems(
  marker,
  fronts.map((f) => qrPlate(f.qr)),
)
if (problems.length) fail(`Layout:\n  - ${problems.join('\n  - ')}`)

// Output folder: clear what this script owns so cards removed from cards.json disappear.
mkdirSync(outDir, { recursive: true })
for (const name of readdirSync(outDir))
  if (/^(front-.+\.svg|back(-.+)?\.svg|cards-.+\.pdf|art-template-(front|back)\.svg)$/.test(name))
    rmSync(join(outDir, name))

const written: string[] = []
const write = (name: string, data: string | Buffer) => {
  const path = join(outDir, name)
  writeFileSync(path, data)
  written.push(path)
}

for (const f of fronts) {
  write(`front-${f.card.id}.svg`, faceToSvg(f.face))
  write(`back-${f.card.id}.svg`, faceToSvg(f.back))
}

// Rasterise each artwork once, shared by both PDFs.
const rasters = new Map<string, RasterImage>()
const rasterize = (a: Art, w: number, h: number): RasterImage => {
  const key = `${a.slot}|${w}x${h}`
  let img = rasters.get(key)
  if (!img) {
    img = rasterizeArt(a, w, h)
    rasters.set(key, img)
  }
  return img
}

const shop = new PrintDocument('Merry Christmas AR cards (print shop)', rasterize)
for (const face of fronts.flatMap((f) => [f.face, f.back]))
  shop.addPage({
    widthMm: face.width,
    heightMm: face.height,
    trimMm: face.trim,
    content: faceOps(face, shop),
  })
write('cards-print.pdf', shop.toBuffer())

const home = new PrintDocument(
  `Merry Christmas AR cards (home print, ${cardsFile.homePaper.toUpperCase()})`,
  rasterize,
)
for (const page of homeSheetPages(
  home,
  cardsFile.homePaper,
  fronts.map((f) => ({ front: f.face, back: f.back, label: `${f.card.id} - ${f.card.name}` })),
  marker.sizeMm,
))
  home.addPage(page)
write(`cards-home-${cardsFile.homePaper}.pdf`, home.toBuffer())

const plate = fronts.reduce((a, f) => (qrPlate(f.qr).w > a.w ? qrPlate(f.qr) : a), qrPlate(fronts[0].qr))
write('art-template-front.svg', artTemplateSvg('front', plate, 'QR code'))
write('art-template-back.svg', artTemplateSvg('back', markerFootprint(marker), 'AR marker + white margin'))

// Report
const kb = (p: string) => `${Math.max(1, Math.round(statSync(p).size / 1024))} KB`
const grid = sheetGrid(cardsFile.homePaper, fronts[0].back.width, fronts[0].back.height)
const paper = PAPER_MM[cardsFile.homePaper]
console.log(`Cards (${fronts.length})`)
for (const f of fronts)
  console.log(
    `  ${f.card.id.padEnd(16)} ${f.card.name.padEnd(12)} ${f.url}   QR v${f.qr.version}, ${f.qr.size} modules, ${(QR_SIZE_MM / f.qr.size).toFixed(2)} mm each`,
  )
console.log(`Art`)
for (const a of [art.front, art.back])
  console.log(
    `  ${a.slot.padEnd(6)} ${a.source === 'placeholder' ? `placeholder (add art/${a.slot}.svg or .png)` : a.source}, ${a.pdfDpi} dpi in the PDF`,
  )
console.log(`Markers  one per card (its id), ${marker.sizeMm} mm, centred on the back`)
console.log(
  `Home sheet  ${cardsFile.homePaper.toUpperCase()} (${paper.w} × ${paper.h} mm), ${grid.cols * grid.rows} cards per sheet`,
)
console.log(`Wrote`)
const faces = written.filter((p) => /[/\\](front|back)-[^/\\]+\.svg$/.test(p))
console.log(`  ${rel(join(outDir, 'front-<id>.svg')).padEnd(34)} ${fronts.length} files`)
console.log(`  ${rel(join(outDir, 'back-<id>.svg')).padEnd(34)} ${fronts.length} files`)
for (const p of written) if (!faces.includes(p)) console.log(`  ${rel(p).padEnd(34)} ${kb(p)}`)
for (const w of warnings) console.log(`! ${w}`)
