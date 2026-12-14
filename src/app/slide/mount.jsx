/**
 * The greeting's Start as the portfolio's liquid-glass slide (src/vendor/liquid-glass). React and the
 * slide's Tailwind come in this chunk, which src/app/landing.ts loads in the background; the landing
 * mounts it while the greeting is on screen and unmounts it when the camera opens.
 */
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { GlassSlideToConfirm } from '../../vendor/liquid-glass/glass-slide-to-confirm'
import './slide.css'

/**
 * As on the portfolio's lock screen (its app/components/home/Unlock.jsx): the large slide with its
 * label centred. The fill is the page's Start colour (--cta in src/style.css).
 */
function Slide({ label, onConfirm }) {
  return (
    <GlassSlideToConfirm
      size="lg"
      centerLabel
      fillClassName="bg-[var(--cta)] text-[var(--cta-ink)]"
      onConfirm={onConfirm}
    >
      {label}
    </GlassSlideToConfirm>
  )
}

export function mountSlide(host, { label, onConfirm }) {
  const root = createRoot(host)
  const render = (text) => root.render(<Slide label={text} onConfirm={onConfirm} />)
  // Drawn at once, so the slide can take focus straight after.
  flushSync(() => render(label))
  return {
    setLabel: render,
    unmount: () => root.unmount(),
  }
}
