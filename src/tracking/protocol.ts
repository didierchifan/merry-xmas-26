import type { DetectionOutput, DetectorOptions } from './detector.ts'

/** Main thread → detector worker. */
export type ToWorker =
  /** A camera frame; the worker scales it to width × height and reads its pixels (OffscreenCanvas). */
  | {
      type: 'bitmap'
      id: number
      bitmap: ImageBitmap
      width: number
      height: number
      options?: Partial<DetectorOptions>
    }
  /** Fallback when the worker has no OffscreenCanvas: RGBA pixels read on the main thread. */
  | {
      type: 'pixels'
      id: number
      buffer: ArrayBuffer
      width: number
      height: number
      options?: Partial<DetectorOptions>
    }

/** Detector worker → main thread. */
export type FromWorker =
  | { type: 'ready'; offscreen: boolean }
  | { type: 'result'; id: number; width: number; height: number; output: DetectionOutput; ms: number }
  | { type: 'error'; id: number; message: string }
