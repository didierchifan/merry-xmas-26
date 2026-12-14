import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import jsQR from 'jsqr'
import { describe, expect, it } from 'vitest'
import { BLEED_MM, CARD_HEIGHT_MM, CARD_WIDTH_MM, MARKER_CENTER_ON_BACK_MM } from '../../src/card/geometry.ts'
import { parseMarkerSet } from '../../src/marker/design.ts'
import { createDetector } from '../../src/tracking/detector.ts'
import { intrinsicsFor } from '../../src/tracking/fov.ts'
import { markerModel, projectPoint } from '../../src/tracking/pose.ts'
import { orbitPose, renderSynthetic } from '../../src/tracking/synth.ts'
import { loadArt, rasterizeArt } from './art.ts'
import { faceToSvg, type Face } from './face.ts'
import { buildBack, buildFront, layoutProblems, qrPlate, QR_SIZE_MM, TRIM } from './faces.ts'
import { faceOps, pdfString, PrintDocument } from './pdf.ts'
import { encodeQr } from './qr.ts'
import { homeSheetPages, PAPER_MM } from './sheet.ts'

const noArtDir = mkdtempSync(join(tmpdir(), 'cards-test-'))
const art = { front: loadArt(noArtDir, 'front'), back: loadArt(noArtDir, 'back') }
const { markers } = parseMarkerSet(
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../../marker/marker.json'), 'utf8')),
)
/** Card 05's marker: any card's would do, as long as the back shows that one. */
const marker = markers[4]
const url = 'https://xmas.example.com/c/robin_2026'

const shapesOf = (face: Face, layerId: string) => face.layers.find((l) => l.id === layerId)!.shapes

describe('front', () => {
  const qr = encodeQr(url)
  const face = buildFront(qr, art.front, 'test')

  it('stacks artwork, QR code and cut guide', () => {
    expect(face.layers.map((l) => l.id)).toEqual(['artwork', 'qr-code', 'cut-guide'])
  })

  it('keeps the QR code at least 20 mm and inside the card', () => {
    expect(QR_SIZE_MM).toBeGreaterThanOrEqual(20)
    expect(layoutProblems(marker, [qrPlate(qr)])).toEqual([])
  })

  it('renders a QR code a phone can read', () => {
    const pxPerMm = 12
    const img = new Resvg(faceToSvg(face), {
      fitTo: { mode: 'width', value: Math.round(face.width * pxPerMm) },
      font: { loadSystemFonts: false },
    }).render()
    const decoded = jsQR(new Uint8ClampedArray(img.pixels), img.width, img.height)
    expect(decoded?.data).toBe(url)
  })
})

describe('back', () => {
  const face = buildBack(marker, art.back, 'test')

  it('draws the marker above the artwork, at true size, centred on the card', () => {
    expect(face.layers.map((l) => l.id)).toEqual(['artwork', 'ar-marker', 'cut-guide'])
    const [plate, cells] = shapesOf(face, 'ar-marker')
    if (plate.kind !== 'rects' || cells.kind !== 'rects') throw new Error('unexpected shapes')
    expect(plate.fill).toBe('white')
    const xs = cells.rects.flatMap((r) => [r.x, r.x + r.w])
    const ys = cells.rects.flatMap((r) => [r.y, r.y + r.h])
    const w = Math.max(...xs) - Math.min(...xs)
    const h = Math.max(...ys) - Math.min(...ys)
    expect(w).toBeCloseTo(marker.sizeMm, 9)
    expect(h).toBeCloseTo(marker.sizeMm, 9)
    expect((Math.min(...xs) + Math.max(...xs)) / 2 - TRIM.x).toBeCloseTo(MARKER_CENTER_ON_BACK_MM.x, 9)
    expect((Math.min(...ys) + Math.max(...ys)) / 2 - TRIM.y).toBeCloseTo(MARKER_CENTER_ON_BACK_MM.y, 9)
  })

  it('is found by the tracker as printed (artwork, margin and cut line included)', () => {
    // Rasterise back.svg at 12 px/mm and use it as the card's texture in the synthetic camera.
    const pxPerMm = 12
    const img = new Resvg(faceToSvg(face), {
      fitTo: { mode: 'width', value: Math.round(face.width * pxPerMm) },
      font: { loadSystemFonts: false },
    }).render()
    // `pixels` copies the whole buffer on every access: read it once.
    const { width: iw, height: ih, pixels } = img
    const texture = (x: number, y: number) => {
      if (x < 0 || y < 0 || x > CARD_WIDTH_MM || y > CARD_HEIGHT_MM) return null
      const px = Math.min(iw - 1, Math.floor((x + BLEED_MM) * pxPerMm))
      const py = Math.min(ih - 1, Math.floor((y + BLEED_MM) * pxPerMm))
      const i = (py * iw + px) * 4
      return (pixels[i] * 77 + pixels[i + 1] * 150 + pixels[i + 2] * 29) >> 8
    }
    const W = 405
    const H = 720
    const K = intrinsicsFor(W, H, 63)
    // The app's detector knows every card: the back must read as its own card.
    const detector = createDetector(markers)
    for (const [distance, tilt, azimuth] of [
      [0.25, 20, 0],
      [0.45, 50, 200],
    ]) {
      const { R, t } = orbitPose(distance, tilt, azimuth)
      const gray = renderSynthetic({
        width: W,
        height: H,
        K,
        R,
        t,
        texture,
        supersample: 2,
        blur: 0.8,
        noise: 3,
      })
      const found = detector.detect({ width: W, height: H, data: gray }).marker
      expect(found, `found at ${distance} m`).not.toBeNull()
      expect(found!.markerIndex, 'card 05').toBe(4)
      const truth = markerModel(marker.sizeMm / 1000).flatMap((X) => projectPoint(R, t, X, K))
      const rms = Math.sqrt(found!.corners.reduce((s, v, i) => s + (v - truth[i]) ** 2, 0) / 4)
      expect(rms).toBeLessThan(0.3)
    }
  })

  it('cuts at the CR80 size', () => {
    const [cut] = shapesOf(face, 'cut-guide')
    if (cut.kind !== 'roundRect') throw new Error('unexpected shape')
    expect(cut.rect.w).toBe(CARD_WIDTH_MM)
    expect(cut.rect.h).toBe(CARD_HEIGHT_MM)
    expect(cut.stroke?.ink).toBe('cut')
  })
})

