# Merry Christmas AR

Printed cards with a QR code on the front and an AR marker on the back. Scanning the QR code opens
`/c/:id`. Lay the card on a table with its back facing up and a fir tree grows out of it.

Requires Node ≥ 22.18. Scripts are plain `.ts` files that Node runs with its built-in type stripping.

| Command                | What it does                                                |
| ---------------------- | ----------------------------------------------------------- |
| `npm run dev`          | Dev server: `/`, `/c/:id` and `/debug.html`                 |
| `npm run build`        | Typecheck, then build both pages into `dist/`               |
| `npm run check`        | Typecheck, lint, Prettier check, tests                      |
| `npm run marker:check` | Validate `marker/marker.json` and write `marker/marker.svg` |

## The marker

`marker/marker.json` is the design file: a 6×6 bit grid (`#` black, `.` white) inside a 1-cell
black border, 40 mm across, with a 5 mm white margin (one cell). `marker:check` refuses designs
that the tracker could misread. The main check is the rotation gap: how many bits differ between
the pattern and its own 90°, 180° and 270° rotations. The current pattern has a gap of 24/36, which
is the maximum for a 6×6 grid, so the tracker still gets the orientation right with up to 11
misread bits.

The marker code (`src/marker/design.ts`) is shared by the app, the print scripts and the tests. Field of
view defaults live in `src/tracking/fov.ts`.

## Deploy

On Vercel, `vercel.json` rewrites `/c/:id` to `index.html`.
