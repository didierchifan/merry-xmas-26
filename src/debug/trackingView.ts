/**
 * Tracking debug view: camera (or synthetic camera) → detector worker → pose → tree on the card,
 * with stats, calibration and overlays. The AR loop itself is the app's (src/ar/session.ts).
 *
 * URL options: ?source=synthetic  ?autostart=1  ?dropouts=1 (synthetic: hide the card for 1.5 s
 * every 12 s)  ?seed=<card id>  ?debug=1 (overlay + corners on)  ?webgl=1 (force WebGL 2)
 * ?quality=low (start at the low quality slow phones drop to)
 */
import rawDesign from '../../marker/marker.json'
import type { GrowthState } from '../ar/growth.ts'
import { ARSession } from '../ar/session.ts'
import { fetchCard } from '../app/greeting.ts'
import { markerNumber, parseMarkerSet } from '../marker/design.ts'
import { CameraError, openCamera, stopStream } from '../tracking/camera.ts'
import { FOV_RANGE_DEG, loadFov, saveFov, type CameraModel } from '../tracking/fov.ts'
import { rotationAngle, type Vec3 } from '../tracking/math.ts'
import { DEFAULT_FILTERS, type FilterSettings } from '../tracking/poseTracker.ts'
import { SyntheticSource, VideoSource, type FrameSource } from '../tracking/sources.ts'
import type { TrackerFrame } from '../tracking/tracker.ts'
import { SAVED_PREVIEW_SEED, TREE_STYLE } from '../tree/style.ts'

/** The synthetic source draws card 01's marker; they all share one size. */
const design = parseMarkerSet(rawDesign).markers[0]
const MARKER_M = design.sizeMm / 1000
const params = new URLSearchParams(location.search)
const debugOn = params.has('debug')
const seed = params.get('seed') ?? SAVED_PREVIEW_SEED

const root = document.querySelector<HTMLElement>('#debug')!
root.innerHTML = `
  <div class="stage" id="stage">
    <video id="video" playsinline muted></video>
    <canvas id="bg"></canvas>
    <canvas id="gl"></canvas>
  </div>
  <div class="start" id="start">
    <h1>Tracking debug</h1>
    <p>Lay the printed card back-up on a table and point the camera at it from 20–50 cm. A tree grows
      out of it once the marker has been seen for a moment.</p>
    <div class="row">
      <button type="button" id="use-camera">Use camera</button>
      <button type="button" id="use-synthetic" class="secondary">Synthetic camera</button>
    </div>
    <p><a href="?view=tree">Tree lab →</a></p>
    <p class="error" id="error" role="alert"></p>
  </div>
  <details class="hud" id="hud" hidden>
    <summary><span id="status">Starting…</span></summary>
    <div class="stats" id="stats"></div>
    <fieldset>
      <legend>Tree “${seed.replace(/[<>&"]/g, '')}”</legend>
      <div class="row"><button type="button" id="regrow" class="secondary">Grow again</button></div>
      <label class="toggle"><input type="checkbox" id="show-tree" checked /> Tree</label>
      <label class="toggle"><input type="checkbox" id="bloom" checked /> Bloom</label>
      <label class="toggle"><input type="checkbox" id="show-debug" ${debugOn ? 'checked' : ''} /> Debug overlay (axes, marker square, card outline)</label>
      <label class="toggle"><input type="checkbox" id="show-corners" ${debugOn ? 'checked' : ''} /> Detected corners</label>
    </fieldset>
    <label class="control">
      <span>FOV (long side) <output id="fov-out"></output></span>
      <input type="range" id="fov" min="${FOV_RANGE_DEG.min}" max="${FOV_RANGE_DEG.max}" step="0.5" />
    </label>
    <p class="hint">Calibrate: hold the phone 30 cm from the card (measure it) and move the slider until the distance reads 30 cm. With the debug overlay on, the yellow outline should then hug the card's edges at any angle.</p>
    <label class="control">
      <span>Detection size</span>
      <select id="det-size">
        <option value="480">480 px</option>
        <option value="600">600 px</option>
        <option value="720">720 px</option>
        <option value="960">960 px</option>
        <option value="1280">1280 px</option>
      </select>
    </label>
    <fieldset>
      <legend>Smoothing (One Euro)</legend>
      <label class="control"><span>Rotation min cutoff <output id="rmin-out"></output></span>
        <input type="range" id="rmin" min="0.1" max="5" step="0.1" /></label>
      <label class="control"><span>Rotation beta <output id="rbeta-out"></output></span>
        <input type="range" id="rbeta" min="0" max="20" step="0.5" /></label>
      <label class="control"><span>Position min cutoff <output id="tmin-out"></output></span>
        <input type="range" id="tmin" min="0.1" max="5" step="0.1" /></label>
      <label class="control"><span>Position beta <output id="tbeta-out"></output></span>
        <input type="range" id="tbeta" min="0" max="100" step="1" /></label>
      <label class="toggle"><input type="checkbox" id="filter-off" /> Smoothing off (raw pose)</label>
    </fieldset>
    <label class="toggle"><input type="checkbox" id="show-candidates" /> Show candidate quads</label>
  </details>
`

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const video = $<HTMLVideoElement>('video')
const errorEl = $<HTMLParagraphElement>('error')
const checked = (id: string) => $<HTMLInputElement>(id).checked

