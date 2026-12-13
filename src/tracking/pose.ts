/**
 * Marker pose from its four image corners.
 *
 * Camera frame (OpenCV): x right, y down, z forward. Marker frame: origin at the marker centre,
 * x towards the printed right edge, y towards the printed top edge, z out of the card towards the
 * viewer. Units: metres. The pose maps marker coordinates to camera coordinates: X_cam = R·X + t.
 *
 * A square seen in perspective has two plausible poses (mirror images about the line of sight). IPPE
 * (Collins & Bartoli 2014) gives both in closed form; each is then refined by Gauss–Newton on the
 * reprojection error, and the caller can break near-ties with the previous frame's rotation.
 */
import { squareToQuad } from './homography.ts'
import { mat3Mul, mat3Vec, rodrigues, rotationAngle, solveLinear, type Mat3, type Vec3 } from './math.ts'

export interface Intrinsics {
  f: number
  cx: number
  cy: number
}

export interface Pose {
  R: Mat3
  t: Vec3
  /** RMS reprojection error, pixels. */
  error: number
}

/** Marker-frame corners TL, TR, BR, BL for a marker `size` metres across. */
export function markerModel(size: number): Vec3[] {
  const h = size / 2
  return [
    [-h, h, 0],
    [h, h, 0],
    [h, -h, 0],
    [-h, -h, 0],
  ]
}

export function projectPoint(R: Mat3, t: Vec3, X: Vec3, K: Intrinsics): [number, number] {
  const c = mat3Vec(R, X)
  const z = c[2] + t[2]
  return [K.cx + (K.f * (c[0] + t[0])) / z, K.cy + (K.f * (c[1] + t[1])) / z]
}

export function reprojectionError(R: Mat3, t: Vec3, model: Vec3[], img: number[], K: Intrinsics): number {
  let s = 0
  model.forEach((X, i) => {
    const [u, v] = projectPoint(R, t, X, K)
    s += (u - img[2 * i]) ** 2 + (v - img[2 * i + 1]) ** 2
  })
  return Math.sqrt(s / model.length)
}

/** Rotation taking the unit vector along a to the z axis (OpenCV IPPE's rotateVec2ZAxis), transposed. */
function rotationFromZ(a: Vec3): Mat3 {
  const n = Math.hypot(a[0], a[1], a[2])
  const ax = a[0] / n
  const ay = a[1] / n
  const c = a[2] / n
  if (Math.abs(1 + c) < 1e-9) return [1, 0, 0, 0, 1, 0, 0, 0, -1]
  const d = 1 / (1 + c)
  // rotateVec2ZAxis gives Ra (a → z); IPPE uses Rv = Raᵀ (z → a).
  const Ra: Mat3 = [
    1 - ax * ax * d,
    -ax * ay * d,
    -ax,
    -ax * ay * d,
    1 - ay * ay * d,
    -ay,
    ax,
    ay,
    1 - (ax * ax + ay * ay) * d,
  ]
  return [Ra[0], Ra[3], Ra[6], Ra[1], Ra[4], Ra[7], Ra[2], Ra[5], Ra[8]]
}

