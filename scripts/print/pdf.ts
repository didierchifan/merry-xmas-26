/**
 * A small PDF 1.6 writer for print files: vector shapes in mm, embedded art, a CutContour spot colour,
 * one optional-content layer per face layer, and TrimBox/BleedBox on every page so a print shop knows
 * where to cut.
 */
import { deflateSync } from 'node:zlib'
import type { Art, RasterImage } from './art.ts'
import type { Face, Ink, Rect, Shape } from './face.ts'

export const PT_PER_MM = 72 / 25.4

/** PDF number: at most 4 decimals, never exponent notation. */
export const num = (v: number): string => {
  const r = Math.round(v * 10000) / 10000
  return Object.is(r, -0) ? '0' : String(r)
}

const latin1 = (s: string) => Buffer.from(s, 'latin1')

/** Low-level object table and cross-reference writer. */
export class PdfWriter {
  private bodies: (Buffer | undefined)[] = []

  reserve(): number {
    this.bodies.push(undefined)
    return this.bodies.length
  }

  set(id: number, body: string | Buffer): void {
    this.bodies[id - 1] = typeof body === 'string' ? latin1(body) : body
  }

  add(body: string | Buffer): number {
    const id = this.reserve()
    this.set(id, body)
    return id
  }

  addStream(dict: string, data: Buffer): number {
    const payload = deflateSync(data)
    return this.add(
      Buffer.concat([
        latin1(`<< ${dict} /Filter /FlateDecode /Length ${payload.length} >>\nstream\n`),
        payload,
        latin1('\nendstream'),
      ]),
    )
  }

  serialize(rootId: number, infoId: number): Buffer {
    const chunks: Buffer[] = []
    let offset = 0
    const push = (b: Buffer) => {
      chunks.push(b)
      offset += b.length
    }
    push(latin1('%PDF-1.6\n%\xe2\xe3\xcf\xd3\n'))
    const offsets: number[] = []
    this.bodies.forEach((body, i) => {
      if (!body) throw new Error(`PDF object ${i + 1} was reserved but never written`)
      offsets.push(offset)
      push(latin1(`${i + 1} 0 obj\n`))
      push(body)
      push(latin1('\nendobj\n'))
    })
    const xrefAt = offset
    const size = this.bodies.length + 1
    let xref = `xref\n0 ${size}\n0000000000 65535 f \n`
    for (const o of offsets) xref += `${String(o).padStart(10, '0')} 00000 n \n`
    xref += `trailer\n<< /Size ${size} /Root ${rootId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`
    push(latin1(xref))
    return Buffer.concat(chunks)
  }
}

/**
 * A PDF string literal in the standard fonts' WinAnsi encoding. Latin-1 letters (â, î, é…) are kept;
 * others lose their accents (ă → a, ș → s); anything left over becomes "?".
 */
export const pdfString = (s: string): string => {
  let out = ''
  for (const ch of s) {
    const plain = ch.codePointAt(0)! > 0xff ? ch.normalize('NFD').replace(/\p{M}/gu, '') : ch
    const code = plain.length === 1 ? plain.charCodeAt(0) : -1
    if (code >= 0x20 && code <= 0x7e) out += /[\\()]/.test(plain) ? `\\${plain}` : plain
    else if (code >= 0xa0 && code <= 0xff) out += `\\${code.toString(8)}`
    else out += '?'
  }
  return `(${out})`
}

export interface PageSpec {
  widthMm: number
  heightMm: number
  /** Cut box; omit for pages that are not cut (e.g. a home-print sheet). */
  trimMm?: Rect
  /** Content in mm with y pointing down, as produced by faceOps and the helpers below. */
  content: string
}

/** A print document: pages share one resource dictionary (art images, layers, fonts, spot colour). */
export class PrintDocument {
  private readonly w = new PdfWriter()
  private readonly title: string
  private readonly rasterize: (art: Art, widthMm: number, heightMm: number) => RasterImage
  private readonly pagesId: number
  private readonly resourcesId: number
  private readonly cutColorSpaceId: number
  private readonly fontId: number
  private readonly pageIds: number[] = []
  private readonly layers = new Map<string, { name: string; id: number }>()
  private readonly images = new Map<string, { name: string; id: number }>()
  private readonly contentCache = new Map<string, number>()

