import { describe, expect, it } from 'vitest'
import { GROWTH_TIMING, GrowthController } from './growth.ts'

const FRAME = 1000 / 30

/** Feeds detections at 30 Hz and updates at 60 Hz from `from` to `to` ms. */
function run(g: GrowthController, from: number, to: number, detected: (t: number) => boolean) {
  let state = g.update(from)
  let nextFrame = from
  for (let t = from; t <= to; t += 1000 / 60) {
    while (nextFrame <= t) {
      g.onDetection(detected(nextFrame), nextFrame)
      nextFrame += FRAME
    }
    state = g.update(t)
  }
  return state
}

describe('GrowthController', () => {
  it(`starts growing after ${GROWTH_TIMING.startFrames} detections in a row, not before`, () => {
    const g = new GrowthController(5)
    for (let i = 0; i < GROWTH_TIMING.startFrames - 1; i++) g.onDetection(true, i * FRAME)
    g.onDetection(false, 4 * FRAME)
    expect(g.update(5 * FRAME).phase).toBe('searching')
    for (let i = 0; i < GROWTH_TIMING.startFrames - 1; i++) g.onDetection(true, (6 + i) * FRAME)
    expect(g.update(10 * FRAME).phase).toBe('searching')
    g.onDetection(true, 11 * FRAME)
    expect(g.update(11 * FRAME).phase).toBe('growing')
  })

  it('grows from 0 to 1 over growSeconds while the marker is seen', () => {
    const g = new GrowthController(5)
    const mid = run(g, 0, 2700, () => true)
    expect(mid.phase).toBe('growing')
    expect(mid.grow).toBeGreaterThan(0.45)
    expect(mid.grow).toBeLessThan(0.55)
    expect(mid.visibility).toBe(1)
    const end = run(g, 2700, 6000, () => true)
    expect(end.phase).toBe('grown')
    expect(end.grow).toBe(1)
  })

  it('holds the tree for 500 ms after a loss, then fades it out and pauses growth', () => {
    const g = new GrowthController(5)
    run(g, 0, 2000, () => true)
    const lostAt = 2000
    const held = run(g, lostAt, lostAt + 450, (t) => t < lostAt)
    expect(held.visibility).toBe(1)
    expect(held.phase).toBe('growing')
    const fading = run(g, lostAt + 450, lostAt + 700, () => false)
    expect(fading.phase).toBe('lost')
    expect(fading.visibility).toBeGreaterThan(0)
    expect(fading.visibility).toBeLessThan(1)
    const gone = run(g, lostAt + 700, lostAt + 3000, () => false)
    expect(gone.visibility).toBe(0)
    // Growth stopped half a second after the loss.
    expect(gone.grow).toBeCloseTo(held.grow, 1)
  })

  it('resumes without regrowing when the marker is back within 10 s', () => {
    const g = new GrowthController(5)
    const before = run(g, 0, 3000, () => true)
    run(g, 3000, 9000, () => false)
    const back = run(g, 9000, 9500, () => true)
    expect(back.phase).toBe('growing')
    expect(back.visibility).toBe(1)
    expect(back.grow).toBeGreaterThan(before.grow)
  })

  it('needs two detections in a row to bring a lost tree back', () => {
    const g = new GrowthController(5)
    run(g, 0, 3000, () => true)
    run(g, 3000, 5000, () => false)
    g.onDetection(true, 5000)
    expect(g.update(5001).phase).toBe('lost')
    g.onDetection(true, 5033)
    expect(g.update(5034).phase).toBe('growing')
  })

  it('forgets the tree after 10 s without the marker and grows it again from the start', () => {
    const g = new GrowthController(5)
    run(g, 0, 7000, () => true)
    expect(g.update(7000).phase).toBe('grown')
    const forgotten = run(g, 7000, 7000 + GROWTH_TIMING.forgetMs + 200, () => false)
    expect(forgotten.phase).toBe('searching')
    expect(forgotten.grow).toBe(0)
    const again = run(g, 17300, 17700, () => true)
    expect(again.phase).toBe('growing')
    expect(again.grow).toBeLessThan(0.1)
  })

  it('regrow() restarts the sequence of a tree that is showing', () => {
    const g = new GrowthController(5)
    run(g, 0, 7000, () => true)
    g.regrow()
    const s = run(g, 7000, 7500, () => true)
    expect(s.phase).toBe('growing')
    expect(s.grow).toBeLessThan(0.15)
  })

  it('ignores long gaps between updates (background tab)', () => {
    const g = new GrowthController(5)
    run(g, 0, 1000, () => true)
    g.onDetection(true, 60_000)
    const s = g.update(60_000)
    expect(s.grow).toBeLessThan(0.25)
  })
})
