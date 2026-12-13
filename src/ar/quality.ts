/**
 * Adaptive quality: watches how long display frames take and says when to drop to the cheaper
 * settings (pixel ratio 1, half the snow, no bloom). Pure, so the rule can be tested with numbers.
 *
 * The rule: the average frame time over the last 2 s is above 22 ms (under ~45 fps). The first
 * second after starting is ignored (start-up spikes), and a gap of more than 250 ms between frames
 * (page hidden, a one-off stall) starts the measurement again rather than counting as slowness.
 * Once dropped, quality stays low: switching back and forth would be worse than either.
 */
export const QUALITY_RULES = {
  slowFrameMs: 22,
  windowMs: 2000,
  settleMs: 1000,
  maxGapMs: 250,
}
export type QualityRules = typeof QUALITY_RULES

export type Quality = 'high' | 'low'

export class FrameTimeWatch {
  private readonly rules: QualityRules
  private readonly frames: { time: number; dt: number }[] = []
  private sum = 0
  private last: number | null = null
  /** Frames before this time don't count (settling after a start or a gap). */
  private countFrom = Infinity

  constructor(rules: QualityRules = QUALITY_RULES) {
    this.rules = rules
  }

  /** Average frame time over the window, ms (0 until there are frames). */
  get averageMs(): number {
    return this.frames.length ? this.sum / this.frames.length : 0
  }

  /** Call once per display frame. Returns true when quality should drop. */
  tick(now: number): boolean {
    const { rules } = this
    if (this.last === null || now - this.last > rules.maxGapMs) {
      this.restart(now)
      return false
    }
    const dt = now - this.last
    this.last = now
    if (now < this.countFrom) return false
    this.frames.push({ time: now, dt })
    this.sum += dt
    while (this.frames.length && this.frames[0].time <= now - rules.windowMs)
      this.sum -= this.frames.shift()!.dt
    const covered = now - this.countFrom >= rules.windowMs
    return covered && this.averageMs > rules.slowFrameMs
  }

  private restart(now: number) {
    this.last = now
    this.countFrom = now + this.rules.settleMs
    this.frames.length = 0
    this.sum = 0
  }
}
