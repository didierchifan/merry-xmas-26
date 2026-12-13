/**
 * Projective maps from the unit square to a quadrilateral (Heckbert's closed form).
 * Corners are (0,0) → p0, (1,0) → p1, (1,1) → p2, (0,1) → p3.
 */

/** Row-major 3×3 with h[8] = 1. */
export type Homography = Float64Array

export function squareToQuad(q: ArrayLike<number>): Homography {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = [q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7]]
  const sx = x0 - x1 + x2 - x3
  const sy = y0 - y1 + y2 - y3
  const H = new Float64Array(9)
  if (Math.abs(sx) < 1e-12 && Math.abs(sy) < 1e-12) {
    H.set([x1 - x0, x3 - x0, x0, y1 - y0, y3 - y0, y0, 0, 0, 1])
    return H
  }
  const dx1 = x1 - x2
  const dx2 = x3 - x2
  const dy1 = y1 - y2
  const dy2 = y3 - y2
  const den = dx1 * dy2 - dx2 * dy1
  const g = (sx * dy2 - dx2 * sy) / den
  const h = (dx1 * sy - sx * dy1) / den
  H.set([x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1])
  return H
}

/** Apply H to (u, v); writes the result into out[0], out[1]. */
export function project(H: Homography, u: number, v: number, out: Float64Array | number[]): void {
  const w = H[6] * u + H[7] * v + H[8]
  out[0] = (H[0] * u + H[1] * v + H[2]) / w
  out[1] = (H[3] * u + H[4] * v + H[5]) / w
}
