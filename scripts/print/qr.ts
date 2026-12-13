import QRCode from 'qrcode'
import type { Rect } from './face.ts'

export interface QrSymbol {
  text: string
  version: number
  /** Modules per side. */
  size: number
  dark(row: number, col: number): boolean
}

/** Encode with error correction level M (recovers ~15% damage: scuffs, glare, a fingertip). */
export function encodeQr(text: string): QrSymbol {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const { size, data } = qr.modules
  return { text, version: qr.version, size, dark: (r, c) => data[r * size + c] === 1 }
}

/** Dark modules merged into horizontal runs, the symbol's top-left at (x, y), `sizeMm` across. */
export function qrRects(qr: QrSymbol, x: number, y: number, sizeMm: number): Rect[] {
  const m = sizeMm / qr.size
  const rects: Rect[] = []
  for (let r = 0; r < qr.size; r++) {
    let c = 0
    while (c < qr.size) {
      if (!qr.dark(r, c)) {
        c++
        continue
      }
      const start = c
      while (c < qr.size && qr.dark(r, c)) c++
      rects.push({ x: x + start * m, y: y + r * m, w: (c - start) * m, h: m })
    }
  }
  return rects
}
