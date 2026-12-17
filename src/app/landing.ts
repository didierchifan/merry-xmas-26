/**
 * The first screen after scanning a card: the greeting, how to set up the card, and Start.
 * Kept free of three.js so it shows quickly; the 3D code loads in the background.
 */
import { cardDemoHtml } from './cardDemo.ts'
import type { Greeting } from './greeting.ts'
import type { ProblemCopy } from './problems.ts'

const ALERT_ICON =
  '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 5.5v5.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><circle cx="10" cy="14.25" r="1.1" fill="currentColor"/></svg>'

export interface Landing {
  el: HTMLElement
  /** Start, Try again or Copy link: what main.ts listens to. */
  button: HTMLButtonElement
  /** "Starting…" on the button while the camera opens. */
  setBusy(busy: boolean): void
  /** Show what went wrong (and switch the button to its fix), or clear it. */
  showProblem(problem: ProblemCopy | null): void
  /** Focus the button. */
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
        <li>Tap Start and point your phone at the card.</li>
      </ol>
      <div class="landing-actions">
        <div class="problem" role="alert" hidden>${ALERT_ICON}<div><strong></strong><p></p></div></div>
        <button type="button" class="button">Start</button>
      </div>
    </div>`
  const q = <T extends Element>(sel: string) => el.querySelector(sel) as T
  // One word a line, like the card's front: "Merry / X-mas!", or "Merry / X-mas, / <name>".
  const line = (text: string, className?: string) => {
    const span = document.createElement('span')
    span.textContent = text
    if (className) span.className = className
    return span
  }
  const lines = greeting.name
    ? [line('Merry'), line('X-mas,'), line(greeting.name, 'name')]
    : [line('Merry'), line('X-mas!')]
  // Spaces between the lines, so the heading reads as words when it's read out.
  q('h1').append(...lines.flatMap((l, i) => (i ? [' ', l] : [l])))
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
    focus() {
      button.focus({ preventScroll: true })
    },
  }
}
