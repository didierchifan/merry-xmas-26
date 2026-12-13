import { describe, expect, it } from 'vitest'
import { DETECTION_RATE, DetectionRate } from './detectionRate.ts'

/**
 * Simulates a camera at `cameraFps` and a detector that takes `detectMs` per frame (busy frames
 * are skipped, like Tracker). Returns detections per second and the detection size over time.
 */
function simulate(cameraFps: number, detectMs: (size: number) => number, seconds: number) {
  const rate = new DetectionRate()
  let size = DETECTION_RATE.sizes[0]
  let busyUntil = -Infinity
  let pendingResult: number | null = null
  let results = 0
  const sizes: number[] = []
  for (let t = 0; t < seconds * 1000; t += 1000 / cameraFps) {
    if (pendingResult !== null && t >= pendingResult) {
      results++
      size = rate.result(pendingResult, size) ?? size
      pendingResult = null
    }
    sizes.push(size)
    if (!rate.shouldOffer(t)) continue
    rate.offered(t)
    if (t < busyUntil) continue
    rate.sent(t)
    busyUntil = t + detectMs(size)
    pendingResult = busyUntil
  }
  return { hz: results / seconds, sizes, finalSize: size }
}

describe('detection rate', () => {
  it('detects at most 30 times a second, even from a 60 fps camera', () => {
    const { hz } = simulate(60, () => 5, 10)
    expect(hz).toBeGreaterThan(28)
    expect(hz).toBeLessThanOrEqual(30.5)
  })

  it('keeps every frame of a 30 fps camera when detection is fast', () => {
    const { hz, finalSize } = simulate(30, () => 12, 10)
    expect(hz).toBeGreaterThan(29)
    expect(finalSize).toBe(720)
  })

  // Detection time scales with pixel count.
  const scaled = (msAt720: number) => (size: number) => msAt720 * (size / 720) ** 2

  it('shrinks the detection image when detection is too slow for 15 Hz', () => {
    // 100 ms at 720 px (10 Hz) → 69 ms at 600 (still 10 Hz) → 44 ms at 480 (15 Hz).
    const { finalSize, sizes } = simulate(30, scaled(100), 20)
    expect(finalSize).toBe(480)
    expect(sizes.indexOf(600) / 30).toBeGreaterThan(DETECTION_RATE.settleMs / 1000)
    expect(simulate(30, () => scaled(100)(480), 10).hz).toBeGreaterThan(14.5)
  })

  it('keeps the size when detection manages every other frame (15 Hz)', () => {
    expect(simulate(30, scaled(50), 30).finalSize).toBe(720)
  })

  it('stops at the smallest size', () => {
    expect(simulate(30, () => 200, 30).finalSize).toBe(DETECTION_RATE.sizes.at(-1))
  })

  it('leaves the size alone when the camera itself is slow (dim light)', () => {
    // 12 fps camera, fast detector: results under 15 Hz, but every frame is detected.
    const { hz, finalSize } = simulate(12, () => 20, 20)
    expect(hz).toBeLessThan(15)
    expect(finalSize).toBe(720)
  })
})
