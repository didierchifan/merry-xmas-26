/**
 * The first screen after scanning a card: the greeting, how to set up the card, and Start.
 * Kept free of three.js so it shows quickly; the 3D code loads in the background.
 */
import { cardDemoHtml } from './cardDemo.ts'
import type { Greeting } from './greeting.ts'
import type { ProblemCopy } from './problems.ts'
import type { SlideToStart } from './slide/mount.jsx'

type SlideModule = typeof import('./slide/mount.jsx')

const ALERT_ICON =
  '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 5.5v5.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><circle cx="10" cy="14.25" r="1.1" fill="currentColor"/></svg>'

/**
 * The slide that stands in for Start (src/app/slide): React and its glass come in their own chunk,
 * fetched as the page loads so it is usually here by the time the greeting shows. Until then, or if
 * it can't load, the plain button does the same.
 */
const slideModule = import('./slide/mount.jsx').catch(() => null)

/** Long enough to see the track draw in and the check appear before the camera screen takes over. */
const CONFIRMED_MS = 600

export interface Landing {
  el: HTMLElement
  /**
   * Start, Try again or Copy link: what main.ts listens to. The slide stands in for it for Start and
   * Try again, and clicks it once slid.
   */
  button: HTMLButtonElement
  /** "Starting…" on the button while the camera opens. */
  setBusy(busy: boolean): void
  /** Show what went wrong (and switch the button to its fix), or clear it. */
  showProblem(problem: ProblemCopy | null): void
  /** Focus Start: the slide, or the button when it shows. */
  focus(): void
  /** What the button does now. */
  readonly action: 'start' | 'retry' | 'copy-link'
}

export function createLanding(greeting: Greeting): Landing {
  const el = document.createElement('section')
  el.className = 'landing'
  el.innerHTML = `
    <div class="landing-bg" aria-hidden="true"><div class="bg-band"></div><div class="bg-sheen"></div><div class="bg-glow"></div></div>
    <header class="landing-head">
      <h1></h1>
      <p class="lede">There’s a little tree waiting in your card.</p>
    </header>
    <div class="card-art" role="img" aria-label="Your card: turn it over so the black square is on top, then point your phone at it.">${cardDemoHtml()}</div>
    <div class="landing-foot">
      <ol class="steps">
        <li>Turn your card over, so the black square is on top.</li>
        <li>Lay it flat on a table, somewhere with good light.</li>
        <li>Slide to start and point your phone at the card.</li>
      </ol>
      <div class="landing-actions">
        <div class="problem" role="alert" hidden>${ALERT_ICON}<div><strong></strong><p></p></div></div>
        <button type="button" class="button">Start</button>
        <div class="slide-to-start dark" hidden></div>
      </div>
    </div>`
  const q = <T extends Element>(sel: string) => el.querySelector(sel) as T
  // One word a line, like the card's front: "Merry / Christmas!", or "Merry / Christmas, / <name>".
  const line = (text: string, className?: string) => {
    const span = document.createElement('span')
    span.textContent = text
    if (className) span.className = className
    return span
  }
  const lines = greeting.name
    ? [line('Merry'), line('Christmas,'), line(greeting.name, 'name')]
    : [line('Merry'), line('Christmas!')]
  // Spaces between the lines, so the heading reads as words when it's read out.
  q('h1').append(...lines.flatMap((l, i) => (i ? [' ', l] : [l])))
  const button = q<HTMLButtonElement>('.button')
  const problemEl = q<HTMLDivElement>('.problem')
  let action: Landing['action'] = 'start'
  const label = () => (action === 'start' ? 'Start' : action === 'retry' ? 'Try again' : 'Copy link')

  const slideHost = q<HTMLDivElement>('.slide-to-start')
  let slideMod: SlideModule | null = null
  let slide: SlideToStart | null = null
  const slideLabel = () => (action === 'retry' ? 'Slide to try again' : 'Slide to start')
  const confirmed = () => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    setTimeout(() => !el.hidden && button.click(), reduced ? 0 : CONFIRMED_MS)
  }
  // The slide is on screen only with the greeting, and only for Start and Try again (Copy link stays
  // a button). Unmounted, it stops its animation and lets go of its glass: nothing of it runs while
  // the camera screen is open.
  const syncSlide = () => {
    if (slideMod && !el.hidden && action !== 'copy-link') {
      if (slide) slide.setLabel(slideLabel())
      else slide = slideMod.mountSlide(slideHost, { label: slideLabel(), onConfirm: confirmed })
    } else {
      slide?.unmount()
      slide = null
    }
    slideHost.hidden = !slide
    button.hidden = !!slide
  }
  // main.ts hides the greeting when the camera opens and shows it again when it closes.
  new MutationObserver(syncSlide).observe(el, { attributes: true, attributeFilter: ['hidden'] })
  void slideModule.then((mod) => {
    slideMod = mod
    syncSlide()
  })

  return {
    el,
    button,
    get action() {
      return action
    },
    setBusy(busy) {
      button.disabled = busy
      button.setAttribute('aria-busy', String(busy))
      button.textContent = busy ? 'Starting…' : label()
    },
    showProblem(problem) {
      problemEl.hidden = !problem
      action = problem ? problem.action : 'start'
      if (problem) {
        problemEl.querySelector('strong')!.textContent = problem.title
        problemEl.querySelector('p')!.textContent = problem.body
      }
      button.textContent = label()
      syncSlide()
    },
    focus() {
      // The greeting may have just been shown again: put the slide back before choosing.
      syncSlide()
      const target = slide ? slideHost.querySelector<HTMLElement>('[role="slider"]') : button
      target?.focus({ preventScroll: true })
    },
  }
}
