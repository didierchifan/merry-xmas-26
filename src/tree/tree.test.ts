import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../random.ts'
import { generateTree, MAX_INSTANCES, quatFromY, treeSeed, TRUNK_SINK, type TreeData } from './generate.ts'
import { DEFAULT_TREE_STYLE, KNOBS, PALETTES, resolveStyle, type TreeStyle } from './style.ts'
import { elastic, invSmoothstep, PHASES, pop, reachTime, smoothstep } from './timeline.ts'

const seeds = (() => {
  const rand = mulberry32(2026)
  return Array.from({ length: 50 }, () => Math.floor(rand() * 2 ** 32))
})()

const EPS = 1e-6
const inWindow = (birth: number, duration: number, [a, b]: readonly [number, number]) =>
  birth >= a - EPS && birth + duration <= b + EPS && duration > 0

function allFinite(tree: TreeData) {
  const arrays = [
    tree.wood.base,
    tree.wood.quat,
    tree.wood.shape,
    tree.wood.timing,
    tree.needles.base,
    tree.needles.quat,
    tree.needles.shape,
    tree.needles.timing,
    tree.ornaments.center,
    tree.ornaments.params,
    tree.bulbs.center,
    tree.bulbs.params,
  ]
  return arrays.every((a) => a.every(Number.isFinite))
}

describe('timeline', () => {
  it('invSmoothstep inverts smoothstep', () => {
    for (let i = 0; i <= 20; i++) {
      const t = i / 20
      expect(invSmoothstep(smoothstep(0, 1, t))).toBeCloseTo(t, 6)
    }
  })

  it('reachTime is when a part reaches a fraction of its length', () => {
    expect(smoothstep(0.2, 0.3, reachTime(0.2, 0.1, 0.37))).toBeCloseTo(0.37, 6)
  })

  it('elastic and pop start at 0, end at 1 and overshoot a little', () => {
    for (const [fn, maxOvershoot] of [
      [elastic, 0.1],
      [pop, 0.31],
    ] as const) {
      expect(fn(0)).toBeCloseTo(0, 9)
      expect(fn(1)).toBeCloseTo(1, 9)
      let peak = 0
      for (let i = 0; i <= 200; i++) peak = Math.max(peak, fn(i / 200))
      expect(peak).toBeGreaterThan(1.02)
      expect(peak).toBeLessThan(1 + maxOvershoot)
    }
  })
})

