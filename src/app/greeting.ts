/**
 * Who a card is for. Each card's entry is published as `<base>cards/<id>.json` (see the cards-data
 * plugin in vite.config.ts), so a card's page loads only its own name and message.
 */
import { MAX_MESSAGE_LENGTH, MAX_NAME_LENGTH } from '../cards.ts'

export interface CardGreeting {
  name: string
  message?: string
}

export interface Greeting {
  /** Null for the generic greeting (no id, or an id that isn't in cards.json). */
  name: string | null
  /** "Merry Christmas, Alex" or "Merry Christmas". */
  title: string
  message: string
}

/** Tree seed for the page without a card id. */
export const DEFAULT_SEED = 'merry-christmas'
export const GENERIC_MESSAGE = 'Wishing you a warm, bright Christmas and a happy new year.'

/** A fetched card, checked. Anything unexpected counts as no card, so the page still works. */
export function parseCardGreeting(raw: unknown): CardGreeting | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { name, message } = raw as Record<string, unknown>
  if (typeof name !== 'string' || !name.trim() || name.length > MAX_NAME_LENGTH) return null
  const card: CardGreeting = { name: name.trim() }
  if (typeof message === 'string' && message.trim() && message.length <= MAX_MESSAGE_LENGTH)
    card.message = message.trim()
  return card
}

export function greetingFor(card: CardGreeting | null): Greeting {
  if (!card) return { name: null, title: 'Merry Christmas', message: GENERIC_MESSAGE }
  return { name: card.name, title: `Merry Christmas, ${card.name}`, message: card.message ?? GENERIC_MESSAGE }
}

/** Loads a card's greeting; null when it doesn't exist, the network fails or it takes too long. */
export async function fetchCard(id: string, timeoutMs = 3000): Promise<CardGreeting | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}cards/${encodeURIComponent(id)}.json`, {
      signal: AbortSignal.timeout?.(timeoutMs),
    })
    if (!res.ok) return null
    return parseCardGreeting(await res.json())
  } catch {
    return null
  }
}
