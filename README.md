# Merry X-mas AR

Printed cards with a QR code on the front and an AR marker on the back. Scanning the QR code opens
the app. Lay the card on a table with its back facing up and a fir tree grows out of it, with
"Merry X-mas!" and the person's name in gold 3D letters at its foot. Every card has its own
marker, so the app knows whose card it is from the marker alone.

Requires Node ≥ 22.18. Scripts are plain `.ts` files that Node runs with its built-in type stripping.

| Command                 | What it does                                                          |
| ----------------------- | --------------------------------------------------------------------- |
| `npm run dev`           | Dev server: `/`, `/c/:id` and `/debug.html`                           |
| `npm run dev:phone`     | Same over HTTPS on your Wi-Fi, with a QR code to a card's page        |
| `npm run build`         | Typecheck, build both pages into `dist/`, check the size budget       |
| `npm run size`          | Size budget of the card page in `dist/` (gzipped)                     |
| `npm run check`         | Typecheck, lint, Prettier check, tests                                |
| `npm run marker:check`  | Validate the card markers and write them to `marker/` as SVG          |
| `npm run cards`         | Write the print files to `print/` from `cards.json`                   |
| `npm run designs`       | Write the final card, its A4 print sheets and the designs to `print/` |
| `npm run greeting-font` | Rebuild the 3D greeting's letters from the font, for new names        |

## Printing

1. In `cards.json`, set `baseUrl` to where the app is deployed and add one entry per card (`id`,
   `name` and an optional `message`). A card's `id` is its number, `"01"` to `"68"`: the number
   printed on its back and the number of its marker. Each QR code opens `<baseUrl>/c/<id>`, which
   greets the person by name and shows their message once the tree has grown. Optionally,
   `printGroups` starts a group of cards on a new A4 print sheet (`npm run designs`), under a title:
   `[{ "from": "33", "title": "VIVA CREDIT" }]` puts card 33 and the ones after it on their own
   sheets headed "VIVA CREDIT".
2. Put the artwork in `art/` (see [art/README.md](art/README.md)). Placeholders are used until then.
3. Run `npm run cards`. It writes these files to `print/`:
   - `front-<id>.svg` and `back-<id>.svg` (one each per card, the back with the card's own
     marker): true-size faces with separate layers for the artwork, the QR code or marker, and the
     cut guide.
   - `cards-print.pdf`, for a print shop: card-size pages (54 × 85.6 mm plus 3 mm bleed) in the
     order front, back, front, back… The cut line is a `CutContour` spot colour on its own layer, and
     every page has its TrimBox set.
   - `cards-home-a4.pdf` (or `-letter`), for a home printer: cards tiled on the page, with backs
     mirrored for duplex printing (flip on the long edge).

**Print at 100% ("Actual size"), never "Fit to page".** The tracker assumes the black marker square is
exactly 36 mm. Each home sheet has a 100 mm bar you can check with a ruler.

### Gradient designs

`npm run designs` writes the final card on design 21's gradient (Aura's "Refract"; `FINAL_GRADIENT`
in `scripts/designs.ts` sets it), one face per page at card size with no bleed:

- `print/designs-final.pdf`, **the front**, the same on every card: "Merry / X-mas!" and the QR
  code, in the portrait layout below without the card number, the QR plate as far from the bottom
  edge as from the sides.
- `print/designs-final-back.pdf`, **the backs**, one per card in `cards.json` (68, 01–68): the
  card's own AR marker on a white plate in the middle, and its number in a circle at the bottom, on
  the 4 mm margin. The plate is the markers' footprint from `marker/marker.json` (the 36 mm black
  square plus its 4.5 mm white margin, so 45 mm square), which the tracker needs to find the square
  against the gradient.

It lays the same cards out to print on both sides of A4 and cut out on a plotter-cutter:

