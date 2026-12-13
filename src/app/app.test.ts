import { describe, expect, it } from 'vitest'
import { CAMERA_PROBLEMS } from '../tracking/cameraProblems.ts'
import { GENERIC_MESSAGE, greetingFor, parseCardGreeting } from './greeting.ts'
import { HINT_TIMING, hintFor, TIPS } from './hints.ts'
import { platformOf, problemCopy, type Problem } from './problems.ts'

describe('hints', () => {
  const searching = (searchingMs: number, hadTree = false) =>
    hintFor({ phase: 'searching', searchingMs, hadTree })

  it('asks to flip the card first, then says it is looking', () => {
    expect(searching(0)?.title).toBe('Flip your card and lay it on a table')
    expect(searching(HINT_TIMING.flipMs - 1)?.title).toBe('Flip your card and lay it on a table')
    expect(searching(HINT_TIMING.flipMs)).toEqual({ title: 'Looking for the marker…' })
    expect(searching(HINT_TIMING.tipsAfterMs - 1)).toEqual({ title: 'Looking for the marker…' })
  })

  it('adds lighting and distance tips after 8 s, cycling through all of them', () => {
    expect(HINT_TIMING.tipsAfterMs).toBe(8000)
    const seen = new Set<string>()
    for (let i = 0; i < TIPS.length * 2; i++) {
      const hint = searching(HINT_TIMING.tipsAfterMs + i * HINT_TIMING.tipMs + 1)
      expect(hint?.title).toBe('Looking for the marker…')
      seen.add(hint!.detail!)
    }
    expect([...seen].sort()).toEqual([...TIPS].sort())
    expect(TIPS.some((t) => /light/i.test(t))).toBe(true)
    expect(TIPS.some((t) => /cm/.test(t))).toBe(true)
  })

  it('skips the flip step once a tree has been seen', () => {
    expect(searching(0, true)).toEqual({ title: 'Looking for the marker…' })
  })

  it('stays out of the way while the tree is up, and calls the camera back when it is lost', () => {
    expect(hintFor({ phase: 'growing', searchingMs: 20_000, hadTree: true })).toBeNull()
    expect(hintFor({ phase: 'grown', searchingMs: 20_000, hadTree: true })).toBeNull()
    expect(hintFor({ phase: 'lost', searchingMs: 0, hadTree: true })?.title).toBe(
      'Point your camera back at the card',
    )
  })
})

describe('greeting', () => {
  it('greets a known card by name, with its message', () => {
    const g = greetingFor(parseCardGreeting({ name: ' Alex ', message: 'Cosy days!' }))
    expect(g).toEqual({ name: 'Alex', title: 'Merry Christmas, Alex', message: 'Cosy days!' })
  })

  it('falls back to the generic message, and to a generic greeting for unknown cards', () => {
    expect(greetingFor(parseCardGreeting({ name: 'Sam' })).message).toBe(GENERIC_MESSAGE)
    expect(greetingFor(null)).toEqual({ name: null, title: 'Merry Christmas', message: GENERIC_MESSAGE })
  })

  it('treats anything malformed as no card', () => {
    for (const raw of [null, 'Alex', [], {}, { name: '' }, { name: 3 }, { name: 'x'.repeat(41) }])
      expect(parseCardGreeting(raw)).toBeNull()
    expect(parseCardGreeting({ name: 'Robin', message: 'x'.repeat(281) })).toEqual({ name: 'Robin' })
  })
})

describe('camera problems', () => {
  it('recognises iPhone, iPad and Android', () => {
    expect(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe('ios')
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios')
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('other')
    expect(platformOf('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 5)).toBe('android')
  })

  it('has a message and a way forward for every problem on every platform', () => {
    const problems: Problem[] = [...CAMERA_PROBLEMS, 'no-3d', 'load-failed']
    for (const p of problems)
      for (const platform of ['ios', 'android', 'other'] as const) {
        const copy = problemCopy(p, platform)
        expect(copy.title.length).toBeGreaterThan(0)
        expect(copy.body.length).toBeGreaterThan(20)
        expect(['retry', 'copy-link']).toContain(copy.action)
      }
  })

  it('tells iPhone and Android users where the camera setting is', () => {
    expect(problemCopy('denied', 'ios').body).toMatch(/Safari/)
    expect(problemCopy('denied', 'android').body).toMatch(/Permissions/)
    expect(problemCopy('unsupported', 'android').body).toMatch(/Chrome/)
    expect(problemCopy('unsupported', 'ios').action).toBe('copy-link')
  })
})
