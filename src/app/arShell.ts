/**
 * The camera screen's elements: camera stage, close button, hint and the "Tap to grow again" button.
 * No three.js here, so the screen can open (and ask for the camera) before the 3D code arrives.
 */
import type { Greeting } from './greeting.ts'
import type { Hint } from './hints.ts'

const CLOSE_ICON =
  '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
const AGAIN_ICON =
  '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9M14.5 2.75v3.6h-3.6" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>'

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export interface ARShell {
  el: HTMLElement
  stage: HTMLDivElement
  video: HTMLVideoElement
  bg: HTMLCanvasElement
  gl: HTMLCanvasElement
  close: HTMLButtonElement
  setHint(hint: Hint | null): void
  showMessage(shown: boolean): void
  /** The message's greeting, once the card has said whose it is. */
  setGreeting(greeting: Greeting): void
}

export function createARShell(greeting: Greeting): ARShell {
  const el = document.createElement('section')
  el.className = 'ar'
  el.hidden = true
  el.setAttribute('aria-label', 'Camera')
  el.innerHTML = `
    <div class="ar-stage">
      <video playsinline muted></video>
      <canvas class="ar-bg"></canvas>
      <canvas class="ar-gl"></canvas>
    </div>
    <button type="button" class="ar-close" aria-label="Close camera">${CLOSE_ICON}</button>
    <div class="ar-bottom">
      <div class="hint" role="status" aria-live="polite" data-empty>
        <p class="hint-title"></p>
        <p class="hint-detail"></p>
      </div>
      <div class="message" inert>
        <h2 class="sr-only message-title"></h2>
        <p class="sr-only message-text"></p>
        <button type="button" class="again">${AGAIN_ICON}<span>Tap to grow again</span></button>
      </div>
    </div>`
  const q = <T extends Element>(sel: string) => el.querySelector(sel) as T
  // The tree writes the greeting in 3D, which a screen reader can't read: it gets these words.
  const setGreeting = (g: Greeting) => {
    q('.message-title').textContent = g.title
    q('.message-text').textContent = g.message
  }
  setGreeting(greeting)

  const hintEl = q<HTMLDivElement>('.hint')
  const hintTitle = q<HTMLParagraphElement>('.hint-title')
  const hintDetail = q<HTMLParagraphElement>('.hint-detail')
  const message = q<HTMLDivElement>('.message')
  let hintKey = ''
  let messageShown = false

  return {
    el,
    stage: q('.ar-stage'),
    video: q('video'),
    bg: q('.ar-bg'),
    gl: q('.ar-gl'),
    close: q('.ar-close'),
    setHint(hint) {
      const key = hint ? `${hint.title}\n${hint.detail ?? ''}` : ''
      if (key === hintKey) return
      const wasEmpty = !hintKey
      hintKey = key
      if (!hint) {
        hintEl.toggleAttribute('data-empty', true)
        return
      }
      hintTitle.textContent = hint.title
      hintDetail.textContent = hint.detail ?? ''
      hintDetail.hidden = !hint.detail
      hintEl.toggleAttribute('data-empty', false)
      // A new line of text: let it arrive instead of snapping in place.
      if (!wasEmpty)
        hintEl.animate(
          reducedMotion()
            ? [{ opacity: 0.4 }, { opacity: 1 }]
            : [
                { opacity: 0.4, transform: 'translateY(4px)' },
                { opacity: 1, transform: 'none' },
              ],
          { duration: 240, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
        )
    },
    setGreeting,
    showMessage(shown) {
      if (shown === messageShown) return
      messageShown = shown
      message.classList.toggle('shown', shown)
      message.inert = !shown
    },
  }
}