- `print/designs-final-a4.pdf`: for each sheet, a page of fronts, then a page of their backs. A
  sheet holds 6 cards, 2 across and 3 down. The backs are mirrored left to right, so printing on
  both sides with **flip on long edge** puts each one behind its own front. Each group in
  `printGroups` starts a new sheet with its title in the header: now 01–30, 31–32, then "VIVA
  CREDIT" 33–62 and 63–68, so 12 sheets.
- `print/designs-final-a4-cut.svg`: the cut lines of a sheet's fronts, the same on every sheet. Each
  card's outline is 54 × 85.6 mm with 3.18 mm round corners, like a bank card, drawn as a magenta
  hairline on an A4 page in a group named `CutContour`. Load it into the cutter's software, lined
  up with the fronts page.

Room for the cutter:

- Every face has 3 mm bleed: its gradient carries on past the cut, mirrored from the card's own
  edge. A cut a little off the line, or a back printed a little off its front, leaves no white
  edge.
- The cards are 6 mm apart (two bleeds), 48 mm from the left and right edges of the paper and
  14.1 mm from the top and bottom. The page's corners and long sides stay blank for the cutter's
  registration marks and pinch rollers. The only other print is a two-line header at the top
  centre, away from the corners.
- The PDF has no registration or crop marks, because each cutter reads its own. Add them in the
  cutter's software when you print the fronts, or let the print shop add theirs.

**Print at 100% ("Actual size").** Each black square on the backs must measure 36 mm.

It also writes the 30 designs the final one was chosen from, in two layouts:

- `print/designs-landscape.pdf` (85.6 × 54 mm): "Merry X-mas!" on one line, the four steps
  bottom left with the card number (01–30, in a small circle) above them, and the QR code bottom
  right, 4 mm from the edges. The last step's baseline sits on the QR plate's bottom edge.
- `print/designs-portrait.pdf` (54 × 85.6 mm), without the steps: the card number centred on the
  bottom margin, the QR code the same 4 mm above it, and "Merry / X-mas!" on two lines, centred
  between the QR code and the top of the card.