/** The two IPPE rotations from the homography's Jacobian (j) at the origin and the origin's image (p, q). */
function ippeRotations(
  j00: number,
  j01: number,
  j10: number,
  j11: number,
  p: number,
  q: number,
): [Mat3, Mat3] | null {
  const Rv = rotationFromZ([p, q, 1])
  const b00 = Rv[0] - p * Rv[6]
  const b01 = Rv[1] - p * Rv[7]
  const b10 = Rv[3] - q * Rv[6]
  const b11 = Rv[4] - q * Rv[7]
  const det = b00 * b11 - b01 * b10
  if (Math.abs(det) < 1e-12) return null
  const i00 = b11 / det
  const i01 = -b01 / det
  const i10 = -b10 / det
  const i11 = b00 / det
  const a00 = i00 * j00 + i01 * j10
  const a01 = i00 * j01 + i01 * j11
  const a10 = i10 * j00 + i11 * j10
  const a11 = i10 * j01 + i11 * j11
  const ata00 = a00 * a00 + a01 * a01
  const ata01 = a00 * a10 + a01 * a11
  const ata11 = a10 * a10 + a11 * a11
  const gamma2 = 0.5 * (ata00 + ata11 + Math.sqrt((ata00 - ata11) ** 2 + 4 * ata01 * ata01))
  if (!(gamma2 > 1e-18)) return null
  const gamma = Math.sqrt(gamma2)
  const r00 = a00 / gamma
  const r01 = a01 / gamma
  const r10 = a10 / gamma
  const r11 = a11 / gamma
  const b0 = Math.sqrt(Math.max(0, 1 - r00 * r00 - r10 * r10))
  let b1 = Math.sqrt(Math.max(0, 1 - r01 * r01 - r11 * r11))
  if (-r00 * r01 - r10 * r11 < 0) b1 = -b1
  const build = (s: number): Mat3 => {
    const c0: Vec3 = [r00, r10, s * b0]
    const c1: Vec3 = [r01, r11, s * b1]
    const c2: Vec3 = [
      c0[1] * c1[2] - c0[2] * c1[1],
      c0[2] * c1[0] - c0[0] * c1[2],
      c0[0] * c1[1] - c0[1] * c1[0],
    ]
    const M: Mat3 = [c0[0], c1[0], c2[0], c0[1], c1[1], c2[1], c0[2], c1[2], c2[2]]
    return mat3Mul(Rv, M)
  }
  return [build(1), build(-1)]
}

/** Least-squares translation for a known rotation (normalized image coordinates). */
function translationFor(R: Mat3, model: Vec3[], norm: number[]): Vec3 | null {
  const A = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  const b = [0, 0, 0]
  model.forEach((X, i) => {
    const [u, v] = [norm[2 * i], norm[2 * i + 1]]
    const rx = mat3Vec(R, X)
    // [1 0 -u]·t = u·rz - rx ;  [0 1 -v]·t = v·rz - ry
    const rows: [number[], number][] = [
      [[1, 0, -u], u * rx[2] - rx[0]],
      [[0, 1, -v], v * rx[2] - rx[1]],
    ]
    for (const [a, y] of rows) {
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) A[r * 3 + c] += a[r] * a[c]
        b[r] += a[r] * y
      }
    }
  })
  const t = solveLinear(A, b, 3)
  return t ? [t[0], t[1], t[2]] : null
}

/** Gauss–Newton (Levenberg–Marquardt damped) refinement of a pose on the reprojection error. */
export function refinePose(
  R0: Mat3,
  t0: Vec3,
  model: Vec3[],
  img: number[],
  K: Intrinsics,
  iterations = 10,
): Pose {
  let R = R0
  let t = t0
  let err = reprojectionError(R, t, model, img, K)
  let lambda = 1e-3
  const residuals = (Rr: Mat3, tt: Vec3): number[] => {
    const r: number[] = []
    model.forEach((X, i) => {
      const [u, v] = projectPoint(Rr, tt, X, K)
      r.push(u - img[2 * i], v - img[2 * i + 1])
    })
    return r
  }
  const apply = (Rr: Mat3, tt: Vec3, d: number[]): [Mat3, Vec3] => [
    mat3Mul(rodrigues([d[0], d[1], d[2]]), Rr),
    [tt[0] + d[3], tt[1] + d[4], tt[2] + d[5]],
  ]
  for (let it = 0; it < iterations; it++) {
    const r0 = residuals(R, t)
    const m = r0.length
    const J: number[][] = []
    for (let p = 0; p < 6; p++) {
      const h = p < 3 ? 1e-6 : 1e-6 * Math.max(1e-3, Math.abs(t[2]))
      const d = [0, 0, 0, 0, 0, 0]
      d[p] = h
      const [Rp, tp] = apply(R, t, d)
      const rp = residuals(Rp, tp)
      J.push(rp.map((v, k) => (v - r0[k]) / h))
    }
    const JtJ = new Array(36).fill(0)
    const Jtr = new Array(6).fill(0)
    for (let a = 0; a < 6; a++) {
      for (let k = 0; k < m; k++) Jtr[a] -= J[a][k] * r0[k]
      for (let c = 0; c < 6; c++) {
        let s = 0
        for (let k = 0; k < m; k++) s += J[a][k] * J[c][k]
        JtJ[a * 6 + c] = s
      }
    }
    const before = err
    let accepted = false
    for (let tries = 0; tries < 6; tries++) {
      const A = JtJ.slice()
      for (let a = 0; a < 6; a++) A[a * 7] *= 1 + lambda
      const d = solveLinear(A, Jtr, 6)
      if (!d) break
      const [Rn, tn] = apply(R, t, d)
      const en = reprojectionError(Rn, tn, model, img, K)
      if (en < err) {
        R = Rn
        t = tn
        err = en
        lambda = Math.max(1e-7, lambda / 10)
        accepted = true
        break
      }
      lambda *= 10
    }
    if (!accepted || before - err < 1e-9 * before) break
  }
  return { R, t, error: err }
}