let stream: MediaStream | null = null
let sourceKind = ''
const session = new ARSession({
  stage: $<HTMLDivElement>('stage'),
  bg: $<HTMLCanvasElement>('bg'),
  gl: $<HTMLCanvasElement>('gl'),
  markerSizeM: MARKER_M,
  marginM: design.marginMm / 1000,
  seed,
  style: TREE_STYLE,
  forceWebGL: params.has('webgl'),
  quality: params.get('quality') === 'low' ? 'low' : 'high',
  onFrame: updateStats,
  onDrawFrame: drawOverlay,
  onUpdate,
  // The 3D greeting shows the name of the card in view (from cards.json), or ?name=… if given.
  onIdentify: async (index) => {
    if (params.has('name')) return
    const card = await fetchCard(markerNumber(index))
    if (card) session.setGreetingName(card.name)
  },
})
session.setGreetingName(params.get('name'))

// ---- controls -------------------------------------------------------------------------------
const fovInput = $<HTMLInputElement>('fov')
fovInput.value = String(loadFov())
const filters: FilterSettings = structuredClone(DEFAULT_FILTERS)
const sliders: [string, (v: number) => void, () => number][] = [
  ['rmin', (v) => (filters.rotation.minCutoff = v), () => filters.rotation.minCutoff],
  ['rbeta', (v) => (filters.rotation.beta = v), () => filters.rotation.beta],
  ['tmin', (v) => (filters.translation.minCutoff = v), () => filters.translation.minCutoff],
  ['tbeta', (v) => (filters.translation.beta = v), () => filters.translation.beta],
]
const currentFilters = (): FilterSettings => {
  const raw = { minCutoff: 1000, beta: 0, dCutoff: 1 }
  return checked('filter-off') ? { rotation: raw, translation: raw } : structuredClone(filters)
}
const applyFilters = () => session.tracker?.setFilters(currentFilters())
for (const [id, set, get] of sliders) {
  const input = $<HTMLInputElement>(id)
  input.value = String(get())
  $<HTMLOutputElement>(`${id}-out`).textContent = String(get())
  input.addEventListener('input', () => {
    set(Number(input.value))
    $<HTMLOutputElement>(`${id}-out`).textContent = input.value
    applyFilters()
  })
}
$<HTMLInputElement>('filter-off').addEventListener('change', applyFilters)
const showFov = () => ($<HTMLOutputElement>('fov-out').textContent = `${Number(fovInput.value).toFixed(1)}°`)
showFov()
fovInput.addEventListener('input', () => {
  const v = Number(fovInput.value)
  if (session.tracker) session.tracker.settings.fovDeg = v
  saveFov(v)
  showFov()
})
const detSize = $<HTMLSelectElement>('det-size')
detSize.value = '720'
/** Picking a size by hand turns off the automatic step-down (see detectionRate.ts). */
let detSizeManual = false
detSize.addEventListener('change', () => {
  detSizeManual = true
  if (!session.tracker) return
  session.tracker.settings.detectLongSide = Number(detSize.value)
  session.tracker.settings.adaptiveDetection = false
})
$('regrow').addEventListener('click', () => session.growth.regrow())
$<HTMLInputElement>('show-tree').addEventListener('change', () => (session.showTree = checked('show-tree')))
$<HTMLInputElement>('bloom').addEventListener('change', () => session.scene?.setBloom(checked('bloom')))
$<HTMLInputElement>('show-debug').addEventListener('change', () => {
  if (session.scene) session.scene.debugEnabled = checked('show-debug')
})