describe('PDF', () => {
  // A tiny stand-in raster keeps the test fast; rasterizeArt is covered separately.
  const raster = () => ({ width: 2, height: 2, rgb: Buffer.alloc(12, 200) })

  it('writes a cross-reference table that points at every object', () => {
    const doc = new PrintDocument('test', raster)
    const back = buildBack(marker, art.back, 'test')
    doc.addPage({
      widthMm: back.width,
      heightMm: back.height,
      trimMm: back.trim,
      content: faceOps(back, doc),
    })
    const pdf = doc.toBuffer()
    const text = pdf.toString('latin1')
    const xrefAt = Number(/startxref\n(\d+)/.exec(text)![1])
    expect(text.slice(xrefAt, xrefAt + 4)).toBe('xref')
    const offsets = [...text.slice(xrefAt).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]))
    expect(offsets.length).toBeGreaterThan(5)
    offsets.forEach((o, i) => expect(text.slice(o, o + 12)).toMatch(new RegExp(`^${i + 1} 0 obj\\n`)))
    // 3 mm bleed, then the 54 × 85.6 mm portrait card: x 3–57 mm, y 3–88.6 mm, in points.
    expect(text).toContain('/TrimBox [8.5039 8.5039 161.5748 251.1496]')
    expect(text).toContain('/Separation /CutContour')
    expect(text).toContain('/OCProperties')
  })

  it('shares one content stream between identical pages', () => {
    const doc = new PrintDocument('test', raster)
    const back = buildBack(marker, art.back, 'test')
    for (let i = 0; i < 3; i++)
      doc.addPage({ widthMm: back.width, heightMm: back.height, content: faceOps(back, doc) })
    const text = doc.toBuffer().toString('latin1')
    const contents = new Set([...text.matchAll(/\/Contents (\d+) 0 R/g)].map((m) => m[1]))
    expect(contents.size).toBe(1)
  })

  it('mirrors backs for long-edge duplex', () => {
    const doc = new PrintDocument('test', raster)
    const back = buildBack(marker, art.back, 'test')
    const front = buildFront(encodeQr(url), art.front, 'test')
    const [frontPage, backPage] = homeSheetPages(doc, 'a4', [{ front, back, label: 'a' }], 36)
    const firstPlacement = (content: string) => Number(/^1 0 0 1 ([\d.]+) [\d.]+ cm$/m.exec(content)![1])
    const fx = firstPlacement(frontPage.content)
    const bx = firstPlacement(backPage.content)
    expect(bx).toBeCloseTo(PAPER_MM.a4.w - fx - back.width, 6)
  })
})

describe('PDF text', () => {
  it('keeps Latin-1 letters and drops accents the standard fonts lack', () => {
    expect(pdfString('26 - Cătă (Sânzi)')).toBe('(26 - Cata \\(S\\342nzi\\))')
  })
})

describe('art', () => {
  it('crops SVG art for the PDF exactly like the <image> in the SVG output', () => {
    // 200 × 60 art: red left half, blue right half, no viewBox (synthesised from width/height).
    const svg =
      '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="200" height="60">' +
      '<rect width="100" height="60" fill="#ff0000"/><rect x="100" width="100" height="60" fill="#0000ff"/></svg>'
    const base = { slot: 'back' as const, source: 'test', pdfDpi: 100, warnings: [] }
    const dataUri = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
    const nested = rasterizeArt({ ...base, dataUri, svgText: svg }, 91.6, 60)
    const asImage = rasterizeArt({ ...base, dataUri }, 91.6, 60)
    const px = (img: typeof nested, xMm: number) => {
      const x = Math.round((xMm / 91.6) * img.width)
      const i = (Math.round(img.height / 2) * img.width + x) * 3
      return [img.rgb[i], img.rgb[i + 1], img.rgb[i + 2]]
    }
    // Cover fit keeps the middle 91.6 mm of 200: the red/blue edge lands at the centre.
    for (const img of [nested, asImage]) {
      expect(px(img, 40)).toEqual([255, 0, 0])
      expect(px(img, 52)).toEqual([0, 0, 255])
    }
  })

  it('rasterises the placeholder to the requested size over white', () => {
    const img = rasterizeArt({ ...art.back, pdfDpi: 100 }, 91.6, 60)
    expect(img.width).toBe(Math.round((91.6 / 25.4) * 100))
    expect(img.rgb.length).toBe(img.width * img.height * 3)
  })
})
