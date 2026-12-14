/**
 * Tailwind for the greeting's slide only (src/vendor/liquid-glass, mounted by src/app/slide), which
 * is written in Tailwind 3.4 utilities as in the portfolio it comes from. The rest of the page is
 * plain CSS (src/style.css) and must not change because of it.
 * @type {import('tailwindcss').Config}
 */
export default {
  content: ['./src/vendor/liquid-glass/**/*.{js,jsx}', './src/app/slide/**/*.jsx'],
  // As in the portfolio: `dark:` applies under a `.dark` class, which the slide's host carries.
  darkMode: 'selector',
  // Its utilities apply only inside the slide's host…
  important: '.slide-to-start',
  // …and nothing resets the page's own elements.
  corePlugins: { preflight: false },
}