Each design has a different [Aura](https://auragradients.vercel.app) gradient. Every QR code opens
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
  [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono) for the steps, the numbers
  and the print sheets' headers, both SIL Open Font License, kept in `scripts/designs/fonts/` with their
  licences.

## The markers

`marker/marker.json` holds one marker per card, in card order: the first is card 01's. Each is a
6×6 bit grid (`#` black, `.` white) inside a 1-cell black border, 36 mm across, with a 4.5 mm
white margin (one cell). They share that layout and differ only in their bits. 36 mm (rather than 40) was chosen to fit 30 stickers on an A4 page, before the markers moved onto the printed backs.

`marker:check` refuses markers the tracker could misread, and writes each one at true size to
`marker/markers/<NN>.svg`, plus card 01's as `marker/marker.svg` for testing on a screen. It
checks two gaps, counted in bits that differ:

- **Rotation gap:** between a marker and its own 90°, 180° and 270° rotations, so the tracker
  gets the card's orientation right. At least 14 of 36 for every marker; card 01's is 24.
- **Gap between cards:** between any two markers, whichever way round either lies, so one card is
  never read as another. At least 14 among 01–67. The set was full by then, so 68 is 13 from its
  nearest.

The detector accepts a reading with up to 3 misread bits, so neither gap can be closed by a misread.
The app reads which marker it sees. After 3 readings of the same one, it knows the card and from
then on looks for that marker only (`src/ar/cardIdentity.ts`).

The marker code (`src/marker/design.ts`) is shared by the app, the print scripts and the tests.

## The card page

What someone sees after scanning their card:

1. **Greeting.** "Merry X-mas, Alex", three short steps (turn the card over, lay it flat in good
   light, tap Start) and a **Start** button. An id that isn't in `cards.json`, or no id at all,
   gets a plain "Merry X-mas!" and still works, with a tree of its own. The final cards' QR
   codes all open the app without an id: the marker on the back then says whose card it is, and
   the name arrives once the camera has seen it.
2. **Camera.** Start opens the camera screen and asks for the camera. Hints at the bottom guide
   the search: "Flip your card and lay it on a table", then "Looking for the marker…", then, after
   8 s without finding it, tips on light, distance, framing and glare. If the card goes out of view
   once the tree is up: "Point your camera back at the card".
3. **Tree.** It grows out of the card. As the star lands, "Merry X-mas!" and the name pop up
   letter by letter in gold 3D at its foot. Then the card's message fades in; tapping the screen
   grows the tree again. The × button or the phone's back button closes the camera.

If the camera can't start, the greeting comes back with what happened and what to do. Camera
blocked (with the settings path for iPhone or Android), no camera, camera busy, a browser without
camera access or 3D (the button then copies the link to open in Safari or Chrome), or a failed
download. The screen stays awake while the camera is open.

Each card's name and message are published as `/cards/<id>.json`, and the page loads only its
own (by the link's id, or by the number of the marker it sees). So one card's link doesn't carry everyone else's names and messages in its code. Ids work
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
   ringed one is the marker's top-left), the green square is the 36 mm marker drawn at the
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
- **The greeting** (`src/ar/greetingText.ts`): "Merry X-mas!" and the name in gold 3D letters,
  in Henny Penny like the printed headline. They stand at the foot of the tree on the phone's side,
  just clear of the lowest branches, and turn to face the phone. On screen they sit under the tree
  like a caption, so they stay in view even when the tree fills the screen. The letters pop in one
  by one from 92% growth (as the star lands), with a pause before the name. A slow wave then runs
  along them, and they fade and start over with the tree. With reduced motion they just grow in.
- The letters come from `src/ar/greeting-font.json`, built by `npm run greeting-font` from the
  font file: A–Z, a–z, â î ă and every character of the names in `cards.json` (a test fails if a
  name has one that's missing). Henny Penny has no ă, so the script adds a breve over a and A,
  placed like the font's own circumflex. It has no ț either, so the script puts the font's own
  comma, a little smaller, under the t. (Names with ș, Ș or Ț still need adding the same way.)

The camera picture and the tree are drawn in the same frame from the same tracker result, so the
tree doesn't lag behind the card.

Debug page URL options, which can be combined:

| Option                          | Effect                                                                                               |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `?seed=<id>`                    | Shows that card's tree (default: the seed saved in the lab)                                          |
| `?name=<name>`                  | Puts that name in the 3D greeting (default: the name of the card whose marker is in view)            |
| `?debug=1`                      | Starts with the debug overlay and detected corners on                                                |
| `?source=synthetic&autostart=1` | Runs on the synthetic camera, no phone needed                                                        |
| `?dropouts=1`                   | With the synthetic camera: hides the marker 6–7.5 s out of every 12 s, to test hold, fade and resume |
| `?webgl=1`                      | Forces the WebGL 2 renderer                                                                          |
| `?quality=low`                  | Starts at the low quality that slow phones drop to                                                   |

## Performance

- **First screen.** The greeting needs about 12 KB (gzipped) of JS and CSS; three.js and the rest
  of the 3D code (about 310 KB, of which the greeting's letters are about 48 KB) load in the
  background once it's on screen. `npm run build` fails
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

The app is served from https://didierchifan.com/merry-x-mas: its own Vercel project, which the
site at didierchifan.com proxies with a rewrite of `/merry-x-mas/:path*`.

- The path comes from `baseUrl` in `cards.json`: the build uses it as Vite's `base`, so every URL
  the app loads starts with `/merry-x-mas/`, and the dev server runs there too.
- `vercel.json` repeats the path: `/merry-x-mas/c/:id` goes to `index.html`, and anything else
  under `/merry-x-mas/` is served from the build's root. A test fails if the two disagree.
- To move the app, change `baseUrl` and `vercel.json`, then reprint: the QR codes encode the path.
