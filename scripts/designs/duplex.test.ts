import { describe, expect, it } from 'vitest'
import { BLEED_MM, CARD_CORNER_RADIUS_MM, CARD_HEIGHT_MM, CARD_WIDTH_MM } from '../../src/card/geometry.ts'
import {
  A4_MM,
  backSlot,
  cutSvg,
  duplexHtml,
  duplexPages,
  planSheets,
  sheetGeometry,
  type SheetFace,
  type Slot,
} from './duplex.ts'

const g = sheetGeometry(A4_MM)
const face = (name: string): SheetFace => ({
  background: `file:///${name}.jpg`,
  style: '--ink:#fff',
  svg: name,
})
const ids = Array.from({ length: 66 }, (_, i) => String(i + 1).padStart(2, '0'))
const backs = ids.map((id) => face(`back-${id}`))
const front = face('front')
const notes = { front: 'front note', back: 'back note' }

/** A card's printed area, bleed included. */
const inked = (s: Slot) => ({
  left: s.x - BLEED_MM,
  top: s.y - BLEED_MM,
  right: s.x + CARD_WIDTH_MM + BLEED_MM,
  bottom: s.y + CARD_HEIGHT_MM + BLEED_MM,
})

describe('sheet geometry', () => {
  it('puts 6 upright cards on A4, centred, with room for the header', () => {
    expect(g.problems).toEqual([])
    expect(g.slots).toHaveLength(6)
    expect(g.card).toEqual({ w: CARD_WIDTH_MM, h: CARD_HEIGHT_MM })
    expect(g.marginMm.x).toBeCloseTo(48, 6)
    expect(g.marginMm.y).toBeCloseTo(14.1, 6)
    const left = Math.min(...g.slots.map((s) => s.x))
    const right = Math.max(...g.slots.map((s) => s.x + CARD_WIDTH_MM))
    expect(left).toBeCloseTo(A4_MM.w - right, 6)
  })

  it('leaves the bleeds room between the cards, without overlapping', () => {
    const boxes = g.slots.map(inked)
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1)) {
        const apart = Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom)
        expect(apart).toBeGreaterThanOrEqual(-1e-9)
      }
  })

  it("keeps the page's sides and corners blank for the cutter", () => {
    for (const box of g.slots.map(inked)) {
      expect(box.left).toBeGreaterThanOrEqual(40)
      expect(A4_MM.w - box.right).toBeGreaterThanOrEqual(40)
      expect(box.top).toBeGreaterThanOrEqual(10)
      expect(A4_MM.h - box.bottom).toBeGreaterThanOrEqual(10)
    }
  })
})

describe('backs', () => {
  it('lie behind their fronts after a flip on the long edge', () => {
    // Top-left front ↔ top-right back, and so on: mirrored left to right, same row.
    expect(backSlot(g, g.slots[0]!)).toEqual(g.slots[1])
    expect(backSlot(g, g.slots[1]!)).toEqual(g.slots[0])
    expect(backSlot(g, g.slots[4]!)).toEqual(g.slots[5])
    for (const s of g.slots) {
      const b = backSlot(g, s)
      // Flipping the sheet back over takes the back's right edge to the front's left edge.
      expect(A4_MM.w - (b.x + CARD_WIDTH_MM)).toBeCloseTo(s.x, 9)
      expect(b.y).toBe(s.y)
    }
  })
})

describe('planSheets', () => {
  it('fills sheets in order and starts each group on a new one', () => {
    const { sheets, problems } = planSheets(66, 6, [{ start: 32, title: 'VIVA CREDIT' }])
    expect(problems).toEqual([])
    expect(sheets.map((s) => s.end - s.first)).toEqual([6, 6, 6, 6, 6, 2, 6, 6, 6, 6, 6, 4])
    expect(sheets[5]).toEqual({ first: 30, end: 32, title: '' })
    expect(sheets[6]).toEqual({ first: 32, end: 38, title: 'VIVA CREDIT' })
    expect(sheets.at(-1)).toEqual({ first: 62, end: 66, title: 'VIVA CREDIT' })
  })

  it('reports a group that starts outside the cards', () => {
    expect(planSheets(10, 6, [{ start: -1, title: 'X' }]).problems.join()).toMatch(/group "X"/)
    expect(planSheets(10, 6).sheets.map((s) => [s.first, s.end])).toEqual([
      [0, 6],
      [6, 10],
    ])
  })
})

