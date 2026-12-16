import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CARD_HEIGHT_MM, CARD_WIDTH_MM } from '../card/geometry.ts'
import { markerNumber, parseMarkerSet, type MarkerDesign } from '../marker/design.ts'
import { mulberry32 } from '../random.ts'
import { createDetector } from './detector.ts'
import { cameraModel, coverCrop, intrinsicsFor } from './fov.ts'
import { project, squareToQuad } from './homography.ts'
import { mat3Mul, rodrigues, rotationAngle, type Mat3, type Vec3 } from './math.ts'
import { OneEuroVector } from './oneEuro.ts'
import { choosePose, markerModel, projectPoint, solveMarkerPose, type Intrinsics, type Pose } from './pose.ts'
import { markerCardTexture, orbitPose, renderSynthetic } from './synth.ts'

const { markers } = parseMarkerSet(
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../../marker/marker.json'), 'utf8')),
)
/** Card 01's marker; the scenes show it unless they say otherwise. */
const design = markers[0]
const SIZE = design.sizeMm / 1000
const W = 405
const H = 720
const K: Intrinsics = intrinsicsFor(W, H, 63)
const model = markerModel(SIZE)
const truthCorners = (R: Mat3, t: Vec3, k: Intrinsics = K) => model.flatMap((X) => projectPoint(R, t, X, k))
const rmsCorner = (a: number[], b: number[]) =>
  Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / (a.length / 2))

describe('homography', () => {
  it('maps the unit square onto the quad', () => {
    const q = [10, 20, 110, 30, 100, 140, 5, 120]
    const H = squareToQuad(q)
    const p = [0, 0]
    ;[
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ].forEach(([u, v], i) => {
      project(H, u, v, p)
      expect(p[0]).toBeCloseTo(q[2 * i], 9)
      expect(p[1]).toBeCloseTo(q[2 * i + 1], 9)
    })
  })
})

describe('fov', () => {
  it('gives three.js the FOV of exactly the visible crop', () => {
    // 720 × 1280 camera frame shown on a 390 × 844 phone screen.
    const m = cameraModel(720, 1280, 390, 844, 63)
    expect(m.crop.w / m.crop.h).toBeCloseTo(390 / 844, 9)
    // A point at the top edge of the crop, projected with the camera focal length, lands at the
    // top of the three.js view (tan(viewFov/2) = crop.h/2 / f).
    expect(Math.tan((m.viewFovDeg * Math.PI) / 360)).toBeCloseTo(m.crop.h / 2 / m.focalPx, 12)
    const c = coverCrop(1280, 720, 390, 844)
    expect(c.h).toBeCloseTo(720, 9)
  })
})

describe('pose', () => {
  it('recovers random poses from exact corners', () => {
    const rand = mulberry32(7)
    for (let i = 0; i < 200; i++) {
      const { R, t } = orbitPose(0.15 + rand() * 0.45, rand() * 70, rand() * 360, [
        rand() - 0.5,
        rand() - 0.5,
        1,
      ])
      const tt: Vec3 = [t[0] + (rand() - 0.5) * 0.08, t[1] + (rand() - 0.5) * 0.08, t[2]]
      const poses = solveMarkerPose(truthCorners(R, tt), K, SIZE)
      expect(poses.length).toBeGreaterThan(0)
      expect(poses[0].error).toBeLessThan(1e-6)
      expect(rotationAngle(poses[0].R, R)).toBeLessThan(1e-6)
      expect(Math.hypot(poses[0].t[0] - tt[0], poses[0].t[1] - tt[1], poses[0].t[2] - tt[2])).toBeLessThan(
        1e-8,
      )
    }
  })

  it('prefers the solution closest to the previous frame when both fit', () => {
    const { R, t } = orbitPose(0.6, 4, 30)
    const poses = solveMarkerPose(truthCorners(R, t), K, SIZE)
    expect(poses.length).toBe(2)
    const flipped = poses[1].R
    expect(choosePose(poses, R)?.R).toBe(poses[0].R)
    // Fed a previous rotation near the mirror solution, the ambiguous case keeps it.
    const nearFlip = mat3Mul(rodrigues([0.001, 0, 0]), flipped)
    expect(rotationAngle(choosePose(poses, nearFlip)!.R, flipped)).toBeLessThan(1e-9)
  })
})

interface Case {
  distance: number
  tilt: number
  azimuth: number
}

function scene(
  c: Case,
  opts: {
    blur?: number
    noise?: number
    seed?: number
    shift?: [number, number]
    marker?: MarkerDesign
    supersample?: number
  } = {},
) {
  const pose = orbitPose(c.distance, c.tilt, c.azimuth)
  // Move the marker off-centre in the image.
  const t: Vec3 = [pose.t[0] + (opts.shift?.[0] ?? 0), pose.t[1] + (opts.shift?.[1] ?? 0), pose.t[2]]
  const gray = renderSynthetic({
    width: W,
    height: H,
    K,
    R: pose.R,
    t,
    texture: markerCardTexture(opts.marker ?? design),
    supersample: opts.supersample ?? 3,
    blur: opts.blur ?? 0.8,
    noise: opts.noise ?? 3,
    seed: opts.seed ?? 1,
  })
  return { gray, R: pose.R, t }
}

