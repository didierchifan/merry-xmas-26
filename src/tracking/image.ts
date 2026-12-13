/**
 * Grayscale images for the tracker. Coordinates are continuous: pixel (i, j) covers [i, i+1) × [j, j+1)
 * and its centre is at (i + 0.5, j + 0.5). Corners, poses and the synthetic renderer all use this.
 */

export interface GrayImage {
  width: number
  height: number
  data: Uint8Array
}

/** RGBA (e.g. from getImageData) to 8-bit luma (BT.601 weights). Reuses `out` when it is big enough. */
export function rgbaToGray(rgba: ArrayLike<number>, w: number, h: number, out?: Uint8Array): Uint8Array {
  const n = w * h
  const gray = out && out.length >= n ? out : new Uint8Array(n)
  for (let i = 0, j = 0; i < n; i++, j += 4)
    gray[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8
  return gray
}

/** Bilinear sample at continuous coordinates (u, v), clamped to the image. */
export function sampleBilinear(img: GrayImage, u: number, v: number): number {
  const { width: w, height: h, data } = img
  let x = u - 0.5
  let y = v - 0.5
  if (x < 0) x = 0
  else if (x > w - 1) x = w - 1
  if (y < 0) y = 0
  else if (y > h - 1) y = h - 1
  const x0 = x | 0
  const y0 = y | 0
  const x1 = x0 + 1 < w ? x0 + 1 : x0
  const y1 = y0 + 1 < h ? y0 + 1 : y0
  const fx = x - x0
  const fy = y - y0
  const a = data[y0 * w + x0]
  const b = data[y0 * w + x1]
  const c = data[y1 * w + x0]
  const d = data[y1 * w + x1]
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy
}

export const inImage = (img: GrayImage, u: number, v: number): boolean =>
  u >= 0 && v >= 0 && u <= img.width && v <= img.height