  constructor(title: string, rasterize: (art: Art, widthMm: number, heightMm: number) => RasterImage) {
    this.title = title
    this.rasterize = rasterize
    this.pagesId = this.w.reserve()
    this.resourcesId = this.w.reserve()
    // CutContour: the spot colour name cutting plotters and print RIPs look for; shows as magenta.
    this.cutColorSpaceId = this.w.add(
      '[/Separation /CutContour /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [0 1 0 0] /N 1 >>]',
    )
    this.fontId = this.w.add(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    )
  }

  /** Resource name of the optional-content group for a layer (created on first use). */
  layer(id: string, label: string): string {
    let entry = this.layers.get(id)
    if (!entry) {
      entry = {
        name: `OC${this.layers.size + 1}`,
        id: this.w.add(`<< /Type /OCG /Name ${pdfString(label)} >>`),
      }
      this.layers.set(id, entry)
    }
    return entry.name
  }

  /** Resource name of an art image rendered at the given size (embedded once, reused by every page). */
  image(art: Art, widthMm: number, heightMm: number): string {
    const key = `${art.source}|${art.slot}|${widthMm}x${heightMm}`
    let entry = this.images.get(key)
    if (!entry) {
      const img = this.rasterize(art, widthMm, heightMm)
      const id = this.w.addStream(
        `/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8`,
        img.rgb,
      )
      entry = { name: `Im${this.images.size + 1}`, id }
      this.images.set(key, entry)
    }
    return entry.name
  }

  /**
   * Add a page. Pages with identical content (every card back, for instance) share one content
   * stream object.
   */
  addPage(page: PageSpec): void {
    const W = page.widthMm * PT_PER_MM
    const H = page.heightMm * PT_PER_MM
    const content = `q ${num(PT_PER_MM)} 0 0 ${num(-PT_PER_MM)} 0 ${num(H)} cm\n${page.content}\nQ`
    let contentId = this.contentCache.get(content)
    if (contentId === undefined) {
      contentId = this.w.addStream('', latin1(content))
      this.contentCache.set(content, contentId)
    }
    const box = (r: Rect) =>
      `[${num(r.x * PT_PER_MM)} ${num(H - (r.y + r.h) * PT_PER_MM)} ${num((r.x + r.w) * PT_PER_MM)} ${num(H - r.y * PT_PER_MM)}]`
    const media = `[0 0 ${num(W)} ${num(H)}]`
    const trim = page.trimMm ? box(page.trimMm) : media
    this.pageIds.push(
      this.w.add(
        `<< /Type /Page /Parent ${this.pagesId} 0 R /MediaBox ${media} /BleedBox ${media} /TrimBox ${trim} ` +
          `/Resources ${this.resourcesId} 0 R /Contents ${contentId} 0 R >>`,
      ),
    )
  }

  toBuffer(): Buffer {
    const refs = (m: Map<string, { name: string; id: number }>) =>
      [...m.values()].map((e) => `/${e.name} ${e.id} 0 R`).join(' ')
    this.w.set(
      this.resourcesId,
      `<< /ProcSet [/PDF /Text /ImageC] /XObject << ${refs(this.images)} >> /Properties << ${refs(this.layers)} >> ` +
        `/ColorSpace << /CSCut ${this.cutColorSpaceId} 0 R >> /Font << /F1 ${this.fontId} 0 R >> >>`,
    )
    this.w.set(
      this.pagesId,
      `<< /Type /Pages /Kids [${this.pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${this.pageIds.length} >>`,
    )
    const ocgs = [...this.layers.values()].map((e) => `${e.id} 0 R`).join(' ')
    const ocProperties = this.layers.size
      ? ` /OCProperties << /OCGs [${ocgs}] /D << /Order [${ocgs}] /ON [${ocgs}] /OFF [] >> >>`
      : ''
    const rootId = this.w.add(`<< /Type /Catalog /Pages ${this.pagesId} 0 R${ocProperties} >>`)
    const infoId = this.w.add(
      `<< /Title ${pdfString(this.title)} /Producer (merry-christmas-ar npm run cards) >>`,
    )
    return this.w.serialize(rootId, infoId)
  }
}

