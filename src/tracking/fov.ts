/**
 * The camera's field of view: the one source for the pose solver's focal length,
 * the visible video crop and the three.js camera FOV (all wired up in Phase 2).
 */

/** Vertical FOV of a phone's main camera held in portrait, before calibration. */
export const DEFAULT_VERTICAL_FOV_DEG = 63

/** Pinhole focal length in pixels for a frame `frameHeightPx` tall. */
export function focalLengthPx(
  frameHeightPx: number,
  verticalFovDeg: number = DEFAULT_VERTICAL_FOV_DEG,
): number {
  return frameHeightPx / 2 / Math.tan((verticalFovDeg * Math.PI) / 360)
}
