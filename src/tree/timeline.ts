/**
 * Growth timeline. One value, `grow`, runs 0 → 1 and every instance has a `birth` and a `duration`
 * on that scale. These windows are when each kind of part grows; the generator keeps every instance
 * inside its window and the tests check it.
 */
export const PHASES = {
  trunk: [0, 0.2],
  branches: [0.15, 0.7],
  needles: [0.25, 0.8],
  ornaments: [0.6, 0.9],
  bulbs: [0.6, 0.9],
  star: [0.9, 1],
} as const satisfies Record<string, readonly [number, number]>

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Inverse of smoothstep(0, 1, t) on [0, 1]. */
export function invSmoothstep(y: number): number {
  const v = Math.min(1, Math.max(0, y))
  return 0.5 - Math.sin(Math.asin(1 - 2 * v) / 3)
}

/**
 * The `grow` value at which a part reaches fraction `f` of its length, when it grows as
 * smoothstep(birth, birth + duration, grow).
 */
export function reachTime(birth: number, duration: number, f: number): number {
  return birth + duration * invSmoothstep(f)
}

/** Needles: a small damped overshoot (about 8 %) that settles at exactly 1. */
export function elastic(t: number): number {
  const u = Math.min(1, Math.max(0, t))
  return 1 - (1 - u) ** 4 * Math.cos(1.75 * Math.PI * u)
}

/** Ornaments, bulbs and the star: a pop that overshoots by about 30 % before settling. */
export function pop(t: number): number {
  const u = Math.min(1, Math.max(0, t))
  return 1 - (1 - u) ** 2 * Math.cos(2 * Math.PI * u)
}
