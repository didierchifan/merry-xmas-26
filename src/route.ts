const CARD_PATH = /^\/c\/([A-Za-z0-9_-]{1,64})\/?$/

/** The card id in a `/c/:id` path, or null for any other path. */
export function cardIdFromPath(pathname: string): string | null {
  return CARD_PATH.exec(pathname)?.[1] ?? null
}
