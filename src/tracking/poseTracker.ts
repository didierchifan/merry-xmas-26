/**
 * Turns per-frame marker corners into a steady pose: solve both IPPE poses, keep the one consistent
 * with the previous frame, then smooth rotation and translation with One Euro filters.
 */
import { mat3FromQuat, quatFromMat3, type Mat3, type Vec3 } from './math.ts'
import { OneEuroRotation, OneEuroVector, type OneEuroParams } from './oneEuro.ts'
import { choosePose, solveMarkerPose, type Intrinsics, type Pose } from './pose.ts'

export interface FilterSettings {
  rotation: OneEuroParams
  translation: OneEuroParams
}

/** Rotation speeds in rad/s, translation speeds in m/s. Tuned on the synthetic camera; adjust on a phone. */
export const DEFAULT_FILTERS: FilterSettings = {
  rotation: { minCutoff: 1, beta: 4, dCutoff: 1 },
  translation: { minCutoff: 1, beta: 25, dCutoff: 1 },
}

export interface TrackedPose {
  R: Mat3
  t: Vec3
  /** The unfiltered solution for this frame. */
  raw: Pose
}

export class PoseTracker {
  readonly markerSize: number
  /** Forget the previous pose (and the filters' state) after this long without a detection. */
  resetAfterMs = 500
  private readonly rotation: OneEuroRotation
  private readonly translation: OneEuroVector
  private previous: Mat3 | null = null
  private lastSeen = -Infinity

  constructor(markerSizeM: number, filters: FilterSettings = DEFAULT_FILTERS) {
    this.markerSize = markerSizeM
    this.rotation = new OneEuroRotation({ ...filters.rotation })
    this.translation = new OneEuroVector({ ...filters.translation })
  }

  setFilters(filters: FilterSettings): void {
    this.rotation.params = { ...filters.rotation }
    this.translation.params = { ...filters.translation }
  }

  /** `corners`: TL, TR, BR, BL in the pixels of an image with intrinsics K. Returns null when lost. */
  update(corners: number[] | null, K: Intrinsics, timeMs: number): TrackedPose | null {
    if (timeMs - this.lastSeen > this.resetAfterMs) {
      this.previous = null
      this.rotation.reset()
      this.translation.reset()
    }
    if (!corners) return null
    const raw = choosePose(solveMarkerPose(corners, K, this.markerSize), this.previous)
    if (!raw) return null
    this.previous = raw.R
    this.lastSeen = timeMs
    const q = this.rotation.filter(quatFromMat3(raw.R), timeMs / 1000)
    const t = this.translation.filter(raw.t, timeMs / 1000)
    return { R: mat3FromQuat(q), t: [t[0], t[1], t[2]], raw }
  }
}
