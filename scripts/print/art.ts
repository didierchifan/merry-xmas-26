/**
 * Artwork slots: art/front.svg|png and art/back.svg|png, with generated placeholders until they exist.
 * Art always covers the whole face, bleed included (centred, cropped to fit, like CSS background-size: cover).
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import { FACE_HEIGHT_MM, FACE_WIDTH_MM } from '../../src/card/geometry.ts'
import { hashString, mulberry32 } from '../../src/random.ts'

export type ArtSlot = 'front' | 'back'

export interface Art {
  slot: ArtSlot
  /** Path relative to the project, or "placeholder". */
  source: string
  /** The original file, for embedding in SVG output (keeps vector art vector). */
  dataUri: string
  /** Source of SVG art, rasterised inline so its text can use installed fonts. */
  svgText?: string
  /** Raster resolution for the PDF. */
  pdfDpi: number
  warnings: string[]
}

export interface RasterImage {
  width: number
  height: number
  /** 8-bit RGB, row-major, no alpha (rendered over paper white). */
  rgb: Buffer
}

const MAX_DPI = 600
const MIN_DPI = 300
const FACE_ASPECT = FACE_WIDTH_MM / FACE_HEIGHT_MM

function aspectWarning(slot: ArtSlot, w: number, h: number): string | null {
  const off = Math.abs(w / h / FACE_ASPECT - 1)
  if (off < 0.03) return null
  return `art/${slot}: aspect ${(w / h).toFixed(3)} differs from the ${FACE_WIDTH_MM} × ${FACE_HEIGHT_MM} mm face (${FACE_ASPECT.toFixed(3)}); edges will be cropped`
}