// ---- stats ----------------------------------------------------------------------------------
const stats = {
  source: '',
  backend: '',
  frameSize: '',
  detSize: '',
  workerReadsFrames: false,
  trackHz: 0,
  workerMs: 0,
  renderFps: 0,
  /** Average display frame time over the last 2 s; above 22 ms drops quality. */
  frameMs: 0,
  quality: 'high' as 'high' | 'low',
  detectLongSide: 0,
  /** Time spent building shaders before tracking started. */
  prepareMs: 0,
  detected: false,
  bitErrors: 0,
  distanceCm: 0,
  tiltDeg: 0,
  jitterDeg: 0,
  jitterMm: 0,
  truthErrMm: NaN,
  truthErrDeg: NaN,
  frames: 0,
  detections: 0,
  /** Card number of the marker in view, e.g. "07". */
  card: '',
  phase: 'searching' as GrowthState['phase'],
  grow: 0,
  visibility: 0,
  /** Where the trunk base (marker centre) is on screen, in CSS px, from the pose drawn. */
  originPx: [NaN, NaN] as [number, number],
}
;(window as unknown as { __trackerStats: typeof stats }).__trackerStats = stats
const recent: { time: number; n: Vec3; t: Vec3 }[] = []
let frameTimes: number[] = []
let renderTimes: number[] = []

function updateStats(f: TrackerFrame) {
  stats.frames++
  frameTimes.push(f.time)
  frameTimes = frameTimes.filter((t) => f.time - t < 1000)
  // Results per second from the gaps between them (counting results in a 1 s window reads 31 at 30 Hz).
  const span = frameTimes.length > 1 ? f.time - frameTimes[0] : 0
  stats.trackHz = span ? Math.round(((frameTimes.length - 1) * 1000) / span) : 0
  stats.workerMs = stats.workerMs * 0.9 + f.workerMs * 0.1
  stats.frameSize = `${f.bitmap.width}×${f.bitmap.height}`
  stats.detSize = `${f.detW}×${f.detH}`
  stats.workerReadsFrames = session.tracker?.workerReadsFrames ?? false
  stats.detected = !!f.pose
  if (f.pose) {
    stats.detections++
    const { R, t } = f.pose
    const n: Vec3 = [R[2], R[5], R[8]]
    stats.bitErrors = f.detection?.marker?.bitErrors ?? 0
    const index = f.detection?.marker?.markerIndex
    stats.card = index === undefined ? '' : markerNumber(index)
    stats.distanceCm = Math.hypot(...t) * 100
    stats.tiltDeg = (Math.acos(Math.min(1, -n[2])) * 180) / Math.PI
    recent.push({ time: f.time, n, t })
    while (recent.length && f.time - recent[0].time > 1000) recent.shift()
    // Spread over the last second: jitter when the phone is held still.
    if (recent.length > 5) {
      const mean = (k: 'n' | 't') =>
        [0, 1, 2].map((i) => recent.reduce((s, r) => s + r[k][i], 0) / recent.length) as Vec3
      const mn = mean('n')
      const mt = mean('t')
      const mnl = Math.hypot(...mn)
      stats.jitterDeg =
        (Math.sqrt(
          recent.reduce(
            (s, r) =>
              s + Math.acos(Math.min(1, (r.n[0] * mn[0] + r.n[1] * mn[1] + r.n[2] * mn[2]) / mnl)) ** 2,
            0,
          ) / recent.length,
        ) *
          180) /
        Math.PI
      stats.jitterMm =
        Math.sqrt(
          recent.reduce(
            (s, r) => s + (r.t[0] - mt[0]) ** 2 + (r.t[1] - mt[1]) ** 2 + (r.t[2] - mt[2]) ** 2,
            0,
          ) / recent.length,
        ) * 1000
    }
    if (f.truth) {
      const d = f.pose.t.map((v, i) => v - f.truth!.t[i])
      stats.truthErrMm = Math.hypot(d[0], d[1], d[2]) * 1000
      stats.truthErrDeg = (rotationAngle(f.pose.R, f.truth.R) * 180) / Math.PI
    }
  } else {
    recent.length = 0
  }
}

