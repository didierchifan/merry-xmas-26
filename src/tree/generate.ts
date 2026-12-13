/**
 * Procedural fir tree, as instance data for the GPU.
 *
 * Units are tree heights: the card surface is y = 0 and the trunk tip is y = 1 (the trunk starts a
 * little below the surface so it can break through the card). `heightM` is the real size.
 *
 * Pure: the same seed and style always give the same arrays. Separate random streams per aspect
 * (shape, branches, needles, ornaments, garland) mean that changing, say, the ornament share in the
 * lab leaves the branches where they were.
 */
import { hashString, mulberry32 } from '../random.ts'
import { PALETTES, TREE_STYLE, type Range, type TreeStyle } from './style.ts'
import { PHASES, reachTime } from './timeline.ts'

export const MAX_INSTANCES = 15_000
/** What the generator aims for, leaving headroom under MAX_INSTANCES. */
export const INSTANCE_TARGET = 14_000
/** How far the trunk starts below the card surface, in tree heights. */
export const TRUNK_SINK = 0.08
const BRANCH_SEGMENTS = 3
/** Lowest a branch tip may sag, and lowest an ornament may hang, in tree heights above the card. */
const MIN_TIP_Y = 0.04
const MIN_ORNAMENT_Y = 0.02
const LEADER_TOP = 1
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
const DEG = Math.PI / 180

type V3 = [number, number, number]

export interface WoodData {
  count: number
  /** xyz: where the piece starts. */
  base: Float32Array
  /** xyzw: rotation taking +Y to the piece's direction. */
  quat: Float32Array
  /** radius at the base, length, tip radius / base radius, unused. */
  shape: Float32Array
  /**
   * birth, duration, segFrom, segTo. A bent branch is several straight pieces sharing one
   * birth/duration; each piece grows over its [segFrom, segTo] share of the branch's progress.
   */
  timing: Float32Array
  /** For checks: the piece this one grows from (−1 for the trunk), and where along it. */
  parent: Int32Array
  parentAt: Float32Array
}

export interface NeedleData {
  count: number
  base: Float32Array
  quat: Float32Array
  /** needle length, tuft length along the branch, shade (0 inner/dark … 1 outer/light), unused. */
  shape: Float32Array
  /** birth, duration. */
  timing: Float32Array
  /** For checks: the wood piece the tuft sits on, and where along it. */
  host: Int32Array
  hostAt: Float32Array
}

export interface BallData {
  count: number
  center: Float32Array
  /** sRGB, 0–1. */
  color: Float32Array
  /** radius, phase (0–1), birth, duration. */
  params: Float32Array
  /** For checks: the wood piece whose tip an ornament hangs from (−1 for bulbs). */
  host: Int32Array
}

export interface StarData {
  center: V3
  size: number
  birth: number
  duration: number
}

export interface TreeSummary {
  heightM: number
  whorls: number
  branches: number
  sideBranches: number
  crownWidth: number
  droopDeg: number
  palette: string
  garland: 'none' | 'warm' | 'multicolour'
  needleSpacing: number
}

export interface TreeData {
  seed: number
  heightM: number
  summary: TreeSummary
  wood: WoodData
  needles: NeedleData
  ornaments: BallData
  bulbs: BallData
  star: StarData
  instanceCount: number
}

interface Wood {
  base: V3
  dir: V3
  roll: number
  radius: number
  length: number
  tipRatio: number
  birth: number
  duration: number
  segFrom: number
  segTo: number
  depth: 0 | 1 | 2
  parent: number
  parentAt: number
  /** 0 at the bottom whorl … 1 at the tree top. */
  hn: number
}

interface Tip {
  pos: V3
  out: V3
  end: number
  hn: number
  wood: number
}

interface Ball {
  center: V3
  color: string
  radius: number
  phase: number
  birth: number
  duration: number
  host: number
}

interface Tuft {
  base: V3
  dir: V3
  roll: number
  needleLength: number
  shade: number
  birth: number
  host: number
  at: number
}

/** The seed for a card id: same id, same tree. */
export const treeSeed = (id: string): number => hashString(id)

