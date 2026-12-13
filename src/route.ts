/** Characters allowed in a card id; shared with the cards.json parser so every printed id is routable. */
export const CARD_ID_SOURCE = '[A-Za-z0-9_-]{1,64}'

const CARD_PATH = new RegExp(`^/c/(${CARD_ID_SOURCE})/?$`)

/** The card id in a `/c/:id` path, or null for any other path. */
export function cardIdFromPath(pathname: string): string | null {
  return CARD_PATH.exec(pathname)?.[1] ?? null
}
