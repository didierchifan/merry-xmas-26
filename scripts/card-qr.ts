/**
 * npm run card-qr
 * Writes src/app/card-qr.json: the QR code printed on every card's front (cards.json's baseUrl, as
 * scripts/designs.ts encodes it), as one SVG path in module units, for the greeting's card animation.
 * The page can't encode it itself without shipping a QR library to every phone.
 *
 * Run it again after changing baseUrl; a test (scripts/card-qr.test.ts) fails until then.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { parseCardsFile } from '../src/cards.ts'
import { rectsPathData } from '../src/marker/design.ts'
import { encodeQr, qrRects } from './print/qr.ts'

const root = resolve(import.meta.dirname, '..')
const OUT = resolve(root, 'src/app/card-qr.json')

export interface CardQr {
  /** What the code opens. */
  url: string
  /** Modules per side, quiet zone not included. */
  size: number
  /** Every dark module, in a `size` × `size` box. */
  path: string
}

/** The URL on the cards' fronts: cards.json's baseUrl with one trailing slash (as scripts/designs.ts has it). */
export const cardQrUrl = (baseUrl: string) => baseUrl.replace(/\/*$/, '/')

export function cardQr(baseUrl: string): CardQr {
  const url = cardQrUrl(baseUrl)
  const qr = encodeQr(url)
  return { url, size: qr.size, path: rectsPathData(qrRects(qr, 0, 0, qr.size)) }
}

if (import.meta.main) {
  const { baseUrl } = parseCardsFile(JSON.parse(readFileSync(resolve(root, 'cards.json'), 'utf8')))
  const qr = cardQr(baseUrl)
  writeFileSync(OUT, `${JSON.stringify(qr, null, 2)}\n`)
  console.log(`${relative(process.cwd(), OUT)}: ${qr.url}, ${qr.size} × ${qr.size} modules`)
}