describe('detector + pose on rendered frames', () => {
  /** Knows every card's marker, like the app's. */
  const detector = createDetector(markers)
  const cases: Case[] = []
  for (const distance of [0.2, 0.35, 0.5])
    for (const tilt of [0, 35, 55])
      for (const azimuth of [0, 140, 260]) cases.push({ distance, tilt, azimuth })

  it.each(cases)('finds the marker at $distance m, tilt $tilt°, azimuth $azimuth°', (c) => {
    const { gray, R, t } = scene(c, { shift: [0.01, -0.015] })
    const out = detector.detect({ width: W, height: H, data: gray })
    expect(out.marker, 'marker detected').not.toBeNull()
    const m = out.marker!
    expect(m.markerIndex, 'card 01').toBe(0)
    expect(m.bitErrors).toBe(0)
    expect(m.refined).toBe(true)
    const cornerErr = rmsCorner(m.corners, truthCorners(R, t))
    // Sub-pixel: 0.05–0.16 px in most views, 0.25 px at worst with the 36 mm marker.
    expect(cornerErr).toBeLessThan(0.3)
    const pose = choosePose(solveMarkerPose(m.corners, K, SIZE), R)!
    const dist = Math.hypot(t[0], t[1], t[2])
    const posErr = Math.hypot(pose.t[0] - t[0], pose.t[1] - t[1], pose.t[2] - t[2])
    expect(posErr / dist).toBeLessThan(0.01)
    expect((rotationAngle(pose.R, R) * 180) / Math.PI).toBeLessThan(c.tilt < 10 ? 3 : 1)
  })

  it('is steady on a still card: pose jitter from sensor noise alone', () => {
    // 20 frames of the same view, differing only in noise: the raw (unfiltered) spread.
    const c = { distance: 0.35, tilt: 40, azimuth: 20 }
    const normals: Vec3[] = []
    const positions: Vec3[] = []
    let prev: Mat3 | null = null
    for (let seed = 1; seed <= 20; seed++) {
      const { gray } = scene(c, { noise: 4, seed })
      const m = detector.detect({ width: W, height: H, data: gray }).marker!
      const pose: Pose = choosePose(solveMarkerPose(m.corners, K, SIZE), prev)!
      prev = pose.R
      normals.push([pose.R[2], pose.R[5], pose.R[8]])
      positions.push(pose.t)
    }
    const mean = (vs: Vec3[]): Vec3 =>
      [0, 1, 2].map((k) => vs.reduce((s, v) => s + v[k], 0) / vs.length) as Vec3
    const mn = mean(normals)
    const angleStd = Math.sqrt(
      normals.reduce((s, n) => {
        const d = Math.min(1, (n[0] * mn[0] + n[1] * mn[1] + n[2] * mn[2]) / Math.hypot(...mn))
        return s + Math.acos(d) ** 2
      }, 0) / normals.length,
    )
    const mp = mean(positions)
    const posStd = Math.sqrt(
      positions.reduce((s, p) => s + (p[0] - mp[0]) ** 2 + (p[1] - mp[1]) ** 2 + (p[2] - mp[2]) ** 2, 0) /
        positions.length,
    )
    console.log(
      `raw jitter at 35 cm: normal ${((angleStd * 180) / Math.PI).toFixed(3)}°, position ${(posStd * 1000).toFixed(3)} mm`,
    )
    expect((angleStd * 180) / Math.PI).toBeLessThan(0.5)
    expect(posStd * 1000).toBeLessThan(0.5)
  })

  it('ignores a scene without the marker', () => {
    const blank = renderSynthetic({
      width: W,
      height: H,
      K,
      ...orbitPose(0.3, 30, 0),
      texture: (x, y) =>
        x < 0 || y < 0 || x > CARD_WIDTH_MM || y > CARD_HEIGHT_MM
          ? null
          : (Math.floor(x / 6) + Math.floor(y / 6)) % 2
            ? 30
            : 220,
      noise: 3,
    })
    expect(createDetector(design).detect({ width: W, height: H, data: blank }).marker).toBeNull()
  })

  it('tells every card apart, whichever way round it lies', () => {
    const seen = markers.map((marker, i) => {
      const { gray } = scene(
        { distance: 0.3, tilt: 30, azimuth: (i * 97) % 360 },
        { marker, supersample: 2, seed: i + 1 },
      )
      const m = detector.detect({ width: W, height: H, data: gray }).marker
      return m ? `${markerNumber(m.markerIndex)} (${m.bitErrors} bit errors)` : 'not found'
    })
    expect(seen).toEqual(markers.map((_, i) => `${markerNumber(i)} (0 bit errors)`))
  }, 20_000) // one rendered frame per card

  it('looks for one card only once told which', () => {
    const { gray } = scene({ distance: 0.3, tilt: 20, azimuth: 40 }, { marker: markers[6] })
    const image = { width: W, height: H, data: gray }
    expect(detector.detect(image, { onlyMarker: 6 }).marker?.markerIndex).toBe(6)
    expect(detector.detect(image, { onlyMarker: 0 }).marker).toBeNull()
  })

  it('reports the printed corner order whatever the in-plane rotation', () => {
    for (const az of [0, 90, 180, 270]) {
      const { gray, R, t } = scene({ distance: 0.3, tilt: 25, azimuth: az })
      const m = detector.detect({ width: W, height: H, data: gray }).marker!
      expect(rmsCorner(m.corners, truthCorners(R, t))).toBeLessThan(0.3)
    }
  })
})

describe('One Euro filter', () => {
  it('smooths noise at rest and follows motion', () => {
    const f = new OneEuroVector({ minCutoff: 1, beta: 0.05, dCutoff: 1 })
    const rand = mulberry32(3)
    let sq = 0
    for (let i = 0; i < 300; i++) {
      const out = f.filter([10 + (rand() - 0.5)], i / 30)
      if (i > 30) sq += (out[0] - 10) ** 2
    }
    expect(Math.sqrt(sq / 269)).toBeLessThan(0.29 * 0.5) // raw std is 0.29
    let last = 0
    for (let i = 0; i < 30; i++) last = f.filter([10 + i * 5], 10 + i / 30)[0]
    expect(10 + 29 * 5 - last).toBeLessThan(15)
  })
})