export function generateTree(seed: string | number, style: TreeStyle = TREE_STYLE): TreeData {
  const seedNum = typeof seed === 'number' ? seed >>> 0 : treeSeed(seed)
  const stream = (name: string) => {
    const next = mulberry32((seedNum ^ hashString(name)) >>> 0)
    const rand = (a = 0, b = 1) => a + (b - a) * next()
    const pick = (r: Range) => rand(r[0], r[1])
    const pickInt = (r: Range) => {
      const lo = Math.round(r[0])
      const hi = Math.round(r[1])
      return Math.min(hi, lo + Math.floor(next() * (hi - lo + 1)))
    }
    return { rand, pick, pickInt }
  }

  // ---- overall shape ----------------------------------------------------------------------------
  const sh = stream('shape')
  const heightM = sh.pick(style.heightCm) / 100
  const whorls = sh.pickInt(style.whorls)
  const crownWidth = sh.pick(style.crownWidth)
  const crownBase = sh.pick(style.crownBase)
  const silhouette = sh.pick(style.silhouette)
  const droop = sh.pick(style.droopDeg) * DEG
  const branchesBase = sh.pickInt(style.branchesPerWhorl)
  const subPairsBase = sh.pickInt(style.subBranchPairs)
  const subLength = sh.pick(style.subBranchLength)
  const trunkRadius = sh.rand(0.012, 0.017)
  const yTop = sh.rand(0.84, 0.9)
  const azimuth0 = sh.rand(0, Math.PI * 2)
  const paletteNames = Object.keys(PALETTES)
  const seededPalette = paletteNames[Math.floor(sh.rand() * paletteNames.length)]
  const paletteName = style.palette in PALETTES ? style.palette : seededPalette
  const palette = PALETTES[paletteName]

  /** Normalised height inside the crown: 0 at the lowest whorl, 1 at the trunk tip. */
  const crownHeight = (y: number) => Math.min(1, Math.max(0, (y - crownBase) / (LEADER_TOP - crownBase)))
  /** Radius of the crown's outline at height y. */
  const envelope = (y: number) => crownWidth * (1 - crownHeight(y)) ** silhouette
  const trunkRadiusAt = (y: number) =>
    trunkRadius * (1 - (0.9 * (y + TRUNK_SINK)) / (LEADER_TOP + TRUNK_SINK))

  const wood: Wood[] = []
  const primaryTips: Tip[] = []
  const sideTips: Tip[] = []

  // ---- trunk ------------------------------------------------------------------------------------
  wood.push({
    base: [0, -TRUNK_SINK, 0],
    dir: [0, 1, 0],
    roll: 0,
    radius: trunkRadius,
    length: LEADER_TOP + TRUNK_SINK,
    tipRatio: 0.1,
    birth: PHASES.trunk[0],
    duration: PHASES.trunk[1] - PHASES.trunk[0],
    segFrom: 0,
    segTo: 1,
    depth: 0,
    parent: -1,
    parentAt: 0,
    hn: 0,
  })

  // ---- branches ---------------------------------------------------------------------------------
  const br = stream('branches')
  /** One bent branch from the trunk at height y, with its side branches. */
  const growBranch = (y: number, az: number, reachScale: number) => {
    const hn = crownHeight(y)
    const reach = envelope(y) * reachScale
    // Lower branches start level and sag; upper ones point up and stay straighter.
    let elev0 = -droop * 0.3 * (1 - hn) + 18 * DEG * hn + br.rand(-4, 4) * DEG
    let sag = droop * (1.4 - 0.9 * hn)
    const lengthJitter = br.rand(0.85, 1.08)
    let elevs: number[] = []
    let length = 0
    // Sagging tips must stay above the card: straighten the branch until they do.
    for (let attempt = 0; attempt < 12; attempt++) {
      elevs = Array.from(
        { length: BRANCH_SEGMENTS },
        (_, s) => elev0 - sag * ((s + 0.5) / BRANCH_SEGMENTS) ** 1.2,
      )
      const meanCos = elevs.reduce((a, e) => a + Math.cos(e), 0) / BRANCH_SEGMENTS
      length = (reach * lengthJitter) / meanCos
      const drop = elevs.reduce((a, e) => a + (Math.sin(e) * length) / BRANCH_SEGMENTS, 0)
      if (y + drop >= MIN_TIP_Y) break
      sag *= 0.8
      elev0 += 2 * DEG
    }
    const birth = PHASES.branches[0] + 0.27 * hn + br.rand(0, 0.02)
    const duration = 0.12 + 0.04 * (1 - hn)
    const rBase = Math.max(0.0035, trunkRadiusAt(y) * 0.55)
    const along: V3 = [Math.cos(az), 0, Math.sin(az)]
    let p: V3 = [along[0] * trunkRadiusAt(y) * 0.4, y, along[2] * trunkRadiusAt(y) * 0.4]
    const segIndex: number[] = []
    for (let s = 0; s < BRANCH_SEGMENTS; s++) {
      const e = elevs[s]
      const dir: V3 = [Math.cos(e) * along[0], Math.sin(e), Math.cos(e) * along[2]]
      const r0 = rBase * (1 - (0.7 * s) / BRANCH_SEGMENTS)
      const r1 = rBase * (1 - (0.7 * (s + 1)) / BRANCH_SEGMENTS)
      const segLength = length / BRANCH_SEGMENTS
      segIndex.push(wood.length)
      wood.push({
        base: p,
        dir,
        roll: br.rand(0, Math.PI * 2),
        radius: r0,
        length: segLength,
        tipRatio: r1 / r0,
        birth,
        duration,
        segFrom: s / BRANCH_SEGMENTS,
        segTo: (s + 1) / BRANCH_SEGMENTS,
        depth: 1,
        parent: s === 0 ? 0 : wood.length - 1,
        parentAt: s === 0 ? (y + TRUNK_SINK) / (LEADER_TOP + TRUNK_SINK) : 1,
        hn,
      })
      p = add(p, scale(dir, segLength))
    }
    primaryTips.push({ pos: p, out: along, end: birth + duration, hn, wood: segIndex[BRANCH_SEGMENTS - 1] })

    // Side branches: pairs along the branch, spread flat like a fir's spray.
    const pairs = length < 0.05 ? 0 : Math.max(1, Math.round(subPairsBase * Math.min(1, length / 0.14)))
    for (let k = 0; k < pairs; k++) {
      const f = Math.min(0.92, 0.22 + (0.62 * (k + 0.5)) / pairs + br.rand(-0.04, 0.04))
      const seg = Math.min(BRANCH_SEGMENTS - 1, Math.floor(f * BRANCH_SEGMENTS))
      const host = wood[segIndex[seg]]
      const local = f * BRANCH_SEGMENTS - seg
      const at = add(host.base, scale(host.dir, host.length * local))
      const sideways = normalize(cross(host.dir, [0, 1, 0]))
      for (const sideSign of [-1, 1]) {
        const a = br.rand(42, 62) * DEG
        const sdir = normalize(
          add(add(scale(host.dir, Math.cos(a)), scale(sideways, sideSign * Math.sin(a))), [
            0,
            br.rand(0, 0.15),
            0,
          ]),
        )
        const slen = Math.max(0.02, (1 - f) * length * subLength * br.rand(0.8, 1.15))
        const sBirth = reachTime(birth, duration, f) + 0.005 + br.rand(0, 0.01)
        const sDuration = br.rand(0.08, 0.1)
        wood.push({
          base: at,
          dir: sdir,
          roll: br.rand(0, Math.PI * 2),
          radius: host.radius * (1 - local * (1 - host.tipRatio)) * 0.55,
          length: slen,
          tipRatio: 0.3,
          birth: sBirth,
          duration: sDuration,
          segFrom: 0,
          segTo: 1,
          depth: 2,
          parent: segIndex[seg],
          parentAt: local,
          hn,
        })
        sideTips.push({
          pos: add(at, scale(sdir, slen)),
          out: normalize([sdir[0], 0, sdir[2]]),
          end: sBirth + sDuration,
          hn,
          wood: wood.length - 1,
        })
      }
    }
  }

  // Whorls: rings of branches, closer together towards the top.
  const spacing = (yTop - crownBase) / Math.max(1, whorls - 1)
  const whorlHeights: number[] = []
  for (let i = 0; i < whorls; i++) {
    const u = whorls === 1 ? 0 : i / (whorls - 1)
    const inner = i > 0 && i < whorls - 1
    const y = crownBase + (yTop - crownBase) * u ** 0.92 + (inner ? br.rand(-0.2, 0.2) * spacing : 0)
    whorlHeights.push(y)
    const count = Math.max(3, Math.round(branchesBase * (1 - 0.35 * crownHeight(y)) + br.rand(-0.5, 0.5)))
    const az0 = azimuth0 + i * GOLDEN_ANGLE
    for (let j = 0; j < count; j++) growBranch(y, az0 + ((j + br.rand(-0.3, 0.3)) * 2 * Math.PI) / count, 1)
  }
  // Shorter shoots between whorls fill the gaps, as on a real fir.
  for (let i = 0; i + 1 < whorls; i++) {
    const y = whorlHeights[i] + (whorlHeights[i + 1] - whorlHeights[i]) * br.rand(0.4, 0.6)
    const count = Math.max(2, Math.round(branchesBase * 0.5 * (1 - 0.35 * crownHeight(y))))
    const az0 = azimuth0 + (i + 0.5) * GOLDEN_ANGLE
    for (let j = 0; j < count; j++)
      growBranch(y, az0 + ((j + br.rand(-0.3, 0.3)) * 2 * Math.PI) / count, br.rand(0.6, 0.75))
  }

  // ---- ornaments at a share of the branch tips --------------------------------------------------
  const orn = stream('ornaments')
  const share = orn.pick(style.ornamentShare)
  const ornaments: Ball[] = []
  const tryOrnaments = (tips: Tip[], wanted: number) => {
    const order = shuffle(tips.slice(), orn.rand)
    let placed = 0
    for (const tip of order) {
      if (placed >= wanted) break
      const radius = style.ornamentSize * orn.rand(0.85, 1.15) * (1.15 - 0.35 * tip.hn)
      if (envelope(tip.pos[1]) < radius * 2.2) continue
      const center = add(add(tip.pos, [0, -(radius * 1.05 + 0.004), 0]), scale(tip.out, radius * 0.2))
      if (center[1] - radius < MIN_ORNAMENT_Y) continue
      const clash = ornaments.some((o) => dist(o.center, center) < (o.radius + radius) * 1.4)
      if (clash) continue
      const birth = Math.min(
        PHASES.ornaments[1] - 0.06,
        Math.max(PHASES.ornaments[0], tip.end + 0.08 + orn.rand(0, 0.06)),
      )
      ornaments.push({
        center,
        color: palette[Math.floor(orn.rand() * palette.length)],
        radius,
        phase: orn.rand(),
        birth,
        duration: 0.06,
        host: tip.wood,
      })
      placed++
    }
  }
  tryOrnaments(primaryTips, Math.round(share * primaryTips.length))
  tryOrnaments(sideTips, Math.round(share * 0.12 * sideTips.length))

  // ---- garland: a spiral of bulbs on the crown --------------------------------------------------
  const gar = stream('garland')
  const bulbs: Ball[] = []
  let garland: TreeSummary['garland'] = 'none'
  if (gar.rand() < style.garlandChance) {
    const multicolour = gar.rand() < 0.4
    garland = multicolour ? 'multicolour' : 'warm'
    const colors = multicolour ? ['#ff4d4d', '#ffd24d', '#4dc3ff', '#7dff6a'] : ['#ffd8a0']
    const turns = gar.pick(style.garlandTurns)
    const handed = gar.rand() < 0.5 ? -1 : 1
    const phase0 = gar.rand(0, Math.PI * 2)
    const y0 = crownBase + 0.03
    const y1 = yTop - 0.01
    const at = (t: number): V3 => {
      const y = y0 + (y1 - y0) * t
      const a = phase0 + handed * turns * 2 * Math.PI * t
      const r = envelope(y) * 0.85 + 0.012
      return [Math.cos(a) * r, y, Math.sin(a) * r]
    }
    const steps = 800
    let prev = at(0)
    let travelled = style.bulbSpacing / 2
    for (let s = 1; s <= steps; s++) {
      const t = s / steps
      const p = at(t)
      travelled += dist(prev, p)
      prev = p
      if (travelled < style.bulbSpacing) continue
      travelled -= style.bulbSpacing
      bulbs.push({
        center: p,
        color: colors[bulbs.length % colors.length],
        radius: 0.0085,
        phase: gar.rand(),
        birth: PHASES.bulbs[0] + 0.24 * t,
        duration: 0.05,
        host: -1,
      })
    }
  }

  // ---- needle tufts along every branch and the leader -------------------------------------------
  const nd = stream('needles')
  const leaderFrom = yTop - 0.02
  const leaderTo = LEADER_TOP - 0.01
  // No needles on the first stretch of a branch, where it leaves the trunk.
  const bearing = wood.map((w) => (w.depth === 0 ? 0 : w.depth === 1 && w.segFrom === 0 ? 0.12 : 0))
  const usable = wood.map((w, i) => (w.depth === 0 ? leaderTo - leaderFrom : w.length * (1 - bearing[i])))
  const fixed = wood.length + ornaments.length + bulbs.length + 1
  const budget = Math.max(1000, INSTANCE_TARGET - fixed)
  let needleSpacing = style.needleSpacing
  const countFor = (len: number, sp: number) => Math.max(1, Math.round(len / sp))
  while (usable.reduce((n, len) => n + countFor(len, needleSpacing), 0) > budget) needleSpacing *= 1.05
  const tufts: Tuft[] = []
  wood.forEach((w, i) => {
    const n = countFor(usable[i], needleSpacing)
    for (let m = 0; m < n; m++) {
      const jitter = nd.rand(-0.2, 0.2)
      if (w.depth === 0) {
        const lf = (m + 0.5 + jitter) / n
        const y = leaderFrom + (leaderTo - leaderFrom) * lf
        const at = (y + TRUNK_SINK) / (LEADER_TOP + TRUNK_SINK)
        tufts.push({
          base: [0, y, 0],
          dir: [0, 1, 0],
          roll: nd.rand(0, Math.PI * 2),
          needleLength: style.needleLength * nd.rand(0.88, 1.12) * (0.75 - 0.35 * lf),
          shade: 0.8,
          // The leader leafs out alongside the top whorls rather than as soon as the trunk passes.
          birth: Math.max(PHASES.needles[0], reachTime(w.birth, w.duration, at) + 0.01, 0.35 + 0.3 * lf),
          host: i,
          at,
        })
        continue
      }
      const s = bearing[i] + ((m + 0.5 + jitter) * (1 - bearing[i])) / n
      const pos = add(w.base, scale(w.dir, w.length * s))
      const f = w.segFrom + s * (w.segTo - w.segFrom)
      const radial = Math.hypot(pos[0], pos[2]) / Math.max(0.03, envelope(pos[1]))
      tufts.push({
        base: pos,
        dir: w.dir,
        roll: nd.rand(0, Math.PI * 2),
        needleLength:
          style.needleLength *
          nd.rand(0.88, 1.12) *
          (w.depth === 2 ? 0.85 : 1) *
          (1 - 0.35 * f * f) *
          (0.75 + 0.25 * (1 - w.hn)),
        shade: clamp01(0.15 + 0.7 * Math.min(1, radial) + 0.1 * w.hn + nd.rand(-0.12, 0.12)),
        birth: Math.max(PHASES.needles[0], reachTime(w.birth, w.duration, f) + 0.01 + nd.rand(0, 0.02)),
        host: i,
        at: s,
      })
    }
  })

  // ---- star -------------------------------------------------------------------------------------
  const st = stream('star')
  const starSize = st.rand(0.058, 0.07)
  const star: StarData = {
    center: [0, LEADER_TOP + starSize * 0.72, 0],
    size: starSize,
    birth: PHASES.star[0],
    duration: PHASES.star[1] - PHASES.star[0],
  }

  // ---- pack -------------------------------------------------------------------------------------
  const woodData: WoodData = {
    count: wood.length,
    base: new Float32Array(wood.length * 3),
    quat: new Float32Array(wood.length * 4),
    shape: new Float32Array(wood.length * 4),
    timing: new Float32Array(wood.length * 4),
    parent: new Int32Array(wood.length),
    parentAt: new Float32Array(wood.length),
  }
  wood.forEach((w, i) => {
    woodData.base.set(w.base, i * 3)
    woodData.quat.set(quatFromY(w.dir, w.roll), i * 4)
    woodData.shape.set([w.radius, w.length, w.tipRatio, 0], i * 4)
    woodData.timing.set([w.birth, w.duration, w.segFrom, w.segTo], i * 4)
    woodData.parent[i] = w.parent
    woodData.parentAt[i] = w.parentAt
  })

  const needles: NeedleData = {
    count: tufts.length,
    base: new Float32Array(tufts.length * 3),
    quat: new Float32Array(tufts.length * 4),
    shape: new Float32Array(tufts.length * 4),
    timing: new Float32Array(tufts.length * 2),
    host: new Int32Array(tufts.length),
    hostAt: new Float32Array(tufts.length),
  }
  const needleDuration = 0.09
  tufts.forEach((t, i) => {
    needles.base.set(t.base, i * 3)
    needles.quat.set(quatFromY(t.dir, t.roll), i * 4)
    needles.shape.set([t.needleLength, needleSpacing * 1.7, t.shade, 0], i * 4)
    needles.timing.set([t.birth, needleDuration], i * 2)
    needles.host[i] = t.host
    needles.hostAt[i] = t.at
  })

  const sideBranches = wood.filter((w) => w.depth === 2).length
  return {
    seed: seedNum,
    heightM,
    summary: {
      heightM,
      whorls,
      branches: primaryTips.length,
      sideBranches,
      crownWidth,
      droopDeg: droop / DEG,
      palette: paletteName,
      garland,
      needleSpacing,
    },
    wood: woodData,
    needles,
    ornaments: packBalls(ornaments),
    bulbs: packBalls(bulbs),
    star,
    instanceCount: wood.length + tufts.length + ornaments.length + bulbs.length + 1,
  }
}

