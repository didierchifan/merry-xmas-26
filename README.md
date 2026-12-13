# Merry Christmas AR

Printed cards with a QR code on the front and an AR marker on the back. Scanning the QR code opens
`/c/:id`. Lay the card on a table with its back facing up and a fir tree grows out of it.

Requires Node ≥ 22.18. Scripts are plain `.ts` files that Node runs with its built-in type stripping.

| Command                | What it does                                                      |
| ---------------------- | ----------------------------------------------------------------- |
| `npm run dev`          | Dev server: `/`, `/c/:id` and `/debug.html`                       |
| `npm run dev:phone`    | Same over HTTPS on your Wi-Fi, with a QR code to a card's page    |
| `npm run build`        | Typecheck, build both pages into `dist/`, check the size budget   |
| `npm run size`         | Size budget of the card page in `dist/` (gzipped)                 |
| `npm run check`        | Typecheck, lint, Prettier check, tests                            |
| `npm run marker:check` | Validate `marker/marker.json` and write `marker/marker.svg`       |
| `npm run cards`        | Write the print files to `print/` from `cards.json`               |
| `npm run designs`      | Write 30 gradient card fronts to `print/`, landscape and portrait |

## Printing

1. In `cards.json`, set `baseUrl` to where the app is deployed and add one entry per card (`id`,
   `name` and an optional `message`). Each QR code opens `<baseUrl>/c/<id>`, which greets the
   person by name and shows their message once the tree has grown.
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

### Gradient designs

`npm run designs` writes 30 card fronts, one per page with no bleed, in two layouts:

- `print/designs-landscape.pdf` (85.6 × 54 mm): "Merry Christmas!" on one line, the four steps
  bottom left with the card number (01–30, in a small circle) above them, and the QR code bottom
  right, in the same place as on the `npm run cards` fronts. The last step's baseline sits on the
  QR plate's bottom edge.
- `print/designs-portrait.pdf` (54 × 85.6 mm), without the steps: "Merry / Christmas!" on two lines
  at the top, the card number centred on the bottom margin, and the QR code centred between them,
  with equal space above and below it.

