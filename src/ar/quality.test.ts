import { describe, expect, it } from 'vitest'
import { FrameTimeWatch, QUALITY_RULES } from './quality.ts'

/** Feeds frames `dt` ms apart for `ms`; returns the time (since the first frame) it first said "drop", or null. */
function run(watch: FrameTimeWatch, dts: (i: number) => number, ms: number, start = 0): number | null {
  let t = start
  for (let i = 0; t - start < ms; i++) {
    if (watch.tick(t)) return t - start
    t += dts(i)
  }
  return null
}

describe('adaptive quality', () => {
  it('keeps high quality at 60 fps and at a steady 45 fps', () => {
    expect(run(new FrameTimeWatch(), () => 16.7, 20_000)).toBeNull()
    expect(run(new FrameTimeWatch(), () => 21.5, 20_000)).toBeNull()
  })

  it('drops when the average frame time stays above 22 ms for 2 s (after the first second)', () => {
    const at = run(new FrameTimeWatch(), () => 33.3, 20_000)
    const { settleMs, windowMs } = QUALITY_RULES
    expect(at).not.toBeNull()
    expect(at!).toBeGreaterThanOrEqual(settleMs + windowMs)
    expect(at!).toBeLessThan(settleMs + windowMs + 100)
  })

  it('judges the average, not single slow frames', () => {
    // 60 fps with a 120 ms hitch every second: the average stays under 22 ms.
    expect(run(new FrameTimeWatch(), (i) => (i % 60 === 59 ? 120 : 16.7), 20_000)).toBeNull()
    // Every other frame missed (alternating 16.7 / 33.3 ms): average 25 ms → drop.
    expect(run(new FrameTimeWatch(), (i) => (i % 2 ? 33.3 : 16.7), 20_000)).not.toBeNull()
  })

  it('restarts after a gap (page hidden) instead of counting it as slowness', () => {
    const watch = new FrameTimeWatch()
    expect(run(watch, () => 16.7, 5000)).toBeNull()
    // A 3 s gap, then 60 fps again.
    expect(run(watch, () => 16.7, 5000, 8000)).toBeNull()
    expect(watch.averageMs).toBeCloseTo(16.7, 0)
  })

  it('ignores a slow start-up second', () => {
    // 60 ms frames for 900 ms, then 60 fps.
    expect(run(new FrameTimeWatch(), (i) => (i < 15 ? 60 : 16.7), 20_000)).toBeNull()
  })
})
