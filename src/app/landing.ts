/**
 * The first screen after scanning a card: the greeting, how to set up the card, and Start.
 * Kept free of three.js so it shows quickly; the 3D code loads in the background.
 */
import rawDesign from '../../marker/marker.json'
import { CARD_CORNER_RADIUS_MM, CARD_HEIGHT_MM, CARD_WIDTH_MM } from '../card/geometry.ts'
import { markerSvgGroup, parseMarkerDesign } from '../marker/design.ts'
import type { Greeting } from './greeting.ts'
import type { ProblemCopy } from './problems.ts'

const design = parseMarkerDesign(rawDesign)

/** The back of the card, marker in the middle, drawn from the same numbers as the print files. */
function cardBackSvg(): string {
  const w = CARD_WIDTH_MM
  const h = CARD_HEIGHT_MM
  const f = design.footprintMm
  return (
    `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="The back of your card: a black square in the middle">` +
    `<rect width="${w}" height="${h}" rx="${CARD_CORNER_RADIUS_MM}" fill="#efe8da"/>` +
    markerSvgGroup(design, (w - f) / 2, (h - f) / 2) +
    `</svg>`
  )
}

const ALERT_ICON =
  '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 5.5v5.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><circle cx="10" cy="14.25" r="1.1" fill="currentColor"/></svg>'

export interface Landing {
  el: HTMLElement
  button: HTMLButtonElement
  /** "Starting…" on the button while the camera opens. */
  setBusy(busy: boolean): void
  /** Show what went wrong (and switch the button to its fix), or clear it. */
  showProblem(problem: ProblemCopy | null): void
  /** What the button does now. */
  readonly action: 'start' | 'retry' | 'copy-link'
}

export function createLanding(greeting: Greeting): Landing {
  const el = document.createElement('section')
  el.className = 'landing'
  el.innerHTML = `
    <header class="landing-head">
      <h1><span class="hello"></span><span class="name"></span></h1>
      <p class="lede">There’s a little tree waiting in your card.</p>
    </header>
    <div class="card-art">${cardBackSvg()}</div>
    <ol class="steps">
      <li>Turn your card over, so the black square is on top.</li>
      <li>Lay it flat on a table, somewhere with good light.</li>
      <li>Tap Start and point your phone at the card.</li>
    </ol>
    <div class="landing-actions">
      <div class="problem" role="alert" hidden>${ALERT_ICON}<div><strong></strong><p></p></div></div>
      <button type="button" class="button">Start</button>
      <p class="note">The camera picture stays on this phone. Nothing is recorded or sent.</p>
    </div>`
  const q = <T extends Element>(sel: string) => el.querySelector(sel) as T
  if (greeting.name) {
    q('.hello').textContent = 'Merry Christmas,'
    q('.name').textContent = greeting.name
  } else {
    q('.hello').textContent = 'Merry Christmas'
    q('.name').remove()
  }
  const button = q<HTMLButtonElement>('.button')
  const problemEl = q<HTMLDivElement>('.problem')
  let action: Landing['action'] = 'start'
  const label = () => (action === 'start' ? 'Start' : action === 'retry' ? 'Try again' : 'Copy link')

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
    },
  }
}