function pngSize(buf: Buffer): { width: number; height: number } {
  const signature = '89504e470d0a1a0a'
  if (buf.subarray(0, 8).toString('hex') !== signature || buf.toString('latin1', 12, 16) !== 'IHDR')
    throw new Error('not a PNG file')
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

/** Width/height of an SVG from its viewBox (or width/height attributes), for the aspect check only. */
function svgSize(svg: string): { width: number; height: number } | null {
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? ''
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(root)
  if (vb) return { width: Number(vb[1]), height: Number(vb[2]) }
  const w = /\bwidth\s*=\s*["']([\d.]+)/i.exec(root)
  const h = /\bheight\s*=\s*["']([\d.]+)/i.exec(root)
  return w && h ? { width: Number(w[1]), height: Number(h[1]) } : null
}

export function loadArt(root: string, slot: ArtSlot): Art {
  const svgPath = join(root, 'art', `${slot}.svg`)
  const pngPath = join(root, 'art', `${slot}.png`)
  const warnings: string[] = []

  if (existsSync(svgPath)) {
    if (existsSync(pngPath)) warnings.push(`art/${slot}.png is ignored because art/${slot}.svg exists`)
    const svg = readFileSync(svgPath, 'utf8')
    const size = svgSize(svg)
    if (!size) warnings.push(`art/${slot}.svg has no viewBox; add one so it scales predictably`)
    else {
      const w = aspectWarning(slot, size.width, size.height)
      if (w) warnings.push(w)
    }
    if (/<text\b/i.test(svg))
      warnings.push(
        `art/${slot}.svg contains <text>; it renders with fonts installed here and may differ elsewhere: convert text to outlines`,
      )
    if (/\b(?:xlink:)?href\s*=\s*["'](?!data:|#)/i.test(svg))
      warnings.push(
        `art/${slot}.svg links to external files; embed images in the SVG or they will be missing`,
      )
    return {
      slot,
      source: `art/${slot}.svg`,
      dataUri: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
      svgText: svg,
      pdfDpi: MAX_DPI,
      warnings,
    }
  }

  if (existsSync(pngPath)) {
    const png = readFileSync(pngPath)
    const { width, height } = pngSize(png)
    // Cover fit: the image is scaled until both dimensions fill the face.
    const dpi = Math.min(width / (FACE_WIDTH_MM / 25.4), height / (FACE_HEIGHT_MM / 25.4))
    if (dpi < MIN_DPI) {
      const need = `${Math.ceil((FACE_WIDTH_MM / 25.4) * MIN_DPI)} × ${Math.ceil((FACE_HEIGHT_MM / 25.4) * MIN_DPI)} px`
      warnings.push(
        `art/${slot}.png is ${width} × ${height} px (${Math.round(dpi)} dpi on the card); ${need} or more prints sharp`,
      )
    }
    const w = aspectWarning(slot, width, height)
    if (w) warnings.push(w)
    return {
      slot,
      source: `art/${slot}.png`,
      dataUri: `data:image/png;base64,${png.toString('base64')}`,
      pdfDpi: Math.round(Math.min(MAX_DPI, Math.max(MIN_DPI, dpi))),
      warnings,
    }
  }

  const svg = placeholderSvg(slot)
  return {
    slot,
    source: 'placeholder',
    dataUri: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
    svgText: svg,
    pdfDpi: MAX_DPI,
    warnings,
  }
}

/**
 * Nest an SVG document inside another as a `<svg>` element filling (0, 0, w, h), cropped to cover
 * like `<image preserveAspectRatio="xMidYMid slice">`. Unlike an `<image>`, nested content keeps
 * access to the renderer's fonts.
 */
export function nestSvg(svg: string, w: number, h: number): string {
  const body = svg.replace(/<\?xml[\s\S]*?\?>/, '').replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>/i, '')
  return body.replace(/<svg\b([^>]*?)(\/?)>/i, (_tag, attrs: string, selfClose: string) => {
    let kept = attrs.replace(/\s(?:x|y|width|height|preserveAspectRatio)\s*=\s*(?:"[^"]*"|'[^']*')/g, '')
    if (!/\sviewBox\s*=/.test(kept)) {
      const size = svgSize(svg)
      if (size) kept += ` viewBox="0 0 ${size.width} ${size.height}"`
    }
    return `<svg${kept} x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice"${selfClose}>`
  })
}

/** Render art to RGB pixels at `art.pdfDpi`, cropped exactly as the SVG output crops it. */
export function rasterizeArt(art: Art, widthMm: number, heightMm: number): RasterImage {
  const px = Math.round((widthMm / 25.4) * art.pdfDpi)
  const content = art.svgText
    ? nestSvg(art.svgText, widthMm, heightMm)
    : `<image href="${art.dataUri}" x="0" y="0" width="${widthMm}" height="${heightMm}" preserveAspectRatio="xMidYMid slice"/>`
  const wrapper = `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}" height="${heightMm}" viewBox="0 0 ${widthMm} ${heightMm}">${content}</svg>`
  const rendered = new Resvg(wrapper, {
    fitTo: { mode: 'width', value: px },
    background: '#ffffff',
    font: { loadSystemFonts: true },
  }).render()
  const { width, height, pixels } = rendered
  const rgb = Buffer.alloc(width * height * 3)
  for (let i = 0, j = 0; i < pixels.length; i += 4, j += 3) {
    rgb[j] = pixels[i]
    rgb[j + 1] = pixels[i + 1]
    rgb[j + 2] = pixels[i + 2]
  }
  return { width, height, rgb }
}

/** Stand-in artwork: a night-green card with snow, and a small fir on the front. No text. */
export function placeholderSvg(slot: ArtSlot): string {
  const W = FACE_WIDTH_MM
  const H = FACE_HEIGHT_MM
  const rand = mulberry32(hashString(`placeholder-${slot}`))
  const snow: string[] = []
  for (let i = 0; i < 80; i++) {
    const x = (rand() * W).toFixed(2)
    const y = (rand() * H).toFixed(2)
    const r = (0.15 + rand() * 0.45).toFixed(2)
    const o = (0.35 + rand() * 0.55).toFixed(2)
    snow.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="#ffffff" fill-opacity="${o}"/>`)
  }
  const fir =
    slot === 'front'
      ? `<g>
  <rect x="25.6" y="45" width="4.8" height="5.5" fill="#6b4426"/>
  <polygon points="28,25 12,46 44,46" fill="#2c7a52"/>
  <polygon points="28,18 15,36 41,36" fill="#34905f"/>
  <polygon points="28,11.5 18.5,27 37.5,27" fill="#3fa56d"/>
  <circle cx="22" cy="41" r="1.1" fill="#e2b553"/><circle cx="34.5" cy="38" r="1.1" fill="#d6463b"/>
  <circle cx="25.5" cy="31" r="1" fill="#d6463b"/><circle cx="32" cy="24" r="1" fill="#e2b553"/>
  <polygon points="28,7.8 28.79,10.11 31.23,10.15 29.28,11.62 30,13.95 28,12.55 26,13.95 26.72,11.62 24.77,10.15 27.21,10.11" fill="#f2c94c"/>
</g>`
      : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">
<defs><radialGradient id="bg" cx="0.3" cy="0.25" r="0.95"><stop offset="0" stop-color="#1f5a45"/><stop offset="1" stop-color="#0c261e"/></radialGradient></defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
${snow.join('\n')}
${fir}
</svg>`
}
