/// <reference lib="webworker" />
/**
 * Detector worker: scales each frame to the detection size, converts it to gray and finds a card's marker.
 */
import rawDesign from '../../marker/marker.json'
import { parseMarkerSet } from '../marker/design.ts'
import { createDetector } from './detector.ts'
import { rgbaToGray } from './image.ts'
import type { FromWorker, ToWorker } from './protocol.ts'

declare const self: DedicatedWorkerGlobalScope

/** Knows all the card markers: the result says which card is in view. */
const detector = createDetector(parseMarkerSet(rawDesign).markers)
let gray: Uint8Array = new Uint8Array(0)
let canvas: OffscreenCanvas | null = null
let ctx: OffscreenCanvasRenderingContext2D | null = null

function hasOffscreen2d(): boolean {
  try {
    return typeof OffscreenCanvas !== 'undefined' && new OffscreenCanvas(1, 1).getContext('2d') !== null
  } catch {
    return false
  }
}

const post = (msg: FromWorker) => self.postMessage(msg)

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const msg = event.data
  const start = performance.now()
  try {
    const { width: w, height: h } = msg
    let rgba: Uint8ClampedArray
    if (msg.type === 'bitmap') {
      if (!canvas || canvas.width !== w || canvas.height !== h) {
        canvas = new OffscreenCanvas(w, h)
        ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (ctx) ctx.imageSmoothingQuality = 'medium'
      }
      if (!ctx) throw new Error('OffscreenCanvas 2D unavailable')
      ctx.drawImage(msg.bitmap, 0, 0, w, h)
      msg.bitmap.close()
      rgba = ctx.getImageData(0, 0, w, h).data
    } else {
      rgba = new Uint8ClampedArray(msg.buffer)
    }
    gray = rgbaToGray(rgba, w, h, gray)
    const output = detector.detect({ width: w, height: h, data: gray.subarray(0, w * h) }, msg.options)
    post({ type: 'result', id: msg.id, width: w, height: h, output, ms: performance.now() - start })
  } catch (err) {
    if (msg.type === 'bitmap') msg.bitmap.close()
    post({ type: 'error', id: msg.id, message: (err as Error).message })
  }
}

post({ type: 'ready', offscreen: hasOffscreen2d() })
