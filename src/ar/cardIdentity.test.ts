import { describe, expect, it } from 'vitest'
import { CardIdentity, IDENTITY_FRAMES } from './cardIdentity.ts'

describe('CardIdentity', () => {
  it('settles on a card after a few readings of the same marker', () => {
    const id = new CardIdentity()
    const results = Array.from({ length: IDENTITY_FRAMES }, () => id.observe(4))
    expect(results.slice(0, -1).every((r) => r === null)).toBe(true)
    expect(results.at(-1)).toBe(4)
    expect(id.index).toBe(4)
  })

  it('starts counting again when another marker is read, but not when none is', () => {
    const id = new CardIdentity()
    id.observe(2)
    id.observe(null)
    id.observe(2)
    id.observe(5)
    expect(id.index).toBeNull()
    id.observe(5)
    expect(id.observe(5)).toBe(5)
  })

  it('reports the card once and keeps it', () => {
    const id = new CardIdentity()
    for (let i = 0; i < IDENTITY_FRAMES; i++) id.observe(1)
    expect([id.observe(1), id.observe(3), id.observe(3), id.observe(3)]).toEqual([null, null, null, null])
    expect(id.index).toBe(1)
  })
})
