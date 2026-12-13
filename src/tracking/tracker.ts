/**
 * Runs frames through the detector worker and the pose filter.
 *
 * Frame-synced: each result comes back with the exact frame it was computed from, so the caller
 * draws that frame as the background and the overlay can never lag behind the picture. A frame
 * that arrives while the worker is busy is skipped; the newest one is processed as soon as it is free.
 * Detection runs at 15–30 Hz (see detectionRate.ts).
 */
import type { DetectionOutput, DetectorOptions } from './detector.ts'
import { DETECTION_RATE, DetectionRate } from './detectionRate.ts'
import { DEFAULT_FOV_DEG, detectionSize, intrinsicsFor } from './fov.ts'
import type { Mat3, Vec3 } from './math.ts'
import { DEFAULT_FILTERS, PoseTracker, type FilterSettings, type TrackedPose } from './poseTracker.ts'
import type { FromWorker, ToWorker } from './protocol.ts'
import type { FrameSource, GrabbedFrame } from './sources.ts'

export interface TrackerSettings {
  /** Long-side field of view; see fov.ts. */
  fovDeg: number
  /** Long side of the frame the detector sees, in pixels. */
  detectLongSide: number
  /** Shrink detectLongSide when detection can't keep 15 Hz (see detectionRate.ts). */
  adaptiveDetection: boolean
  detector: Partial<DetectorOptions>
  filters: FilterSettings
}

export const DEFAULT_TRACKER_SETTINGS: TrackerSettings = {
  fovDeg: DEFAULT_FOV_DEG,
  detectLongSide: DETECTION_RATE.sizes[0],
  adaptiveDetection: true,
  detector: {},
  filters: DEFAULT_FILTERS,
}

export interface TrackerFrame {
  /** The frame the result belongs to. The receiver owns it and must close() it. */
  bitmap: ImageBitmap
  time: number
  /** Size of the image the detector worked on (corners are in these pixels). */
  detW: number
  detH: number
  detection: DetectionOutput | null
  /** Filtered pose (marker → OpenCV camera), or null when the marker isn't seen. */
  pose: TrackedPose | null
  /** Worker time for this frame, ms. */
  workerMs: number
  truth?: { R: Mat3; t: Vec3 }
}

export class Tracker {
  settings: TrackerSettings
  /** Whether the worker reads frames itself (OffscreenCanvas) or the main thread does. */
  workerReadsFrames = false
  private readonly source: FrameSource
  private readonly onFrame: (frame: TrackerFrame) => void
  private readonly worker: Worker
  private readonly poses: PoseTracker
  private readonly pending = new Map<number, GrabbedFrame & { detW: number; detH: number }>()
  private ready: Promise<void>
  private running = false
  private busy = false
  private dirty = false
  private seq = 0
  private readonly rate = new DetectionRate()
  private readback: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null

  constructor(
    source: FrameSource,
    markerSizeM: number,
    onFrame: (frame: TrackerFrame) => void,
    settings: Partial<TrackerSettings> = {},
  ) {
    this.source = source
    this.onFrame = onFrame
    this.settings = { ...DEFAULT_TRACKER_SETTINGS, ...settings }
    this.poses = new PoseTracker(markerSizeM, this.settings.filters)
    this.worker = new Worker(new URL('./detector.worker.ts', import.meta.url), { type: 'module' })
    this.ready = new Promise((resolve) => {
      this.worker.onmessage = (e: MessageEvent<FromWorker>) => {
        if (e.data.type === 'ready') {
          this.workerReadsFrames = e.data.offscreen
          this.worker.onmessage = (ev: MessageEvent<FromWorker>) => this.handle(ev.data)
          resolve()
        }
      }
    })
  }

  setFilters(filters: FilterSettings): void {
    this.settings.filters = filters
    this.poses.setFilters(filters)
  }

  async start(): Promise<void> {
    await this.ready
    this.running = true
    this.source.start(() => this.next())
  }

  stop(): void {
    this.running = false
    this.source.stop()
    this.worker.terminate()
    for (const f of this.pending.values()) f.bitmap.close()
    this.pending.clear()
  }

  /** `fromSource`: a new frame arrived (rather than a skipped one being picked up). */
  private next(fromSource = true): void {
    if (!this.running) return
    const now = performance.now()
    if (!this.rate.shouldOffer(now)) return
    if (fromSource) this.rate.offered(now)
    if (this.busy) {
      this.dirty = true
      return
    }
    this.busy = true
    this.dirty = false
    this.rate.sent(now)
    this.send().catch((err) => {
      console.error(err)
      this.busy = false
    })
  }

  private async send(): Promise<void> {
    const frame = await this.source.grab()
    if (!this.running) {
      frame.bitmap.close()
      return
    }
    const { w, h } = detectionSize(frame.bitmap.width, frame.bitmap.height, this.settings.detectLongSide)
    const id = ++this.seq
    this.pending.set(id, { ...frame, detW: w, detH: h })
    const options = this.settings.detector
    if (this.workerReadsFrames) {
      const copy = await createImageBitmap(frame.bitmap)
      this.post({ type: 'bitmap', id, bitmap: copy, width: w, height: h, options }, [copy])
    } else {
      if (!this.readback) {
        const canvas = document.createElement('canvas')
        this.readback = { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! }
      }
      const { canvas, ctx } = this.readback
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      ctx.drawImage(frame.bitmap, 0, 0, w, h)
      const buffer = ctx.getImageData(0, 0, w, h).data.buffer
      this.post({ type: 'pixels', id, buffer, width: w, height: h, options }, [buffer])
    }
  }

  private post(msg: ToWorker, transfer: Transferable[]): void {
    this.worker.postMessage(msg, transfer)
  }

  private handle(msg: FromWorker): void {
    if (msg.type === 'ready') return
    const frame = this.pending.get(msg.id)
    this.pending.delete(msg.id)
    this.busy = false
    if (!frame) return
    if (!this.running) {
      frame.bitmap.close()
      return
    }
    let detection: DetectionOutput | null = null
    let pose: TrackedPose | null = null
    if (msg.type === 'result') {
      detection = msg.output
      const K = intrinsicsFor(msg.width, msg.height, this.settings.fovDeg)
      pose = this.poses.update(msg.output.marker?.corners ?? null, K, frame.time)
    } else {
      console.warn('detector:', msg.message)
    }
    this.onFrame({
      bitmap: frame.bitmap,
      time: frame.time,
      detW: frame.detW,
      detH: frame.detH,
      detection,
      pose,
      workerMs: msg.type === 'result' ? msg.ms : 0,
      truth: frame.truth,
    })
    if (this.settings.adaptiveDetection) {
      const smaller = this.rate.result(performance.now(), this.settings.detectLongSide)
      if (smaller) this.settings.detectLongSide = smaller
    }
    if (this.dirty) this.next(false)
  }
}
