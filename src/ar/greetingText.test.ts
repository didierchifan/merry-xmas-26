import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as THREE from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { parseCardsFile } from '../cards.ts'
import type { GrowthState } from './growth.ts'
import {
  GREETING_TIMING,
  GreetingText,
  greetingLines,
  letterProgress,
  letterStart,
  missingGlyphs,
} from './greetingText.ts'

const cards = parseCardsFile(
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../../cards.json'), 'utf8')),
)
const state = (s: Partial<GrowthState>): GrowthState => ({
  phase: 'growing',
  grow: 0,
  visibility: 1,
  streak: 10,
  ...s,
})
const shownLetters = (g: GreetingText) => {
  let n = 0
  g.group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.visible) n++
  })
  return n
}

describe('greeting font', () => {
  it('can draw every name in cards.json (else run npm run greeting-font)', () => {
    for (const card of cards.cards) expect(missingGlyphs(card.name), card.name).toEqual([])
    expect(missingGlyphs('Merry Christmas')).toEqual([])
  })
})

describe('greeting lines', () => {
  it('puts the name under "Merry Christmas"', () => {
    expect(greetingLines('Cătă')).toEqual(['Merry Christmas', 'Cătă'])
    expect(greetingLines(null)).toEqual(['Merry Christmas'])
    expect(greetingLines('  ')).toEqual(['Merry Christmas'])
  })
})

describe('letter timing', () => {
  it('pops the letters in reading order, with a pause before the name', () => {
    expect(letterProgress(0, 0, 0)).toBe(0)
    expect(letterProgress(GREETING_TIMING.popMs, 0, 0)).toBe(1)
    expect(letterProgress(letterStart(3, 0), 3, 0)).toBe(0)
    expect(letterStart(14, 1) - letterStart(13, 0)).toBe(
      GREETING_TIMING.staggerMs + GREETING_TIMING.linePauseMs,
    )
  })
})

describe('GreetingText', () => {
  const camera = new THREE.Vector3(0, 2, 3)

  it('waits for the star, then brings the letters in one by one', () => {
    const g = new GreetingText()
    g.setName('Bog')
    g.update(0, state({ grow: 0.5 }), camera)
    expect(g.group.visible).toBe(false)
    // The clock starts with the star; frames are 16 ms apart (the clock skips at most 100 ms at once).
    g.update(16, state({ grow: GREETING_TIMING.startAt }), camera)
    const fourth = GREETING_TIMING.staggerMs * 3
    for (let t = 32; t <= 16 + fourth; t += 16) g.update(t, state({ grow: 0.95 }), camera)
    g.update(16 + fourth + 1, state({ grow: 0.95 }), camera)
    expect(shownLetters(g)).toBe(4)
    for (let t = 200; t < 3000; t += 50) g.update(t, state({ phase: 'grown', grow: 1 }), camera)
    expect(shownLetters(g)).toBe('MerryChristmasBog'.length)
  })

  it('starts over when the tree regrows', () => {
    const g = new GreetingText()
    for (let t = 0; t < 3000; t += 50) g.update(t, state({ phase: 'grown', grow: 1 }), camera)
    g.update(3050, state({ grow: 0.1 }), camera)
    expect(g.group.visible).toBe(false)
    g.update(3100, state({ grow: 0.95 }), camera)
    expect(shownLetters(g)).toBe(0)
  })

  it('keeps the letters on screen when the name arrives late, and adds the name', () => {
    const g = new GreetingText()
    for (let t = 0; t < 3000; t += 50) g.update(t, state({ phase: 'grown', grow: 1 }), camera)
    expect(shownLetters(g)).toBe('MerryChristmas'.length)
    g.setName('Ali')
    g.update(2960, state({ phase: 'grown', grow: 1 }), camera)
    expect(shownLetters(g)).toBe('MerryChristmas'.length + 1)
    for (let t = 3100; t < 5000; t += 50) g.update(t, state({ phase: 'grown', grow: 1 }), camera)
    expect(shownLetters(g)).toBe('MerryChristmasAli'.length)
  })

  it('turns to face the camera', () => {
    const g = new GreetingText()
    g.update(0, state({ phase: 'grown', grow: 1 }), new THREE.Vector3(3, 1.2, 0))
    expect(g.group.rotation.y).toBeCloseTo(Math.PI / 2, 6)
  })

  it('fits a long name within the width', () => {
    const g = new GreetingText()
    g.setName('Maximilian-Alexandru Constantinescu')
    g.showAll()
    const box = new THREE.Box3().setFromObject(g.group)
    expect(box.max.x - box.min.x).toBeLessThanOrEqual(1.3)
  })
})
