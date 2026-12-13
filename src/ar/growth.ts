/**
 * When the tree appears, grows, holds, fades and comes back, from the tracker's detections.
 *
 * - The tree starts growing after START_FRAMES detections in a row.
 * - When the marker is lost, the tree stays put (at the last pose) for HOLD_MS, then fades out.
 *   Growth pauses while the tree isn't shown.
 * - If the marker comes back within FORGET_MS of being lost, the tree fades back in and carries on
 *   from where it was. After that, it is forgotten and grows again from the start.
 *
 * Pure logic with explicit times, so it can be tested without a camera.
 */
export const GROWTH_TIMING = {
  startFrames: 5,
  /** Detections in a row needed to bring back a tree that was lost (guards against one-off blips). */
  resumeFrames: 2,
  holdMs: 500,
  fadeOutMs: 350,
  fadeInMs: 250,
  forgetMs: 10_000,
}
export type GrowthTiming = typeof GROWTH_TIMING

export type GrowthPhase = 'searching' | 'growing' | 'grown' | 'lost'

export interface GrowthState {
  phase: GrowthPhase
  /** 0 → 1 over the growth sequence. */
  grow: number
  /** 0 (hidden) → 1 (fully shown). */
  visibility: number
  /** Detections in a row so far, towards startFrames (for "looking for the marker" hints). */
  streak: number
}

export class GrowthController {
  growSeconds: number
  private readonly timing: GrowthTiming
  private streak = 0
  private lastSeen = -Infinity
  private started = false
  /** Lost long enough to have faded: needs resumeFrames detections before showing again. */
  private needResume = false
  private growMs = 0
  private visibility = 0
  private lastUpdate: number | null = null

  constructor(growSeconds = 5, timing: GrowthTiming = GROWTH_TIMING) {
    this.growSeconds = growSeconds
    this.timing = timing
  }

  /** Call for every tracker result. */
  onDetection(detected: boolean, now: number) {
    if (!detected) {
      this.streak = 0
      return
    }
    this.streak++
    this.lastSeen = now
    if (!this.started && this.streak >= this.timing.startFrames) {
      this.started = true
      this.needResume = false
      this.growMs = 0
    }
    if (this.needResume && this.streak >= this.timing.resumeFrames) this.needResume = false
  }

  /** Start the growth sequence again from the beginning (if a tree is showing). */
  regrow() {
    if (this.started) this.growMs = 0
  }

  /** Advance to `now` and return what to draw. */
  update(now: number): GrowthState {
    const t = this.timing
    const dt = this.lastUpdate === null ? 0 : Math.min(100, Math.max(0, now - this.lastUpdate))
    this.lastUpdate = now
    const sinceSeen = now - this.lastSeen
    if (this.started && sinceSeen > t.forgetMs) {
      this.started = false
      this.growMs = 0
    }
    if (this.started && sinceSeen > t.holdMs) this.needResume = true
    const present = this.started && !this.needResume && sinceSeen <= t.holdMs
    if (present) this.growMs += dt
    this.visibility = present
      ? Math.min(1, this.visibility + dt / t.fadeInMs)
      : Math.max(0, this.visibility - dt / t.fadeOutMs)
    if (!this.started) this.visibility = 0
    const grow = Math.min(1, this.growMs / (this.growSeconds * 1000))
    const phase: GrowthPhase = !this.started
      ? 'searching'
      : !present
        ? 'lost'
        : grow < 1
          ? 'growing'
          : 'grown'
    return { phase, grow, visibility: this.visibility, streak: this.streak }
  }
}
