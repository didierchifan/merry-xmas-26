import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCardsFile } from '../cards.ts'
import {
  analyzeMarker,
  analyzeMarkerSet,
  cardMarkerIndex,
  hamming,
  markerNumber,
  markerPathData,
  MarkerDesignError,
  parseMarkerDesign,
  parseMarkerSet,
  renderMarkerSvg,
  rotateBits,
} from './design.ts'

const base = {
  name: 'test',
  sizeMm: 40,
  marginMm: 5,
  borderCells: 1,
  bits: ['...###', '##.#.#', '..#...', '##.###', '##.#..', '#..#..'],
}

describe('parseMarkerDesign', () => {
  it('derives cell size and footprint', () => {
    const d = parseMarkerDesign(base)
    expect(d.n).toBe(6)
    expect(d.gridCells).toBe(8)
    expect(d.cellMm).toBe(5)
    expect(d.footprintMm).toBe(50)
    expect(d.bits[3]).toBe(1)
    expect(d.bits[0]).toBe(0)
  })

  it('lists every problem at once', () => {
    try {
      parseMarkerDesign({ ...base, sizeMm: -1, bits: ['#.', '#x#'] })
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(MarkerDesignError)
      const problems = (err as MarkerDesignError).problems.join('\n')
      expect(problems).toMatch(/sizeMm/)
      expect(problems).toMatch(/3–10 rows/)
      expect(problems).toMatch(/"x"/)
    }
  })
})

describe('rotateBits', () => {
  it('rotates clockwise and returns to the start after four turns', () => {
    const bits = Uint8Array.from([1, 0, 0, 0, 0, 0, 0, 0, 0])
    const r = rotateBits(bits, 3)
    expect(Array.from(r)).toEqual([0, 0, 1, 0, 0, 0, 0, 0, 0])
    let back: Uint8Array = bits
    for (let i = 0; i < 4; i++) back = rotateBits(back, 3)
    expect(hamming(back, bits)).toBe(0)
  })
})

const committed = () =>
  parseMarkerSet(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../marker/marker.json'), 'utf8')))

describe('the committed markers', () => {
  it('has one for every card, none mistakable for another', () => {
    const set = committed()
    const a = analyzeMarkerSet(set)
    expect(set.markers.length).toBe(68)
    expect(a.issues.filter((i) => i.level === 'error')).toEqual([])
    // 14 for 01–67; 68 was added after the set was full and is 13 from its nearest.
    expect(a.setDistance).toBeGreaterThanOrEqual(13)
    for (const m of a.markers) expect(m.rotationDistance).toBeGreaterThanOrEqual(14)
  })

  it('keeps card 01 on the first marker, the one tested on screens so far', () => {
    const first = analyzeMarker(committed().markers[0])
    expect(first.rotationDistance).toBe(24)
    expect(first.blackRatio).toBe(0.5)
  })

  it('has a marker for every card in cards.json, numbered by its id', () => {
    const set = committed()
    const cards = parseCardsFile(
      JSON.parse(readFileSync(resolve(import.meta.dirname, '../../cards.json'), 'utf8')),
    ).cards
    for (const card of cards) {
      const index = cardMarkerIndex(card.id, set.markers.length)
      expect(index, `card "${card.id}"`).not.toBeNull()
      expect(markerNumber(index!)).toBe(card.id)
    }
  })
})

describe('parseMarkerSet', () => {
  const set = { name: 'fir', sizeMm: 36, marginMm: 4.5, borderCells: 1, markers: [base.bits, base.bits] }

  it('names the markers by card number and shares the layout', () => {
    const s = parseMarkerSet(set)
    expect(s.markers.map((m) => m.name)).toEqual(['fir-01', 'fir-02'])
    expect(s.footprintMm).toBe(45)
  })

  it('says which marker is malformed', () => {
    expect(() => parseMarkerSet({ ...set, markers: [base.bits, ['#.']] })).toThrow(/marker 02/)
  })

  it('rejects two markers that are the same card turned round', () => {
    const turned = rotateBits(parseMarkerDesign(base).bits, 6)
    const rows = Array.from({ length: 6 }, (_, r) =>
      [...turned.slice(r * 6, r * 6 + 6)].map((b) => (b ? '#' : '.')).join(''),
    )
    const a = analyzeMarkerSet(parseMarkerSet({ ...set, markers: [base.bits, rows] }))
    expect(a.setDistance).toBe(0)
    expect(a.issues.some((i) => i.level === 'error' && /mistake one card/.test(i.message))).toBe(true)
  })
})

describe('card numbers', () => {
  it('maps ids to markers and back', () => {
    expect(markerNumber(0)).toBe('01')
    expect(markerNumber(29)).toBe('30')
    expect(cardMarkerIndex('07', 30)).toBe(6)
    expect(cardMarkerIndex('7', 30)).toBeNull()
    expect(cardMarkerIndex('31', 30)).toBeNull()
    expect(cardMarkerIndex('00', 30)).toBeNull()
    expect(cardMarkerIndex('alex', 30)).toBeNull()
  })
})

describe('analyzeMarker', () => {
  it('rejects a rotation-symmetric pattern', () => {
    const a = analyzeMarker(parseMarkerDesign({ ...base, bits: ['#.#', '.#.', '#.#'] }))
    expect(a.rotationDistance).toBe(0)
    expect(a.issues.some((i) => i.level === 'error' && /rotations/.test(i.message))).toBe(true)
  })

  it('rejects a margin narrower than one cell', () => {
    const a = analyzeMarker(parseMarkerDesign({ ...base, marginMm: 2 }))
    expect(a.issues.some((i) => i.level === 'error' && /margin/.test(i.message))).toBe(true)
  })
})

describe('SVG output', () => {
  it('covers exactly the black cells', () => {
    const d = parseMarkerDesign(base)
    const area = [...markerPathData(d).matchAll(/h([\d.]+)v([\d.]+)/g)].reduce(
      (s, m) => s + Number(m[1]) * Number(m[2]),
      0,
    )
    const borderCells = d.gridCells ** 2 - d.n ** 2
    const black = d.bits.reduce((s, v) => s + v, 0)
    expect(area).toBeCloseTo((borderCells + black) * d.cellMm ** 2, 6)
  })

  it('is true size in mm', () => {
    const svg = renderMarkerSvg(parseMarkerDesign(base))
    expect(svg).toContain('width="50mm" height="50mm" viewBox="0 0 50 50"')
  })
})
