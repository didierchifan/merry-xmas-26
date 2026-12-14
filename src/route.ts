/** Characters allowed in a card id; shared with the cards.json parser so every printed id is routable. */
export const CARD_ID_SOURCE = '[A-Za-z0-9_-]{1,64}'

const CARD_PATH = new RegExp(`^/c/(${CARD_ID_SOURCE})/?$`)

/**
 * The card id in a `<base>c/:id` path, or null for any other path. `base` is the path the app is
 * served from, with a slash at each end (`import.meta.env.BASE_URL` in the app).
 */
export function cardIdFromPath(pathname: string, base = '/'): string | null {
  if (!pathname.startsWith(base)) return null
  return CARD_PATH.exec(pathname.slice(base.length - 1))?.[1] ?? null
}