function packBalls(balls: Ball[]): BallData {
  const out: BallData = {
    count: balls.length,
    center: new Float32Array(balls.length * 3),
    color: new Float32Array(balls.length * 3),
    params: new Float32Array(balls.length * 4),
    host: new Int32Array(balls.length),
  }
  balls.forEach((b, i) => {
    out.center.set(b.center, i * 3)
    out.color.set(hexToRgb(b.color), i * 3)
    out.params.set([b.radius, b.phase, b.birth, b.duration], i * 4)
    out.host[i] = b.host
  })
  return out
}

// ---- small vector helpers -----------------------------------------------------------------------
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
function normalize(a: V3): V3 {
  const n = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / n, a[1] / n, a[2] / n]
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

function hexToRgb(hex: string): V3 {
  const v = parseInt(hex.slice(1), 16)
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}

/** Rotation taking +Y to the unit vector `d`, after a `roll` about +Y. As [x, y, z, w]. */
export function quatFromY(d: V3, roll: number): [number, number, number, number] {
  let x = d[2]
  let y = 0
  let z = -d[0]
  let w = 1 + d[1]
  if (w < 1e-6) [x, y, z, w] = [1, 0, 0, 0]
  const n = Math.hypot(x, y, z, w)
  x /= n
  y /= n
  z /= n
  w /= n
  const s = Math.sin(roll / 2)
  const c = Math.cos(roll / 2)
  return [x * c - z * s, w * s + y * c, x * s + z * c, w * c - y * s]
}
