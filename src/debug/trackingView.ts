/**
 * Tracking debug view: camera (or synthetic camera) → detector worker → pose → tree on the card.
 *
 * Drawing runs once per display frame. The camera image and the pose always come from the same
 * tracker frame, so the tree can't drift against the picture; between tracker frames only the
 * animation moves.
 *
 * URL options: ?source=synthetic  ?autostart=1  ?dropouts=1 (synthetic: hide the card for 1.5 s
 * every 12 s)  ?seed=<card id>  ?debug=1 (overlay + corners on)  ?webgl=1 (force WebGL 2)
 */
import rawDesign from '../../marker/marker.json'
import { ARScene } from '../ar/arScene.ts'
import { GrowthController, type GrowthState } from '../ar/growth.ts'
import { parseMarkerDesign } from '../marker/design.ts'
import { CameraError, openCamera, stopStream } from '../tracking/camera.ts'
import { cameraModel, FOV_RANGE_DEG, loadFov, saveFov, type CameraModel } from '../tracking/fov.ts'
import { rotationAngle, type Vec3 } from '../tracking/math.ts'
import { DEFAULT_FILTERS, type FilterSettings, type TrackedPose } from '../tracking/poseTracker.ts'
import { SyntheticSource, VideoSource, type FrameSource } from '../tracking/sources.ts'
import { Tracker, type TrackerFrame } from '../tracking/tracker.ts'
import { generateTree } from '../tree/generate.ts'
import { SAVED_PREVIEW_SEED, TREE_STYLE } from '../tree/style.ts'

const design = parseMarkerDesign(rawDesign)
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
const stage = $<HTMLDivElement>('stage')
const video = $<HTMLVideoElement>('video')
const bg = $<HTMLCanvasElement>('bg')
const ctx = bg.getContext('2d')!
const errorEl = $<HTMLParagraphElement>('error')
const checked = (id: string) => $<HTMLInputElement>(id).checked

let tracker: Tracker | null = null
let ar: ARScene | null = null
let stream: MediaStream | null = null
let sourceKind = ''
const growth = new GrowthController(TREE_STYLE.growSeconds)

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
const applyFilters = () => {
  const raw = { minCutoff: 1000, beta: 0, dCutoff: 1 }
  tracker?.setFilters(checked('filter-off') ? { rotation: raw, translation: raw } : structuredClone(filters))
}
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
  if (tracker) tracker.settings.fovDeg = v
  saveFov(v)
  showFov()
})
const detSize = $<HTMLSelectElement>('det-size')
detSize.value = '720'
detSize.addEventListener('change', () => {
  if (tracker) tracker.settings.detectLongSide = Number(detSize.value)
})
$('regrow').addEventListener('click', () => growth.regrow())
$<HTMLInputElement>('bloom').addEventListener('change', () => ar?.setBloom(checked('bloom')))
$<HTMLInputElement>('show-debug').addEventListener('change', () => {
  if (ar) ar.debugEnabled = checked('show-debug')
})

// ---- layout ---------------------------------------------------------------------------------
let viewW = 0
let viewH = 0
let dpr = 1
function layout() {
  viewW = stage.clientWidth
  viewH = stage.clientHeight
  dpr = Math.min(2, window.devicePixelRatio || 1)
  bg.width = Math.round(viewW * dpr)
  bg.height = Math.round(viewH * dpr)
  ar?.resize(viewW, viewH, dpr)
}
new ResizeObserver(layout).observe(stage)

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
  stats.trackHz = frameTimes.length
  stats.workerMs = stats.workerMs * 0.9 + f.workerMs * 0.1
  stats.frameSize = `${f.bitmap.width}×${f.bitmap.height}`
  stats.detSize = `${f.detW}×${f.detH}`
  stats.workerReadsFrames = tracker?.workerReadsFrames ?? false
  stats.detected = !!f.pose
  if (f.pose) {
    stats.detections++
    const { R, t } = f.pose
    const n: Vec3 = [R[2], R[5], R[8]]
    stats.bitErrors = f.detection?.marker?.bitErrors ?? 0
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
    `Tracking ${stats.trackHz} Hz · worker ${fmt(stats.workerMs)} ms · drawing ${stats.renderFps} fps · shaders ${stats.prepareMs} ms`,
    stats.detected
      ? `Found · ${stats.bitErrors} bit errors · jitter (last 1 s) ${fmt(stats.jitterDeg, 2)}° / ${fmt(stats.jitterMm, 2)} mm`
      : 'Not found',
    `Tree: ${stats.phase} · grow ${Math.round(stats.grow * 100)}% · shown ${Math.round(stats.visibility * 100)}%`,
  ]
  if (sourceKind === 'synthetic')
    lines.push(`Error vs ground truth: ${fmt(stats.truthErrMm, 2)} mm · ${fmt(stats.truthErrDeg, 2)}°`)
  $<HTMLDivElement>('stats').innerHTML = lines.map((l) => `<div>${l}</div>`).join('')
}
setInterval(renderStats, 250)