const fillOp = (ink: Ink): string => (ink === 'black' ? '0 g' : ink === 'white' ? '1 g' : '/CSCut cs 1 scn')
const strokeOp = (ink: Ink): string => (ink === 'black' ? '0 G' : ink === 'white' ? '1 G' : '/CSCut CS 1 SCN')

/** Rounded rectangle path (y down), corners as cubic Béziers. */
export function roundRectPath({ x, y, w, h }: Rect, r: number): string {
  const k = 0.5522847498 * r
  const n = num
  return [
    `${n(x + r)} ${n(y)} m`,
    `${n(x + w - r)} ${n(y)} l`,
    `${n(x + w - r + k)} ${n(y)} ${n(x + w)} ${n(y + r - k)} ${n(x + w)} ${n(y + r)} c`,
    `${n(x + w)} ${n(y + h - r)} l`,
    `${n(x + w)} ${n(y + h - r + k)} ${n(x + w - r + k)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)} c`,
    `${n(x + r)} ${n(y + h)} l`,
    `${n(x + r - k)} ${n(y + h)} ${n(x)} ${n(y + h - r + k)} ${n(x)} ${n(y + h - r)} c`,
    `${n(x)} ${n(y + r)} l`,
    `${n(x)} ${n(y + r - k)} ${n(x + r - k)} ${n(y)} ${n(x + r)} ${n(y)} c`,
    'h',
  ].join(' ')
}

function shapeOps(s: Shape, doc: PrintDocument): string {
  switch (s.kind) {
    case 'rects':
      // One path for all rectangles: no hairline seams between touching cells.
      return `${fillOp(s.fill)}\n${s.rects.map((r) => `${num(r.x)} ${num(r.y)} ${num(r.w)} ${num(r.h)} re`).join('\n')}\nf`
    case 'roundRect': {
      const ops: string[] = []
      if (s.fill) ops.push(fillOp(s.fill))
      if (s.stroke) ops.push(strokeOp(s.stroke.ink), `${num(s.stroke.width)} w`)
      ops.push(roundRectPath(s.rect, s.r), s.fill && s.stroke ? 'B' : s.fill ? 'f' : 'S')
      return ops.join('\n')
    }
    case 'image': {
      const { x, y, w, h } = s.rect
      const name = doc.image(s.art, w, h)
      // Image space is a unit square with its first row at the top: map it onto the rect (y down).
      return `q ${num(w)} 0 0 ${num(-h)} ${num(x)} ${num(y + h)} cm /${name} Do Q`
    }
  }
}

/** Content operators for a face placed with its artboard's top-left at (x, y) mm, clipped to the artboard. */
export function faceOps(face: Face, doc: PrintDocument, x = 0, y = 0): string {
  const out = ['q', `1 0 0 1 ${num(x)} ${num(y)} cm`, `0 0 ${num(face.width)} ${num(face.height)} re W n`]
  for (const layer of face.layers) {
    out.push(`/OC /${doc.layer(layer.id, layer.label)} BDC`)
    for (const shape of layer.shapes) out.push(shapeOps(shape, doc))
    out.push('EMC')
  }
  out.push('Q')
  return out.join('\n')
}

/** Left-aligned Helvetica text with its baseline at (x, y) mm. */
export function textOps(x: number, y: number, sizeMm: number, text: string): string {
  return `0 g BT /F1 ${num(sizeMm)} Tf 1 0 0 -1 ${num(x)} ${num(y)} Tm ${pdfString(text)} Tj ET`
}