describe('generateTree', () => {
  it('is deterministic', () => {
    for (const seed of [seeds[0], seeds[1], 'alex']) {
      const a = generateTree(seed, DEFAULT_TREE_STYLE)
      const b = generateTree(seed, DEFAULT_TREE_STYLE)
      expect(b).toEqual(a)
    }
  })

  it('uses the card id as the seed', () => {
    expect(generateTree('alex', DEFAULT_TREE_STYLE)).toEqual(
      generateTree(treeSeed('alex'), DEFAULT_TREE_STYLE),
    )
  })

  it(`stays under ${MAX_INSTANCES} instances and inside its rules for 50 random seeds`, () => {
    for (const seed of seeds) {
      const tree = generateTree(seed, DEFAULT_TREE_STYLE)
      const s = tree.summary
      expect(tree.instanceCount).toBeLessThan(MAX_INSTANCES)
      expect(tree.instanceCount).toBe(
        tree.wood.count + tree.needles.count + tree.ornaments.count + tree.bulbs.count + 1,
      )
      expect(s.whorls).toBeGreaterThanOrEqual(7)
      expect(s.whorls).toBeLessThanOrEqual(12)
      expect(s.sideBranches).toBeGreaterThan(0)
      expect(tree.heightM).toBeGreaterThanOrEqual(0.12)
      expect(tree.heightM).toBeLessThanOrEqual(0.15)
      expect(PALETTES[s.palette].length).toBeGreaterThanOrEqual(3)
      expect(PALETTES[s.palette].length).toBeLessThanOrEqual(4)
      expect(tree.ornaments.count).toBeGreaterThan(0)
      expect(allFinite(tree)).toBe(true)
    }
  })

  it('stays under budget and still makes a tree at the extreme ends of every knob', () => {
    // "Dense" pushes every knob towards more instances, "sparse" towards fewer.
    const spacingKnobs = new Set(['needleSpacing', 'bulbSpacing'])
    const dense = { ...DEFAULT_TREE_STYLE } as unknown as Record<string, unknown>
    const sparse = { ...DEFAULT_TREE_STYLE } as unknown as Record<string, unknown>
    for (const knob of KNOBS) {
      if (knob.kind !== 'range' && knob.kind !== 'number') continue
      const [more, fewer] = spacingKnobs.has(knob.key) ? [knob.min, knob.max] : [knob.max, knob.min]
      dense[knob.key] = knob.kind === 'range' ? [more, more] : more
      sparse[knob.key] = knob.kind === 'range' ? [fewer, fewer] : fewer
    }
    for (const style of [dense, sparse] as unknown as TreeStyle[])
      for (const seed of seeds.slice(0, 10)) {
        const tree = generateTree(seed, style)
        expect(tree.instanceCount).toBeLessThan(MAX_INSTANCES)
        // Every branch piece carries needles.
        expect(new Set(tree.needles.host).size).toBe(tree.wood.count)
        expect(allFinite(tree)).toBe(true)
      }
  })

  it('keeps every part inside its growth window', () => {
    for (const seed of seeds) {
      const { wood, needles, ornaments, bulbs, star } = generateTree(seed, DEFAULT_TREE_STYLE)
      expect(inWindow(wood.timing[0], wood.timing[1], PHASES.trunk)).toBe(true)
      for (let i = 1; i < wood.count; i++)
        expect(inWindow(wood.timing[i * 4], wood.timing[i * 4 + 1], PHASES.branches)).toBe(true)
      for (let i = 0; i < needles.count; i++)
        expect(inWindow(needles.timing[i * 2], needles.timing[i * 2 + 1], PHASES.needles)).toBe(true)
      for (const [balls, window] of [
        [ornaments, PHASES.ornaments],
        [bulbs, PHASES.bulbs],
      ] as const)
        for (let i = 0; i < balls.count; i++)
          expect(inWindow(balls.params[i * 4 + 2], balls.params[i * 4 + 3], window)).toBe(true)
      expect(inWindow(star.birth, star.duration, PHASES.star)).toBe(true)
    }
  })

  it('grows each part only after what it grows from has reached it', () => {
    // When does a wood piece reach fraction `at` of its own length?
    const reach = (t: TreeData, i: number, at: number) => {
      const [birth, duration, from, to] = t.wood.timing.subarray(i * 4, i * 4 + 4)
      return reachTime(birth, duration, from + at * (to - from))
    }
    for (const seed of seeds.slice(0, 20)) {
      const t = generateTree(seed, DEFAULT_TREE_STYLE)
      for (let i = 1; i < t.wood.count; i++) {
        const p = t.wood.parent[i]
        const [from] = t.wood.timing.subarray(i * 4 + 2, i * 4 + 3)
        // A branch's later segments start exactly where the previous one ends.
        const start = from > 0 ? reach(t, i, 0) : t.wood.timing[i * 4]
        expect(start).toBeGreaterThanOrEqual(reach(t, p, t.wood.parentAt[i]) - EPS)
      }
      for (let i = 0; i < t.needles.count; i++)
        expect(t.needles.timing[i * 2]).toBeGreaterThan(reach(t, t.needles.host[i], t.needles.hostAt[i]))
      for (let i = 0; i < t.ornaments.count; i++)
        expect(t.ornaments.params[i * 4 + 2]).toBeGreaterThan(reach(t, t.ornaments.host[i], 1))
    }
  })

  it('builds a conical fir: trunk at the centre, wide at the bottom, narrow at the top', () => {
    for (const seed of seeds.slice(0, 10)) {
      const t = generateTree(seed, DEFAULT_TREE_STYLE)
      expect(t.wood.base[1]).toBeCloseTo(-TRUNK_SINK)
      const bands = [0, 0, 0]
      for (let i = 0; i < t.needles.count; i++) {
        const y = t.needles.base[i * 3 + 1]
        const r = Math.hypot(t.needles.base[i * 3], t.needles.base[i * 3 + 2])
        expect(y).toBeGreaterThan(0)
        expect(y).toBeLessThan(1.01)
        const band = y < 0.4 ? 0 : y < 0.7 ? 1 : 2
        bands[band] = Math.max(bands[band], r)
      }
      expect(bands[0]).toBeGreaterThan(bands[1])
      expect(bands[1]).toBeGreaterThan(bands[2])
      expect(t.star.center[1]).toBeGreaterThan(1)
    }
  })

  it('gives different seeds clearly different trees', () => {
    const trees = seeds.map((s) => generateTree(s, DEFAULT_TREE_STYLE).summary)
    expect(new Set(trees.map((t) => t.whorls)).size).toBeGreaterThanOrEqual(5)
    expect(new Set(trees.map((t) => t.palette)).size).toBeGreaterThanOrEqual(5)
    expect(new Set(trees.map((t) => t.garland)).size).toBe(3)
    const widths = trees.map((t) => t.crownWidth)
    expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(0.07)
    // Any two of the sample cards differ in at least two visible traits.
    const ids = ['alex', 'sam', 'robin']
    const summaries = ids.map((id) => generateTree(id, DEFAULT_TREE_STYLE).summary)
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const a = summaries[i]
        const b = summaries[j]
        const traits = [
          a.whorls !== b.whorls,
          a.palette !== b.palette,
          a.garland !== b.garland,
          Math.abs(a.crownWidth - b.crownWidth) > 0.02,
          Math.abs(a.droopDeg - b.droopDeg) > 2,
        ]
        expect(traits.filter(Boolean).length).toBeGreaterThanOrEqual(2)
      }
  })

  it('changing one decoration knob leaves the branches alone', () => {
    const a = generateTree('alex', DEFAULT_TREE_STYLE)
    const b = generateTree('alex', { ...DEFAULT_TREE_STYLE, ornamentShare: [0.9, 0.9], palette: 'frost' })
    expect(b.wood).toEqual(a.wood)
    expect(b.ornaments.count).toBeGreaterThan(a.ornaments.count)
  })
})