Each card has a different [Aura](https://auragradients.vercel.app) gradient, and its QR code opens
`baseUrl` from `cards.json`.

- Text is placed by the visible edges of the letters, not by line boxes. The headline is sized so
  that it fills the width between two 4 mm margins (the QR plate's inset from the cut), so its left
  and right padding is equal. Everything else stays inside the same 4 mm margins, and the portrait
  card number's circle sits on the bottom one.
- The gradients, in card order, are the `DESIGNS` list in `scripts/designs.ts`; the headline and
  steps are constants above it. The gradient definitions in `scripts/designs/gradients.ts` are
  copied unchanged from Aura (MIT).
- The gradients need CSS blur and blend modes, so the script drives a local Chrome. Chrome draws each
  gradient as Aura does full screen, and the PDF gets that image at 600 dpi under vector text and a
  vector QR code. Set `CHROME_PATH` to use another Chrome or Chromium.
- Fonts: [Henny Penny](https://fonts.google.com/specimen/Henny+Penny) for the headline and
  [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono) for the steps and number, both
  SIL Open Font License, kept in `scripts/designs/fonts/` with their licences.

## The marker

`marker/marker.json` is the design file: a 6×6 bit grid (`#` black, `.` white) inside a 1-cell
black border, 40 mm across, with a 5 mm white margin (one cell). `marker:check` refuses designs
that the tracker could misread. The main check is the rotation gap: how many bits differ between
the pattern and its own 90°, 180° and 270° rotations. The current pattern has a gap of 24/36, which
is the maximum for a 6×6 grid, so the tracker still gets the orientation right with up to 11
misread bits.

The marker code (`src/marker/design.ts`) is shared by the app, the print scripts and the tests.

## The card page

What someone sees after scanning their card:

1. **Greeting.** "Merry Christmas, Alex", three short steps (turn the card over, lay it flat in good
   light, tap Start) and a **Start** button. An id that isn't in `cards.json`, or no id at all,
   gets a plain "Merry Christmas" and still works, with a tree of its own.
2. **Camera.** Start opens the camera screen and asks for the camera. Hints at the bottom guide
   the search: "Flip your card and lay it on a table", then "Looking for the marker…", then, after
   8 s without finding it, tips on light, distance, framing and glare. If the card goes out of view
   once the tree is up: "Point your camera back at the card".
3. **Tree.** It grows out of the card. Then the card's message fades in; tapping the screen grows
   the tree again. The × button or the phone's back button closes the camera.

If the camera can't start, the greeting comes back with what happened and what to do. Camera
blocked (with the settings path for iPhone or Android), no camera, camera busy, a browser without
camera access or 3D (the button then copies the link to open in Safari or Chrome), or a failed
download. The screen stays awake while the camera is open.

Each card's name and message are published as `/cards/<id>.json`, and the page loads only its
own. So one card's link doesn't carry everyone else's names and messages in its code. Ids work
like passwords that are easy to guess, though, so don't put anything private in a message. The page
asks search engines not to index it.

The code is in `src/main.ts` and `src/app/`. The hint sequence, greetings and error messages are
plain functions with tests (`src/app/app.test.ts`). The 3D code loads in the background while the
greeting is on screen, so the first screen stays small.

## Testing on a phone

1. Run `npm run dev:phone` with the phone on the same Wi-Fi as the computer, and scan the QR code
   it prints. It opens the first card's page, as a printed card would. The debug page's address is
   printed under it. The certificate is self-signed, so accept the warning (Safari: _Show Details →
   visit this website_; Chrome: _Advanced → Proceed_). Phones only give camera access to HTTPS
   pages. A Vercel preview deploy works too.
2. On the debug page (`/debug.html`), tap **Use camera** and point the phone at the back of a
   printed card from 20–50 cm. The tree grows out of the card (see
   [The tree on the card](#the-tree-on-the-card)).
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

The tree stands on the marker centre (`TREE_ORIGIN_MM` in `src/card/geometry.ts`), 12–15 cm
tall, upright from the card. The scene lives in `src/ar/arScene.ts`; the timing rules live in
`src/ar/growth.ts`, with their tests next to it. `src/ar/session.ts` runs camera → tracker → tree
for both the card page and the debug page, so the debug page shows exactly what people get.

- The tree starts growing after the marker is seen in 5 frames in a row, and takes 5 s.
- An invisible card-sized box under the card hides everything below the surface, so the trunk
  pushes up through the card. A warm glow ring spreads on the card while it breaks through.
- A soft contact shadow under the crown sits the tree on the card. Snow falls around it.
- If the marker is lost, the tree stays for 0.5 s, then fades out. If the marker comes back within
  10 s, the tree comes back fully grown; after that, it grows again from the start.
- **Grow again** in the debug panel replays the growth (on the card page: tap the grown tree).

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
| `?quality=low`                  | Starts at the low quality that slow phones drop to                                                   |

## Performance

- **First screen.** The greeting needs about 9 KB (gzipped) of JS and CSS; three.js and the rest
  of the 3D code (about 255 KB) load in the background once it's on screen. `npm run build` fails
  if the first screen goes over 30 KB or the whole card page over 1 MB (`scripts/size-check.ts`).
  three.js is its own chunk, so it stays cached when the app changes.
- **No hitch when the tree starts.** While the greeting is on screen, the page builds the 3D scene
  and compiles its shaders (in short steps, so a tap is never kept waiting long). Start then only
  waits for the camera. A browser that can't show 3D is told so before Start is tapped.
- **Adaptive quality.** If the average frame time over 2 s goes above 22 ms (under ~45 fps), the
  page switches to pixel ratio 1, half the snow and no bloom, and stays there
  (`src/ar/quality.ts`). The debug page shows the frame time and the quality.
- **Detection at 15–30 Hz.** Frames are never detected more than 30 times a second. If detection
  itself can't keep 15 Hz, it works on a smaller image (720 → 600 → 480 px). A camera that is just
  slow, as in dim light, doesn't count (`src/tracking/detectionRate.ts`). Picking a size by hand in
  the debug panel turns this off.
- While there's no tree on screen, the 3D layer isn't drawn at all, which leaves more time and
  less heat for detection.

Measured in headless Chrome, with the production build emulating a mid-range phone (Slow 4G,
CPU slowed 4×, pixel ratio 3) and a recorded card as the camera:

- The greeting shows at 0.65 s; the scene is ready at 2.4 s.
- From Start to the grown tree: no long tasks, and every frame within 16.8 ms (60 fps).
- With frames forced over 22 ms, quality drops 2 s later.

## Deploy

On Vercel, `vercel.json` rewrites `/c/:id` to `index.html`.
