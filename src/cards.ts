/**
 * cards.json: one entry per printed card. Read by `npm run cards` (QR codes) and by the app (greeting).
 */
import { CARD_ID_SOURCE } from './route.ts'

export interface CardEntry {
  id: string
  name: string
  message?: string
}

export type HomePaper = 'a4' | 'letter'

export interface CardsFile {
  /**
   * Where the app is deployed, with no trailing slash: an origin, or an origin and a path when the
   * app lives in a folder of a site (`https://example.com/xmas`). Each QR code encodes
   * `${baseUrl}/c/${id}`, and the build serves the app from that path (see basePath).
   */
  baseUrl: string
  /** Paper size for the home-print sheet. */
  homePaper: HomePaper
  cards: CardEntry[]
}

export class CardsFileError extends Error {
  readonly problems: string[]
  constructor(problems: string[]) {
    super(`Invalid cards.json:\n  - ${problems.join('\n  - ')}`)
    this.name = 'CardsFileError'
    this.problems = problems
  }
}

const CARD_ID = new RegExp(`^${CARD_ID_SOURCE}$`)
export const MAX_NAME_LENGTH = 40
export const MAX_MESSAGE_LENGTH = 280

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Validate cards.json. Throws CardsFileError listing every problem. */
export function parseCardsFile(raw: unknown): CardsFile {
  if (!isRecord(raw)) throw new CardsFileError(['cards.json must be a JSON object'])
  const problems: string[] = []

  let baseUrl = ''
  if (typeof raw.baseUrl !== 'string') {
    problems.push('"baseUrl" must be a string such as "https://your-app.vercel.app"')
  } else {
    try {
      const url = new URL(raw.baseUrl)
      if (url.protocol !== 'https:' && url.protocol !== 'http:')
        problems.push(`"baseUrl" must start with https:// (got ${url.protocol})`)
      if (url.search || url.hash) problems.push('"baseUrl" must not have a ?query or #fragment')
      baseUrl = url.origin + url.pathname.replace(/\/+$/, '')
    } catch {
      problems.push(`"baseUrl" is not a valid URL: ${raw.baseUrl}`)
    }
  }

  const homePaper = raw.homePaper ?? 'a4'
  if (homePaper !== 'a4' && homePaper !== 'letter') problems.push('"homePaper" must be "a4" or "letter"')

  const cards: CardEntry[] = []
  if (!Array.isArray(raw.cards) || raw.cards.length === 0) {
    problems.push('"cards" must be a non-empty array')
  } else {
    const seen = new Map<string, number>()
    raw.cards.forEach((entry, i) => {
      const at = `cards[${i}]`
      if (!isRecord(entry)) {
        problems.push(`${at} must be an object`)
        return
      }
      const { id, name, message } = entry
      if (typeof id !== 'string' || !CARD_ID.test(id)) {
        problems.push(`${at}.id must be 1–64 letters, digits, "-" or "_" (got ${JSON.stringify(id)})`)
      } else {
        const key = id.toLowerCase()
        const first = seen.get(key)
        if (first !== undefined) problems.push(`${at}.id "${id}" repeats cards[${first}].id`)
        else seen.set(key, i)
      }
      if (typeof name !== 'string' || !name.trim() || name.length > MAX_NAME_LENGTH)
        problems.push(`${at}.name must be a non-empty string of at most ${MAX_NAME_LENGTH} characters`)
      if (message !== undefined && (typeof message !== 'string' || message.length > MAX_MESSAGE_LENGTH))
        problems.push(`${at}.message must be a string of at most ${MAX_MESSAGE_LENGTH} characters`)
      cards.push({
        id: id as string,
        name: typeof name === 'string' ? name.trim() : '',
        ...(typeof message === 'string' && message.trim() ? { message: message.trim() } : {}),
      })
    })
  }

  if (problems.length) throw new CardsFileError(problems)
  return { baseUrl, homePaper: homePaper as HomePaper, cards }
}

/** The path the app is served from, with a slash at each end: `/` or `/xmas/` (Vite's `base`). */
export function basePath(baseUrl: string): string {
  return new URL(baseUrl).pathname.replace(/\/*$/, '/')
}

/** The link a card's QR code opens. */
export function cardUrl(baseUrl: string, id: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/c/${id}`
}
