/**
 * What the camera screen tells the person while there's no tree yet. Pure, so the sequence can be
 * tested with plain numbers.
 *
 *   start          "Flip your card and lay it on a table"
 *   after 3.5 s    "Looking for the marker…"
 *   after 8 s      the same, plus a tip on light, distance or framing that changes every 4 s
 *   tree lost      "Point your camera back at the card"
 *
 * Once a tree has been seen, a new search skips the "flip your card" step.
 */
import type { GrowthPhase } from '../ar/growth.ts'

export interface Hint {
  title: string
  detail?: string
}

export const HINT_TIMING = {
  /** How long "Flip your card…" shows before "Looking for the marker…". */
  flipMs: 3500,
  /** Searching this long without finding the marker brings up the tips. */
  tipsAfterMs: 8000,
  /** Each tip shows this long. */
  tipMs: 4000,
}

export const TIPS = [
  'More light helps: turn on a lamp, and keep your shadow off the card.',
  'Hold your phone 20–50 cm above the card.',
  'Keep the whole black square on the screen.',
  'If the card shines, tilt your phone a little to lose the glare.',
]

export const STARTING_HINT: Hint = { title: 'Starting the camera…' }

export interface HintContext {
  phase: GrowthPhase
  /** Time since the current search began: tracking started, or a lost tree was forgotten. */
  searchingMs: number
  /** A tree has been on screen in this run, so the person already knows what to do. */
  hadTree: boolean
}

export function hintFor({ phase, searchingMs, hadTree }: HintContext): Hint | null {
  if (phase === 'growing' || phase === 'grown') return null
  if (phase === 'lost') return { title: 'Point your camera back at the card' }
  if (!hadTree && searchingMs < HINT_TIMING.flipMs)
    return { title: 'Flip your card and lay it on a table', detail: 'Black square facing up.' }
  if (searchingMs < HINT_TIMING.tipsAfterMs) return { title: 'Looking for the marker…' }
  const tip = Math.floor((searchingMs - HINT_TIMING.tipsAfterMs) / HINT_TIMING.tipMs) % TIPS.length
  return { title: 'Looking for the marker…', detail: TIPS[tip] }
}
