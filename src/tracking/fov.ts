/**
 * The camera's field of view: the one source for the pose solver's focal length, the visible video
 * crop and the three.js camera FOV. Nothing else may compute any of the three.
 *
 * The FOV is measured across the frame's long side, which is the vertical FOV when the phone is
 * held upright, and stays correct if the phone is turned to landscape.
 */

/** Long-side FOV of a phone's main camera, before calibration. */
export const DEFAULT_FOV_DEG = 63
export const FOV_RANGE_DEG = { min: 40, max: 90 } as const

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Pinhole focal length in pixels for a frame whose long side is `longSidePx`. */
export function focalLengthPx(longSidePx: number, fovDeg: number = DEFAULT_FOV_DEG): number {
  return longSidePx / 2 / Math.tan((fovDeg * Math.PI) / 360)
}

/** The centred part of a srcW × srcH frame that fills a viewW × viewH view (like object-fit: cover). */
export function coverCrop(srcW: number, srcH: number, viewW: number, viewH: number): Rect {
  const scale = Math.max(viewW / srcW, viewH / srcH)
  const w = viewW / scale
  const h = viewH / scale
  return { x: (srcW - w) / 2, y: (srcH - h) / 2, w, h }
}

/** Size of the frame the detector works on: the source scaled so its long side is at most `longSide`. */
export function detectionSize(srcW: number, srcH: number, longSide: number): { w: number; h: number } {
  const scale = Math.min(1, longSide / Math.max(srcW, srcH))
  return { w: Math.round(srcW * scale), h: Math.round(srcH * scale) }
}

export interface CameraModel {
  fovDeg: number
  /** Camera frame size, in pixels. */
  srcW: number
  srcH: number
  /** Focal length in camera-frame pixels; the principal point is the frame centre. */
  focalPx: number
  /** The part of the camera frame shown on screen. */
  crop: Rect
  /** Vertical FOV of the visible crop: the three.js PerspectiveCamera.fov. */
  viewFovDeg: number
  /** View aspect (width / height): the three.js PerspectiveCamera.aspect. */
  aspect: number
}

export function cameraModel(
  srcW: number,
  srcH: number,
  viewW: number,
  viewH: number,
  fovDeg: number = DEFAULT_FOV_DEG,
): CameraModel {
  const focalPx = focalLengthPx(Math.max(srcW, srcH), fovDeg)
  const crop = coverCrop(srcW, srcH, viewW, viewH)
  const viewFovDeg = (2 * Math.atan(crop.h / 2 / focalPx) * 180) / Math.PI
  return { fovDeg, srcW, srcH, focalPx, crop, viewFovDeg, aspect: viewW / viewH }
}

/** Intrinsics for an image of w × h pixels taken by the same camera (e.g. the downscaled detection frame). */
export function intrinsicsFor(w: number, h: number, fovDeg: number): { f: number; cx: number; cy: number } {
  return { f: focalLengthPx(Math.max(w, h), fovDeg), cx: w / 2, cy: h / 2 }
}

const STORAGE_KEY = 'mcar.fovDeg'

/** The calibrated FOV saved on this device, or the default. */
export function loadFov(): number {
  try {
    const v = Number(globalThis.localStorage?.getItem(STORAGE_KEY))
    if (v >= FOV_RANGE_DEG.min && v <= FOV_RANGE_DEG.max) return v
  } catch {
    // storage unavailable (private mode): use the default
  }
  return DEFAULT_FOV_DEG
}

export function saveFov(deg: number): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, String(deg))
  } catch {
    // ignore
  }
}
