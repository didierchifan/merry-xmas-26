import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  analyzeMarker,
  hamming,
  markerPathData,
  MarkerDesignError,
  parseMarkerDesign,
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

describe('analyzeMarker', () => {
  it('passes the committed design with the maximum rotation gap for 6×6', () => {
    const raw = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../marker/marker.json'), 'utf8'))
    const a = analyzeMarker(parseMarkerDesign(raw))
    expect(a.issues.filter((i) => i.level === 'error')).toEqual([])
    expect(a.rotationDistance).toBe(24)
    expect(a.blackRatio).toBe(0.5)
  })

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