// ---- drawing --------------------------------------------------------------------------------
function drawFrame(f: TrackerFrame, model: CameraModel) {
  const { crop } = model
  const W = bg.width
  const H = bg.height
  ctx.drawImage(f.bitmap, crop.x, crop.y, crop.w, crop.h, 0, 0, W, H)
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

/** The newest tracker frame not drawn yet (older ones are dropped). */
let pending: TrackerFrame | null = null
let model: CameraModel | null = null
let shownPose: TrackedPose | null = null

function onFrame(f: TrackerFrame) {
  updateStats(f)
  growth.onDetection(!!f.pose, performance.now())
  pending?.bitmap.close()
  pending = f
}

function draw(now: number) {
  requestAnimationFrame(draw)
  renderTimes.push(now)
  renderTimes = renderTimes.filter((t) => now - t < 1000)
  stats.renderFps = renderTimes.length
  if (!tracker) return
  if (pending) {
    if (!viewW) layout()
    model = cameraModel(pending.bitmap.width, pending.bitmap.height, viewW, viewH, tracker.settings.fovDeg)
    drawFrame(pending, model)
    shownPose = pending.pose
    if (shownPose) {
      // Marker centre on screen: for checking that the trunk stays put.
      const { crop, focalPx } = model
      const [x, y, z] = shownPose.t
      const u = (x / z) * focalPx + pending.bitmap.width / 2
      const v = (y / z) * focalPx + pending.bitmap.height / 2
      stats.originPx = [((u - crop.x) * viewW) / crop.w, ((v - crop.y) * viewH) / crop.h]
    }
    pending.bitmap.close()
    pending = null
  }
  if (!model) return
  const state = growth.update(now)
  stats.phase = state.phase
  stats.grow = state.grow
  stats.visibility = state.visibility
  ar?.render(model, shownPose, state, checked('show-tree'))
}
requestAnimationFrame(draw)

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
  layout()
  try {
    ar = await ARScene.create({
      canvas: $<HTMLCanvasElement>('gl'),
      markerSizeM: MARKER_M,
      marginM: design.marginMm / 1000,
      style: TREE_STYLE,
      forceWebGL: params.has('webgl'),
    })
    ar.setTree(generateTree(seed, TREE_STYLE))
    ar.debugEnabled = checked('show-debug')
    layout()
    // A portrait 720p frame stands in for the camera's until the first one arrives.
    stats.prepareMs = Math.round(
      await ar.prepare(cameraModel(720, 1280, viewW, viewH, Number(fovInput.value))),
    )
    stats.backend = ar.backend
  } catch (err) {
    stats.backend = `no 3D (${(err as Error).message})`
  }
  tracker = new Tracker(source, MARKER_M, onFrame, {
    fovDeg: Number(fovInput.value),
    detectLongSide: Number(detSize.value),
  })
  applyFilters()
  await tracker.start()
}

$('use-camera').addEventListener('click', () => start('camera'))
$('use-synthetic').addEventListener('click', () => start('synthetic'))
window.addEventListener('pagehide', () => {
  tracker?.stop()
  stopStream(stream)
})
if (params.get('autostart')) start(params.get('source') === 'synthetic' ? 'synthetic' : 'camera')
