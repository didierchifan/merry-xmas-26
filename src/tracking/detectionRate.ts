/**
 * Keeps marker detection between 15 and 30 results a second.
 *
 * - At most 30 Hz: frames that come sooner than that after the last one sent are not detected
 *   (some phones deliver 60 fps video; detecting every frame would only heat the phone).
 * - At least 15 Hz: when detection itself is the bottleneck (results come in under 15 Hz while the
 *   camera offers frames the detector has to skip), detect on a smaller image: 720 → 600 → 480 px.
 *   A camera that is simply slow (dim light makes phones drop to ~15 fps) doesn't count, since
 *   a smaller image wouldn't help there and would shorten the detection range.
 *
 * Pure (times are passed in), so it can be tested without a camera or a worker.
 */
export const DETECTION_RATE = {
  minHz: 15,
  maxHz: 30,
  /** Detection sizes (long side, px), largest first. */
  sizes: [720, 600, 480],
  windowMs: 2000,
  /** Ignored after a start or a size change, while things settle. */
  settleMs: 1500,
  /** Detected / offered frames below this means the detector is what's slow. */
  busyRatio: 0.8,
}
export type DetectionRateRules = typeof DETECTION_RATE

export class DetectionRate {
  private readonly rules: DetectionRateRules
  private offers: number[] = []
  private results: number[] = []
  private countFrom: number | null = null
  private lastSent = -Infinity

  constructor(rules: DetectionRateRules = DETECTION_RATE) {
    this.rules = rules
  }

  /** Whether a frame arriving now should be detected (keeps under maxHz). */
  shouldOffer(now: number): boolean {
    // A little slack, so a 30 fps camera's timing jitter doesn't make it skip every other frame.
    return now - this.lastSent >= 1000 / this.rules.maxHz - 4
  }

  /** A frame was offered to the detector (whether or not it was free to take it). */
  offered(now: number): void {
    this.countFrom ??= now + this.rules.settleMs
    if (now >= this.countFrom) this.offers.push(now)
  }

  /** A frame went to the detector. */
  sent(now: number): void {
    this.lastSent = now
  }

  /**
   * A detection result arrived. Returns the smaller detection size to switch to, or null to keep
   * `currentLongSide`.
   */
  result(now: number, currentLongSide: number): number | null {
    const { rules } = this
    if (this.countFrom === null || now < this.countFrom) return null
    this.results.push(now)
    const since = now - rules.windowMs
    this.offers = this.offers.filter((t) => t > since)
    this.results = this.results.filter((t) => t > since)
    if (now - this.countFrom < rules.windowMs) return null
    const hz = (this.results.length * 1000) / rules.windowMs
    const detectorBound = this.results.length < this.offers.length * rules.busyRatio
    // With a 30 fps camera the rate moves in steps (30, 15, 10 Hz…): "every other frame" measures
    // 14.5–15 depending on where the window falls. Only a clear miss counts.
    if (hz >= rules.minHz * 0.9 || !detectorBound) return null
    const next = rules.sizes.find((s) => s < currentLongSide)
    if (next === undefined) return null
    // Measure the new size from scratch.
    this.countFrom = now + rules.settleMs
    this.offers = []
    this.results = []
    return next
  }
}