const fmt = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–')
const PHASE_LABEL: Record<GrowthState['phase'], string> = {
  searching: 'Looking for the marker…',
  growing: 'Growing',
  grown: 'Grown',
  lost: 'Marker lost',
}
function renderStats() {
  const marker = stats.detected ? ` · ${fmt(stats.distanceCm)} cm · tilt ${fmt(stats.tiltDeg, 0)}°` : ''
  const progress = stats.phase === 'growing' ? ` ${Math.round(stats.grow * 100)}%` : ''
  $<HTMLSpanElement>('status').textContent = `${PHASE_LABEL[stats.phase]}${progress}${marker}`
  const lines = [
    `${stats.source} ${stats.frameSize} → detect ${stats.detSize} · ${stats.workerReadsFrames ? 'worker reads frames' : 'main thread reads frames'} · ${stats.backend}`,
    `Tracking ${stats.trackHz} Hz · worker ${fmt(stats.workerMs)} ms · drawing ${stats.renderFps} fps (${fmt(stats.frameMs)} ms/frame) · shaders ${stats.prepareMs} ms`,
    `Quality ${stats.quality}${stats.quality === 'low' ? ' (pixel ratio 1, half snow, no bloom)' : ''} · detection ${stats.detectLongSide} px${detSizeManual ? ' (manual)' : ' (auto)'}`,
    stats.detected
      ? `Found card ${stats.card} · ${stats.bitErrors} bit errors · jitter (last 1 s) ${fmt(stats.jitterDeg, 2)}° / ${fmt(stats.jitterMm, 2)} mm`
      : 'Not found',
    `Tree: ${stats.phase} · grow ${Math.round(stats.grow * 100)}% · shown ${Math.round(stats.visibility * 100)}%`,
  ]
  if (sourceKind === 'synthetic')
    lines.push(`Error vs ground truth: ${fmt(stats.truthErrMm, 2)} mm · ${fmt(stats.truthErrDeg, 2)}°`)
  $<HTMLDivElement>('stats').innerHTML = lines.map((l) => `<div>${l}</div>`).join('')
}
setInterval(renderStats, 250)

