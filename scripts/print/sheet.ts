/**
 * Home printing: cards tiled on A4/Letter, fronts on one page and backs on the next, mirrored so
 * that duplex printing (flip on long edge) puts each back behind its front. Every page carries a
 * 100 mm bar: the tracker assumes the marker is exactly its design size, so the print must not be scaled.
 */
import type { HomePaper } from '../../src/cards.ts'
import type { Face } from './face.ts'
import { faceOps, num, textOps, type PageSpec, type PrintDocument } from './pdf.ts'

export const PAPER_MM: Record<HomePaper, { w: number; h: number }> = {
  a4: { w: 210, h: 297 },
  letter: { w: 215.9, h: 279.4 },
}

const MARGIN = 8
const HEADER = 30
const GAP = 4

export interface SheetGrid {
  cols: number
  rows: number
  x0: number
  y0: number
  pitchX: number
  pitchY: number
}

export function sheetGrid(paper: HomePaper, faceW: number, faceH: number): SheetGrid {
  const { w, h } = PAPER_MM[paper]
  const cols = Math.floor((w - 2 * MARGIN + GAP) / (faceW + GAP))
  const rows = Math.floor((h - HEADER - MARGIN + GAP) / (faceH + GAP))
  const gridW = cols * faceW + (cols - 1) * GAP
  return { cols, rows, x0: (w - gridW) / 2, y0: HEADER, pitchX: faceW + GAP, pitchY: faceH + GAP }
}

/** A 100 mm scale bar with 10 mm blocks, its top-left at (x, y). */
function calibrationBar(x: number, y: number): string {
  const ops = ['0 g']
  for (let i = 0; i < 10; i += 2) ops.push(`${num(x + i * 10)} ${num(y)} 10 2.5 re`)
  ops.push('f', '0 G 0.15 w', `${num(x)} ${num(y)} 100 2.5 re S`)
  for (let i = 0; i <= 20; i++) {
    const tx = x + i * 5
    ops.push(`${num(tx)} ${num(y + 2.5)} m ${num(tx)} ${num(y + (i % 2 ? 3.3 : 4))} l S`)
  }
  ops.push(
    textOps(x, y + 7, 2.6, '0'),
    textOps(x + 48.6, y + 7, 2.6, '50'),
    textOps(x + 95, y + 7, 2.6, '100 mm'),
  )
  return ops.join('\n')
}

function header(line1: string, line2: string): string {
  const x = MARGIN + 2
  return [textOps(x, 10, 3.6, line1), textOps(x, 14.5, 2.6, line2), calibrationBar(x, 18.5)].join('\n')
}

export function homeSheetPages(
  doc: PrintDocument,
  paper: HomePaper,
  cards: { front: Face; back: Face; label: string }[],
  markerMm: number,
): PageSpec[] {
  const { w, h } = PAPER_MM[paper]
  const g = sheetGrid(paper, cards[0].back.width, cards[0].back.height)
  const perSheet = g.cols * g.rows
  const sheets = Math.ceil(cards.length / perSheet)
  const pages: PageSpec[] = []
  const scaleNote = `Print at 100% / Actual size. The bar must measure 100 mm and the black marker square ${markerMm} mm.`

  for (let s = 0; s < sheets; s++) {
    const batch = cards.slice(s * perSheet, (s + 1) * perSheet)
    const frontOps = [header(`Card fronts - sheet ${s + 1} of ${sheets}`, scaleNote)]
    const backOps = [header(`Card backs - print on the reverse, flip on the long edge`, scaleNote)]
    batch.forEach(({ front, back, label }, i) => {
      const col = i % g.cols
      const row = Math.floor(i / g.cols)
      const x = g.x0 + col * g.pitchX
      const y = g.y0 + row * g.pitchY
      frontOps.push(faceOps(front, doc, x, y), textOps(x + 1, y + front.height + 2.6, 2, label))
      // Long-edge flip mirrors the page left to right; each card's own marker lands behind it.
      backOps.push(faceOps(back, doc, w - x - back.width, y))
    })
    pages.push(
      { widthMm: w, heightMm: h, content: frontOps.join('\n') },
      { widthMm: w, heightMm: h, content: backOps.join('\n') },
    )
  }
  return pages
}