/**
 * Both pose solutions for the marker, best (lowest reprojection error) first. Solutions that would
 * show the back of the card to the camera are dropped.
 */
export function solveMarkerPose(corners: number[], K: Intrinsics, size: number): Pose[] {
  const model = markerModel(size)
  const norm = corners.map((v, i) => (i % 2 === 0 ? (v - K.cx) / K.f : (v - K.cy) / K.f))
  // Homography from the model plane (X, Y) to normalized image points: unit square map ∘ affine.
  const S = squareToQuad(norm)
  // (X, Y) → (u, v) = (X/size + 1/2, 1/2 - Y/size)
  const A: Mat3 = [1 / size, 0, 0.5, 0, -1 / size, 0.5, 0, 0, 1]
  const Hs: Mat3 = [S[0], S[1], S[2], S[3], S[4], S[5], S[6], S[7], S[8]]
  const H = mat3Mul(Hs, A)
  const k = 1 / H[8]
  const h = H.map((v) => v * k)
  const j00 = h[0] - h[6] * h[2]
  const j01 = h[1] - h[7] * h[2]
  const j10 = h[3] - h[6] * h[5]
  const j11 = h[4] - h[7] * h[5]
  const rotations = ippeRotations(j00, j01, j10, j11, h[2], h[5])
  if (!rotations) return []
  const poses: Pose[] = []
  for (const R of rotations) {
    const t = translationFor(R, model, norm)
    if (!t || t[2] <= 0) continue
    const pose = refinePose(R, t, model, corners, K)
    const normal: Vec3 = [pose.R[2], pose.R[5], pose.R[8]]
    if (normal[0] * pose.t[0] + normal[1] * pose.t[1] + normal[2] * pose.t[2] >= 0) continue
    poses.push(pose)
  }
  return poses.sort((a, b) => a.error - b.error)
}

/**
 * Pick between the two solutions. When the second is nearly as good as the first, prefer the one
 * closer to the previous rotation; this stops the flip between mirror poses at near-frontal views.
 */
export function choosePose(poses: Pose[], previous: Mat3 | null, ambiguityRatio = 1.5): Pose | null {
  if (!poses.length) return null
  if (poses.length === 1 || !previous) return poses[0]
  const [a, b] = poses
  if (b.error > a.error * ambiguityRatio + 0.05) return a
  return rotationAngle(previous, a.R) <= rotationAngle(previous, b.R) ? a : b
}

/** Column-major 4×4 for three.js (Matrix4.fromArray): OpenCV camera → three.js camera (flip y and z). */
export function poseToThreeMatrix(
  R: Mat3,
  t: Vec3,
  out: number[] | Float32Array = new Array(16),
): typeof out {
  // rows: [R0 t0], [-R1 -t1], [-R2 -t2], [0 0 0 1]  → written column by column
  out[0] = R[0]
  out[1] = -R[3]
  out[2] = -R[6]
  out[3] = 0
  out[4] = R[1]
  out[5] = -R[4]
  out[6] = -R[7]
  out[7] = 0
  out[8] = R[2]
  out[9] = -R[5]
  out[10] = -R[8]
  out[11] = 0
  out[12] = t[0]
  out[13] = -t[1]
  out[14] = -t[2]
  out[15] = 1
  return out
}
