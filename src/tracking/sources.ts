/** Where frames come from: the camera's <video>, or the synthetic camera for testing without a phone. */
import type { MarkerDesign } from '../marker/design.ts'
import { DEFAULT_FOV_DEG, intrinsicsFor } from './fov.ts'
import type { Mat3, Vec3 } from './math.ts'
import { markerCardTexture, orbitPose, renderSynthetic, type CardTexture } from './synth.ts'

export interface GrabbedFrame {
  bitmap: ImageBitmap
  /** performance.now() when the frame was captured. */
  time: number
  /** Ground truth (synthetic camera only). */
  truth?: { R: Mat3; t: Vec3 }
}

export interface FrameSource {
  readonly kind: 'camera' | 'synthetic'
  /** Calls `onNewFrame` whenever a new frame is ready to grab. */
  start(onNewFrame: () => void): void
  grab(): Promise<GrabbedFrame>
  stop(): void
}

type VideoWithRvfc = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number
  cancelVideoFrameCallback?: (id: number) => void
}

export class VideoSource implements FrameSource {
  readonly kind = 'camera'
  private readonly video: VideoWithRvfc
  private handle = 0
  private running = false

  constructor(video: HTMLVideoElement) {
    this.video = video
  }

  start(onNewFrame: () => void): void {
    this.running = true
    const v = this.video
    if (v.requestVideoFrameCallback) {
      const tick = () => {
        if (!this.running) return
        onNewFrame()
        this.handle = v.requestVideoFrameCallback!(tick)
      }
      this.handle = v.requestVideoFrameCallback(tick)
    } else {
      let last = -1
      const tick = () => {
        if (!this.running) return
        if (v.currentTime !== last) {
          last = v.currentTime
          onNewFrame()
        }
        this.handle = requestAnimationFrame(tick)
      }
      this.handle = requestAnimationFrame(tick)
    }
  }

  async grab(): Promise<GrabbedFrame> {
    const time = performance.now()
    return { bitmap: await createImageBitmap(this.video), time }
  }

  stop(): void {
    this.running = false
    if (this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.handle)
    else cancelAnimationFrame(this.handle)
  }
}

/**
 * A portrait "phone camera" orbiting the card back, rendered in JS at 30 fps. Its true FOV is fixed
 * at DEFAULT_FOV_DEG, so moving the debug FOV slider away from it shows what miscalibration does.
 */
export class SyntheticSource implements FrameSource {
  readonly kind = 'synthetic'
  readonly width: number
  readonly height: number
  readonly fovDeg = DEFAULT_FOV_DEG
  private readonly texture: CardTexture
  private readonly dropouts: boolean
  private timer = 0
  private readonly t0 = performance.now()

  /** `dropouts`: hide the card for 1.5 s every 12 s, to test losing and finding the marker. */
  constructor(design: MarkerDesign, width = 405, height = 720, dropouts = false) {
    this.width = width
    this.height = height
    this.texture = markerCardTexture(design)
    this.dropouts = dropouts
  }

  /** True while the card is hidden (dropouts only). */
  hiddenAt(s: number): boolean {
    return this.dropouts && s % 12 >= 6 && s % 12 < 7.5
  }

  /** Camera pose at time s: drifts between 22 and 48 cm, 15–55° tilt, a slow sway. */
  poseAt(s: number) {
    const distance = 0.35 + 0.13 * Math.sin(s * 0.31)
    const tilt = 35 + 20 * Math.sin(s * 0.23)
    const azimuth = 25 * Math.sin(s * 0.17)
    const pose = orbitPose(distance, tilt, azimuth, [0.15 * Math.sin(s * 0.4), 1, 0])
    const t: Vec3 = [pose.t[0] + 0.012 * Math.sin(s * 0.5), pose.t[1] + 0.01 * Math.cos(s * 0.37), pose.t[2]]
    return { R: pose.R, t }
  }

  start(onNewFrame: () => void): void {
    this.timer = window.setInterval(onNewFrame, 1000 / 30)
  }

  async grab(): Promise<GrabbedFrame> {
    const time = performance.now()
    const s = (time - this.t0) / 1000
    const truth = this.poseAt(s)
    const { width: w, height: h } = this
    const gray = renderSynthetic({
      width: w,
      height: h,
      K: intrinsicsFor(w, h, this.fovDeg),
      R: truth.R,
      t: truth.t,
      texture: this.hiddenAt(s) ? () => null : this.texture,
      supersample: 2,
      blur: 0.6,
      noise: 3,
      seed: Math.floor(time),
    })
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
      rgba[j] = rgba[j + 1] = rgba[j + 2] = gray[i]
      rgba[j + 3] = 255
    }
    return { bitmap: await createImageBitmap(new ImageData(rgba, w, h)), time, truth }
  }

  stop(): void {
    clearInterval(this.timer)
  }
}
