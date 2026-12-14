/**
 * Which card is in front of the camera. Every card has its own marker; once the same one has been
 * read IDENTITY_FRAMES times in a row, that is the card, and the tracker then looks for that marker
 * only (so another card in view can't take the tree over).
 *
 * Pure logic, so it can be tested without a camera.
 */
export const IDENTITY_FRAMES = 3

export class CardIdentity {
  /** The card's marker index (0 = card 01) once known. */
  index: number | null = null
  private candidate = -1
  private count = 0

  /**
   * Call with each detection's marker index (null when nothing was found, which doesn't break a
   * run). Returns the index on the call that settles it, otherwise null.
   */
  observe(markerIndex: number | null): number | null {
    if (this.index !== null || markerIndex === null) return null
    if (markerIndex === this.candidate) this.count++
    else {
      this.candidate = markerIndex
      this.count = 1
    }
    if (this.count < IDENTITY_FRAMES) return null
    this.index = markerIndex
    return markerIndex
  }
}
