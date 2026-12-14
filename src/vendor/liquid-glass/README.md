# liquid-glass

The greeting's slide to start: LiquidGlass's Slide to Confirm (https://liquidglass.onemorethink.dev,
source https://github.com/bilalgursen/liquid-glass, MIT, see LICENSE), as Didier's portfolio uses it on
its lock screen.

The four files are copied unchanged from didierchifan/3d-portfolio, branch `portfolio-update`
(commit a441a8a), `app/components/liquid-glass/`. That copy's README lists how it differs from
upstream (converted from TypeScript; a deeper bend around the held thumb; `centerLabel`). Don't edit
them here: copy them again from the portfolio, so the two stay the same. They are left out of ESLint
and Prettier for that reason.

What this project adds around them:

- `src/app/slide/`: mounts the slide in place of the Start button (React 18, as in the portfolio),
  with the Tailwind 3.4 utilities it is written in (`tailwind.config.js`, `postcss.config.js`).
- The utilities only apply inside `.slide-to-start` (Tailwind's `important` selector), and Preflight is
  off, so they can't restyle the rest of the page. `dark:` applies under `.dark`, which the slide's
  host carries.
- It is loaded after the first screen and only lives while the greeting is on screen: unmounted when
  the camera opens, so it draws nothing during the AR.
