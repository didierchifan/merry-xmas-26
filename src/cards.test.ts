import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cardUrl, CardsFileError, parseCardsFile } from './cards.ts'
import { cardIdFromPath } from './route.ts'

const valid = {
  baseUrl: 'https://xmas.example.com/',
  cards: [
    { id: 'alex', name: ' Alex ', message: 'Hi' },
    { id: 'sam_2', name: 'Sam' },
  ],
}

const problemsOf = (raw: unknown): string[] => {
  try {
    parseCardsFile(raw)
  } catch (err) {
    if (err instanceof CardsFileError) return err.problems
    throw err
  }
  return []
}

describe('parseCardsFile', () => {
  it('normalises the base URL and trims names', () => {
    const f = parseCardsFile(valid)
    expect(f.baseUrl).toBe('https://xmas.example.com')
    expect(f.homePaper).toBe('a4')
    expect(f.cards[0]).toEqual({ id: 'alex', name: 'Alex', message: 'Hi' })
    expect(f.cards[1]).toEqual({ id: 'sam_2', name: 'Sam' })
  })

  it('rejects ids the router would not accept, and duplicates', () => {
    const problems = problemsOf({
      ...valid,
      cards: [
        { id: 'a b', name: 'A' },
        { id: 'Alex', name: 'B' },
        { id: 'alex', name: 'C' },
      ],
    })
    expect(problems.join('\n')).toMatch(/cards\[0\]\.id/)
    expect(problems.join('\n')).toMatch(/"alex" repeats cards\[1\]/)
  })

  it('rejects a base URL with a path', () => {
    expect(problemsOf({ ...valid, baseUrl: 'https://x.dev/app' }).join()).toMatch(/just the origin/)
  })

  it('accepts the committed cards.json, and every card URL routes back to its id', () => {
    const raw = JSON.parse(readFileSync(resolve(import.meta.dirname, '../cards.json'), 'utf8'))
    const f = parseCardsFile(raw)
    for (const card of f.cards) {
      const url = new URL(cardUrl(f.baseUrl, card.id))
      expect(cardIdFromPath(url.pathname)).toBe(card.id)
    }
  })
})
