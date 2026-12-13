/**
 * A card face as layered vector shapes in mm (origin at the artboard's top-left, bleed included).
 * The SVG writer below and the PDF writer (pdf.ts) both draw from this one description.
 */
import { rectsPathData, type Rect } from '../../src/marker/design.ts'
import type { Art } from './art.ts'

export type { Rect }

/** black/white are process inks; cut is the CutContour spot colour a cutter reads. */
export type Ink = 'black' | 'white' | 'cut'

export type Shape =
  | { kind: 'rects'; rects: Rect[]; fill: Ink }
  | { kind: 'roundRect'; rect: Rect; r: number; fill?: Ink; stroke?: { ink: Ink; width: number } }
  | { kind: 'image'; art: Art; rect: Rect }

export interface Layer {
  id: string
  label: string
  shapes: Shape[]
}

export interface Face {
  title: string
  width: number
  height: number
  /** Where the card is cut. */
  trim: Rect
  layers: Layer[]
}

/** How each ink looks on screen and in the SVG files. */
export const INK_RGB: Record<Ink, string> = { black: '#000000', white: '#ffffff', cut: '#ec008c' }

const fmt = (v: number): string => String(Math.round(v * 1000) / 1000)

export const escapeXml = (s: string): string =>
  s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!)

function shapeSvg(s: Shape): string {
  switch (s.kind) {
    case 'rects':
      return `<path d="${rectsPathData(s.rects)}" fill="${INK_RGB[s.fill]}"/>`
    case 'roundRect': {
      const { x, y, w, h } = s.rect
      const fill = s.fill ? INK_RGB[s.fill] : 'none'
      const stroke = s.stroke
        ? ` stroke="${INK_RGB[s.stroke.ink]}" stroke-width="${fmt(s.stroke.width)}"`
        : ''
      return `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(s.r)}" ry="${fmt(s.r)}" fill="${fill}"${stroke}/>`
    }
    case 'image': {
      const { x, y, w, h } = s.rect
      return `<image href="${s.art.dataUri}" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" preserveAspectRatio="xMidYMid slice"/>`
    }
  }
}

/**
 * True-size SVG. Each layer is a top-level group that Illustrator and Inkscape open as a layer.
 */
export function faceToSvg(face: Face): string {
  const w = fmt(face.width)
  const h = fmt(face.height)
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">`,
    `<title>${escapeXml(face.title)}</title>`,
  ]
  for (const layer of face.layers) {
    lines.push(
      `<g id="${layer.id}" inkscape:groupmode="layer" inkscape:label="${escapeXml(layer.label)}">`,
      ...layer.shapes.map(shapeSvg),
      `</g>`,
    )
  }
  lines.push('</svg>', '')
  return lines.join('\n')
}
