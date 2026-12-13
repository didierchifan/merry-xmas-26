import { describe, expect, it } from 'vitest'
import { cardIdFromPath } from './route.ts'

describe('cardIdFromPath', () => {
  it('reads the id from /c/:id', () => {
    expect(cardIdFromPath('/c/anna-2026')).toBe('anna-2026')
    expect(cardIdFromPath('/c/anna-2026/')).toBe('anna-2026')
  })

  it('returns null for other paths', () => {
    expect(cardIdFromPath('/')).toBeNull()
    expect(cardIdFromPath('/c/')).toBeNull()
    expect(cardIdFromPath('/c/a/b')).toBeNull()
    expect(cardIdFromPath('/c/<script>')).toBeNull()
  })
})
