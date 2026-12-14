/** Types for mount.jsx. */
export interface SlideToStart {
  /** The instruction written in the track: "Slide to start". */
  setLabel(label: string): void
  /** Takes the slide out, with its animation, observers and glass. */
  unmount(): void
}

/**
 * Mounts the slide in `host`. `onConfirm` runs once the thumb reaches the end; the slide stays
 * confirmed (its check showing) until it is unmounted.
 */
export function mountSlide(
  host: HTMLElement,
  options: { label: string; onConfirm: () => unknown },
): SlideToStart