// ---- drawing --------------------------------------------------------------------------------
/** Detector overlays on the camera frame, plus where the trunk base lands on screen. */
function drawOverlay(ctx: CanvasRenderingContext2D, f: TrackerFrame, model: CameraModel) {
  const { crop, focalPx } = model
  const { dpr, viewW, viewH } = session
  if (f.pose) {
    // Marker centre on screen: for checking that the trunk stays put.
    const [x, y, z] = f.pose.t
    const u = (x / z) * focalPx + f.bitmap.width / 2
    const v = (y / z) * focalPx + f.bitmap.height / 2
    stats.originPx = [((u - crop.x) * viewW) / crop.w, ((v - crop.y) * viewH) / crop.h]
  }
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  const sx = f.bitmap.width / f.detW
  const sy = f.bitmap.height / f.detH
  const kx = W / crop.w
  const ky = H / crop.h
  const toView = (x: number, y: number): [number, number] => [(x * sx - crop.x) * kx, (y * sy - crop.y) * ky]
  const quad = (q: number[], color: string, width: number) => {
    ctx.beginPath()
    for (let i = 0; i < 4; i++) {
      const [x, y] = toView(q[2 * i], q[2 * i + 1])
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()
    ctx.strokeStyle = color
    ctx.lineWidth = width * dpr
    ctx.stroke()
  }
  if (checked('show-candidates'))
    for (const q of f.detection?.candidates ?? []) quad(q, 'rgba(255,255,255,0.45)', 1)
  const m = f.detection?.marker
  if (m && checked('show-corners')) {
    // Detected corners: a dot per corner, TL ringed so the orientation is visible.
    for (let i = 0; i < 4; i++) {
      const [x, y] = toView(m.corners[2 * i], m.corners[2 * i + 1])
      ctx.beginPath()
      ctx.arc(x, y, 3 * dpr, 0, Math.PI * 2)
      ctx.fillStyle = '#ff3b6b'
      ctx.fill()
      if (i === 0) {
        ctx.beginPath()
        ctx.arc(x, y, 7 * dpr, 0, Math.PI * 2)
        ctx.strokeStyle = '#ff3b6b'
        ctx.lineWidth = 1.5 * dpr
        ctx.stroke()
      }
    }
  }
}

function onUpdate(state: GrowthState, now: number) {
  renderTimes.push(now)
  renderTimes = renderTimes.filter((t) => now - t < 1000)
  stats.renderFps = renderTimes.length
  stats.phase = state.phase
  stats.grow = state.grow
  stats.visibility = state.visibility
  stats.frameMs = session.frameMs
  stats.quality = session.quality
  const size = session.tracker?.settings.detectLongSide ?? 0
  if (size !== stats.detectLongSide) {
    stats.detectLongSide = size
    detSize.value = String(size)
  }
}

// ---- start ----------------------------------------------------------------------------------
async function start(kind: 'camera' | 'synthetic') {
  errorEl.textContent = ''
  let source: FrameSource
  try {
    if (kind === 'camera') {
      stream = await openCamera(video)
      source = new VideoSource(video)
    } else {
      source = new SyntheticSource(design, 405, 720, params.has('dropouts'))
    }
  } catch (err) {
    errorEl.textContent =
      err instanceof CameraError
        ? `${err.message} (${err.problem})`
        : `Could not start: ${(err as Error).message}`
    return
  }
  sourceKind = kind
  stats.source = kind === 'camera' ? 'Camera' : 'Synthetic'
  $('start').hidden = true
  $('hud').hidden = false
  await session.start(source, {
    fovDeg: Number(fovInput.value),
    detectLongSide: Number(detSize.value),
    adaptiveDetection: !detSizeManual,
    filters: currentFilters(),
  })
  stats.prepareMs = session.prepareMs
  stats.backend = session.scene?.backend ?? `no 3D (${session.sceneError?.message})`
  if (session.scene) session.scene.debugEnabled = checked('show-debug')
}

$('use-camera').addEventListener('click', () => start('camera'))
$('use-synthetic').addEventListener('click', () => start('synthetic'))
window.addEventListener('pagehide', () => {
  session.stop()
  stopStream(stream)
})
if (params.get('autostart')) start(params.get('source') === 'synthetic' ? 'synthetic' : 'camera')
