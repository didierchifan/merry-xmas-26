import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import cardQrJson from '../src/app/card-qr.json'
import { parseCardsFile } from '../src/cards.ts'
import { cardQr } from './card-qr.ts'

describe('src/app/card-qr.json', () => {
  it('is the QR code printed on the cards (run npm run card-qr if not)', () => {
    const root = resolve(import.meta.dirname, '..')
    const { baseUrl } = parseCardsFile(JSON.parse(readFileSync(resolve(root, 'cards.json'), 'utf8')))
    expect(cardQrJson).toEqual(cardQr(baseUrl))
  })
})