describe('quatFromY', () => {
  const rotate = (q: number[], v: number[]) => {
    const [x, y, z, w] = q
    const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])]
    return [
      v[0] + w * t[0] + (y * t[2] - z * t[1]),
      v[1] + w * t[1] + (z * t[0] - x * t[2]),
      v[2] + w * t[2] + (x * t[1] - y * t[0]),
    ]
  }
  it('takes +Y to the direction whatever the roll', () => {
    const dirs: [number, number, number][] = [
      [0, 1, 0],
      [1, 0, 0],
      [0, -1, 0],
      [0.6, -0.48, 0.64],
    ]
    for (const d of dirs)
      for (const roll of [0, 1, 4]) {
        const out = rotate(quatFromY(d, roll), [0, 1, 0])
        out.forEach((v, i) => expect(v).toBeCloseTo(d[i], 6))
      }
  })
})

describe('resolveStyle', () => {
  it('fills gaps with defaults and clamps to the knob bounds', () => {
    const s = resolveStyle({
      whorls: [3, 20],
      needleLength: 9,
      bark: 'red',
      palette: 'nope',
      droopDeg: [10, 5],
    })
    expect(s.whorls).toEqual([7, 12])
    expect(s.needleLength).toBe(0.08)
    expect(s.bark).toBe(DEFAULT_TREE_STYLE.bark)
    expect(s.palette).toBe('seeded')
    expect(s.droopDeg).toEqual([5, 10])
    expect(resolveStyle(null)).toEqual(DEFAULT_TREE_STYLE)
  })
})