describe('duplexPages', () => {
  const { sheets } = planSheets(66, 6, [{ start: 32, title: 'VIVA CREDIT' }])
  const pages = duplexPages(g, sheets, front, backs, ids, notes)

  it('alternates a page of fronts and a page of their backs', () => {
    expect(pages).toHaveLength(2 * sheets.length)
    pages.forEach((p, i) => expect(p.header[0]).toContain(i % 2 ? ', back' : ', front'))
    expect(pages[0]!.header).toEqual(['Sheet 1 of 12, front · cards 01–06', 'front note'])
    expect(pages[13]!.header).toEqual(['VIVA CREDIT · Sheet 7 of 12, back · cards 33–38', 'back note'])
  })

  it('prints the same front on every card, and each back behind its own front', () => {
    sheets.forEach((sheet, s) => {
      const fronts = pages[2 * s]!.faces
      const behind = pages[2 * s + 1]!.faces
      expect(fronts).toHaveLength(sheet.end - sheet.first)
      expect(behind).toHaveLength(sheet.end - sheet.first)
      fronts.forEach((f, k) => {
        expect(f.face).toBe(front)
        expect(behind[k]!.face).toBe(backs[sheet.first + k])
        expect(behind[k]!.slot).toEqual(backSlot(g, f.slot))
      })
    })
  })

  it('names a lone card on its own', () => {
    const one = duplexPages(g, [{ first: 4, end: 5, title: '' }], front, backs, ids, notes)
    expect(one[0]!.header[0]).toBe('Sheet 1 of 1, front · card 05')
  })
})

describe('duplexHtml', () => {
  const pages = duplexPages(g, planSheets(8, 6).sheets, front, backs, ids, notes)
  const html = duplexHtml('Test', '', '', g, pages)

  it('prints A4 pages with each face bled by its mirrored background', () => {
    expect(html).toContain('@page { size: 210mm 297mm; margin: 0 }')
    expect(html.match(/<section class="page">/g)).toHaveLength(4)
    // A clip per page, as wide as the card and its bleed.
    expect(html).toContain(
      `<clipPath id="bleed-0"><rect x="-3" y="-3" width="${CARD_WIDTH_MM + 6}" height="${CARD_HEIGHT_MM + 6}"/></clipPath>`,
    )
    // Nine images a face: the card and its eight mirrored neighbours.
    const faces = 6 + 6 + 2 + 2
    expect(html.match(/<image /g)).toHaveLength(9 * faces)
    expect(html.match(/>back-0[1-8]</g)).toHaveLength(8)
  })
})

describe('cutSvg', () => {
  it("outlines each card's cut on the fronts, with rounded corners", () => {
    const svg = cutSvg(g)
    expect(svg).toContain('width="210mm" height="297mm" viewBox="0 0 210 297"')
    const rects = [
      ...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="([\d.]+)"/g),
    ]
    expect(rects).toHaveLength(6)
    rects.forEach((m, i) => {
      expect(Number(m[1])).toBeCloseTo(g.slots[i]!.x, 3)
      expect(Number(m[2])).toBeCloseTo(g.slots[i]!.y, 3)
      expect(Number(m[3])).toBe(CARD_WIDTH_MM)
      expect(Number(m[4])).toBe(CARD_HEIGHT_MM)
      expect(Number(m[5])).toBe(CARD_CORNER_RADIUS_MM)
    })
  })
})
