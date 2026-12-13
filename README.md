# Merry Christmas AR

Printed cards with a QR code on the front and an AR marker on the back. Scanning the QR code opens
`/c/:id`. Lay the card on a table with its back facing up and a fir tree grows out of it.

Requires Node ≥ 22.18. Scripts are plain `.ts` files that Node runs with its built-in type stripping.

| Command                | What it does                                                    |
| ---------------------- | --------------------------------------------------------------- |
| `npm run dev`          | Dev server: `/`, `/c/:id` and `/debug.html`                     |
| `npm run dev:phone`    | Same over HTTPS on your Wi-Fi, with a QR code to the debug page |
| `npm run build`        | Typecheck, then build both pages into `dist/`                   |
| `npm run check`        | Typecheck, lint, Prettier check, tests                          |
| `npm run marker:check` | Validate `marker/marker.json` and write `marker/marker.svg`     |
| `npm run cards`        | Write the print files to `print/` from `cards.json`             |

## Printing

1. In `cards.json`, set `baseUrl` to where the app is deployed and add one entry per card (`id`,
   `name` and an optional `message`). Each QR code opens `<baseUrl>/c/<id>`.
2. Put the artwork in `art/` (see [art/README.md](art/README.md)). Placeholders are used until then.
3. Run `npm run cards`. It writes these files to `print/`:
   - `front-<id>.svg` (one per card) and `back.svg`: true-size faces with separate layers for the
     artwork, the QR code or marker, and the cut guide.
   - `cards-print.pdf`, for a print shop: card-size pages (85.6 × 54 mm plus 3 mm bleed) in the
     order front, back, front, back… The cut line is a `CutContour` spot colour on its own layer, and
     every page has its TrimBox set.
   - `cards-home-a4.pdf` (or `-letter`), for a home printer: cards tiled on the page, with backs
     mirrored for duplex printing (flip on the long edge).

**Print at 100% ("Actual size"), never "Fit to page".** The tracker assumes the black marker square is
exactly 40 mm. Each home sheet has a 100 mm bar you can check with a ruler.

## The marker

`marker/marker.json` is the design file: a 6×6 bit grid (`#` black, `.` white) inside a 1-cell
black border, 40 mm across, with a 5 mm white margin (one cell). `marker:check` refuses designs
that the tracker could misread. The main check is the rotation gap: how many bits differ between
the pattern and its own 90°, 180° and 270° rotations. The current pattern has a gap of 24/36, which
is the maximum for a 6×6 grid, so the tracker still gets the orientation right with up to 11
misread bits.

The marker code (`src/marker/design.ts`) is shared by the app, the print scripts and the tests.

## Testing tracking on a phone

1. Run `npm run dev:phone` with the phone on the same Wi-Fi as the computer, and scan the QR code
   it prints. The certificate is self-signed, so accept the warning (Safari: _Show Details → visit
   this website_; Chrome: _Advanced → Proceed_). Phones only give camera access to HTTPS pages. A
   Vercel preview deploy works too: open `/debug.html` there.
2. Tap **Use camera** and point the phone at the back of a printed card from 20–50 cm. The tree
   grows out of the card (see [The tree on the card](#the-tree-on-the-card)).
3. Tap the bar at the bottom to open the panel: tracking rate, detection time, distance, tilt and
   jitter, plus the controls below. Turn on **Debug overlay** and **Detected corners** (or open
   `/debug.html?debug=1`) to check the tracking itself: red dots mark the detected corners (the
   ringed one is the marker's top-left), the green square is the 40 mm marker drawn at the
   estimated pose, the yellow outline is the card, and the axes show x (red, printed right),
   y (green, printed top) and z (blue, out of the card).

**Calibrating the field of view.** The camera's field of view sets the focal length used for the
pose, the crop of the video shown on screen and the three.js camera, all from
`src/tracking/fov.ts`. A wrong value mostly shows up as a wrong distance. Hold the phone exactly
30 cm from the marker (measure it), then move the **FOV** slider until the distance reads 30 cm.
The value is saved in the browser for that phone. The default is 63°, measured on the long side of
the frame (vertical when the phone is upright).

The other controls are **Detection size** (the long side of the image the detector works on;
larger is more precise up close and slower), the One Euro smoothing sliders (_min cutoff_ lower =
steadier at rest, _beta_ higher = less lag when moving), _Smoothing off_ to see the raw pose, and
_Show candidate quads_ to see every shape the detector considered. The **Synthetic camera** button
(or `/debug.html?source=synthetic&autostart=1`) runs the whole pipeline on a rendered card with a
known pose, and the panel then also shows the error against that pose. Use it for desktop testing.

## The tree

Each card grows its own fir tree, generated from the card's id: the same id always gives the same
tree, and different ids give visibly different ones (height, number of whorls, width, droop,
ornament palette, garland or not). How much trees may vary is set by the tree style.

**Tree lab.** Run `npm run dev` and open `/debug.html?view=tree`.

- Click the tree for a new one; drag to orbit and scroll to zoom. Type a card id in the seed field to
  see that card's tree.
- The knobs change the style live. Most are ranges: each tree picks its own value inside them.
- **Save** writes the style to `src/tree/tree-style.json`, which the app uses, and keeps a list of
  your saves in the browser so you can click back to one.
- `?seed=<id>` opens a given card's tree; `?webgl=1` forces the WebGL 2 renderer that phones without
  WebGPU use.

The generator (`src/tree/generate.ts`) is a pure function of the seed and the style, tested for
determinism and for staying under 15,000 instances. One `grow` value from 0 to 1 drives the whole
growth in the shaders (`src/tree/treeView.ts`): trunk 0–20 %, branches 15–70 %, needles 25–80 %,
ornaments and garland 60–90 %, star 90–100 %. Wind and twinkle run all the time.

## The tree on the card

On `/debug.html` the tree stands on the marker centre (`TREE_ORIGIN_MM` in
`src/card/geometry.ts`), 12–15 cm tall, upright from the card. The scene lives in
`src/ar/arScene.ts`; the timing rules live in `src/ar/growth.ts`, with their tests next to it.

- The tree starts growing after the marker is seen in 5 frames in a row, and takes 5 s.
- An invisible card-sized box under the card hides everything below the surface, so the trunk
  pushes up through the card. A warm glow ring spreads on the card while it breaks through.
- A soft contact shadow under the crown sits the tree on the card. Snow falls around it.
- If the marker is lost, the tree stays for 0.5 s, then fades out. If the marker comes back within
  10 s, the tree comes back fully grown; after that, it grows again from the start.
- **Grow again** in the panel replays the growth.

The camera picture and the tree are drawn in the same frame from the same tracker result, so the
tree doesn't lag behind the card.

Debug page URL options, which can be combined:

| Option                          | Effect                                                                                               |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `?seed=<id>`                    | Shows that card's tree (default: the seed saved in the lab)                                          |
| `?debug=1`                      | Starts with the debug overlay and detected corners on                                                |
| `?source=synthetic&autostart=1` | Runs on the synthetic camera, no phone needed                                                        |
| `?dropouts=1`                   | With the synthetic camera: hides the marker 6–7.5 s out of every 12 s, to test hold, fade and resume |
| `?webgl=1`                      | Forces the WebGL 2 renderer                                                                          |

## Deploy

On Vercel, `vercel.json` rewrites `/c/:id` to `index.html`.
