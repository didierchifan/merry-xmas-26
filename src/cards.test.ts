import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { basePath, cardUrl, CardsFileError, parseCardsFile } from './cards.ts'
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

  it('keeps a path in the base URL, without the trailing slash', () => {
    const f = parseCardsFile({ ...valid, baseUrl: 'https://x.dev/app/' })
    expect(f.baseUrl).toBe('https://x.dev/app')
    expect(cardUrl(f.baseUrl, 'alex')).toBe('https://x.dev/app/c/alex')
    expect(basePath(f.baseUrl)).toBe('/app/')
    expect(basePath(parseCardsFile(valid).baseUrl)).toBe('/')
  })

  it('reads print groups, which must name a card once each', () => {
    expect(parseCardsFile(valid).printGroups).toEqual([])
    const f = parseCardsFile({ ...valid, printGroups: [{ from: 'sam_2', title: ' Work ' }] })
    expect(f.printGroups).toEqual([{ from: 'sam_2', title: 'Work' }])
    const problems = problemsOf({
      ...valid,
      printGroups: [
        { from: 'nobody', title: 'A' },
        { from: 'alex', title: '' },
        { from: 'alex', title: 'B' },
      ],
    }).join('\n')
    expect(problems).toMatch(/printGroups\[0\]\.from must be the id of a card/)
    expect(problems).toMatch(/printGroups\[1\]\.title/)
    expect(problems).toMatch(/printGroups\[2\]\.from "alex" starts another print group/)
    expect(problemsOf({ ...valid, printGroups: {} }).join()).toMatch(/"printGroups" must be an array/)
  })

  it('asks for the old sticker page breaks to be renamed', () => {
    expect(problemsOf({ ...valid, stickerPages: [] }).join()).toMatch(/"stickerPages" is now "printGroups"/)
  })

  it('rejects a base URL with a query or fragment', () => {
    expect(problemsOf({ ...valid, baseUrl: 'https://x.dev/?a=1' }).join()).toMatch(/query or #fragment/)
    expect(problemsOf({ ...valid, baseUrl: 'https://x.dev/#a' }).join()).toMatch(/query or #fragment/)
  })

  it('accepts the committed cards.json, and every card URL routes back to its id', () => {
    const raw = JSON.parse(readFileSync(resolve(import.meta.dirname, '../cards.json'), 'utf8'))
    const f = parseCardsFile(raw)
    for (const card of f.cards) {
      const url = new URL(cardUrl(f.baseUrl, card.id))
      expect(cardIdFromPath(url.pathname, basePath(f.baseUrl))).toBe(card.id)
    }
  })

  it('serves the committed base path from vercel.json', () => {
    const base = basePath(
      parseCardsFile(JSON.parse(readFileSync(resolve(import.meta.dirname, '../cards.json'), 'utf8'))).baseUrl,
    )
    const vercel = JSON.parse(readFileSync(resolve(import.meta.dirname, '../vercel.json'), 'utf8')) as {
      rewrites: { source: string; destination: string }[]
    }
    expect(vercel.rewrites).toContainEqual({ source: `${base}c/:id`, destination: '/index.html' })
  })
})
