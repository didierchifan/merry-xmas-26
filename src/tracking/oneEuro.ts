/**
 * One Euro filter (Casiez, Roussel & Vogel 2012): heavy smoothing when still, little lag when moving.
 * The cutoff frequency rises with speed: cutoff = minCutoff + beta · |speed|.
 */
import { quatAngle, slerp, type Quat } from './math.ts'

export interface OneEuroParams {
  /** Hz. Lower = steadier at rest, more lag. */
  minCutoff: number
  /** Speed coefficient. Higher = less lag when moving. */
  beta: number
  /** Hz, for the speed estimate. */
  dCutoff: number
}

const alpha = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt))

export class OneEuroVector {
  params: OneEuroParams
  private x: number[] | null = null
  private dx: number[] = []
  private last = 0

  constructor(params: OneEuroParams) {
    this.params = params
  }

  reset(): void {
    this.x = null
  }

  /** `time` in seconds. */
  filter(value: readonly number[], time: number): number[] {
    if (!this.x) {
      this.x = [...value]
      this.dx = value.map(() => 0)
      this.last = time
      return [...value]
    }
    const dt = Math.max(1e-3, time - this.last)
    this.last = time
    const { minCutoff, beta, dCutoff } = this.params
    const ad = alpha(dCutoff, dt)
    let speed = 0
    for (let i = 0; i < value.length; i++) {
      const d = (value[i] - this.x[i]) / dt
      this.dx[i] += ad * (d - this.dx[i])
      speed += this.dx[i] * this.dx[i]
    }
    const a = alpha(minCutoff + beta * Math.sqrt(speed), dt)
    for (let i = 0; i < value.length; i++) this.x[i] += a * (value[i] - this.x[i])
    return [...this.x]
  }
}

/** One Euro on rotations: speed is the angular velocity (rad/s), smoothing is a slerp. */
export class OneEuroRotation {
  params: OneEuroParams
  private q: Quat | null = null
  private speed = 0
  private last = 0

  constructor(params: OneEuroParams) {
    this.params = params
  }

  reset(): void {
    this.q = null
  }

  filter(value: Quat, time: number): Quat {
    if (!this.q) {
      this.q = value
      this.speed = 0
      this.last = time
      return value
    }
    const dt = Math.max(1e-3, time - this.last)
    this.last = time
    const { minCutoff, beta, dCutoff } = this.params
    this.speed += alpha(dCutoff, dt) * (quatAngle(this.q, value) / dt - this.speed)
    this.q = slerp(this.q, value, alpha(minCutoff + beta * this.speed, dt))
    return this.q
  }
}
