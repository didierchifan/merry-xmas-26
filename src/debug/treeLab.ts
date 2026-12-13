/**
 * Tree lab (`debug.html?view=tree`): the procedural tree on a desktop canvas.
 *
 * Click the tree for a new seed, drag to orbit, move the knobs to change the style live, Save to
 * write the style to src/tree/tree-style.json (which the app uses). The seed field takes a card id:
 * the same id always grows the same tree.
 *
 * URL options: ?seed=<card id>  ?webgl=1 (force the WebGL 2 fallback, as on phones without WebGPU)
 */
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { pass } from 'three/tsl'
import * as THREE from 'three/webgpu'
import { CARD_HEIGHT_MM, CARD_WIDTH_MM } from '../card/geometry.ts'
import { generateTree, MAX_INSTANCES, type TreeData } from '../tree/generate.ts'
import {
  DEFAULT_TREE_STYLE,
  KNOBS,
  SAVED_PREVIEW_SEED,
  TREE_STYLE,
  type Knob,
  type TreeStyle,
} from '../tree/style.ts'
import { TreeView } from '../tree/treeView.ts'

const SAVED_KEY = 'mcar.treeLab.saved'
const params = new URLSearchParams(location.search)

const root = document.querySelector<HTMLElement>('#debug')!
root.innerHTML = `
  <div class="lab">
    <div class="lab-stage" id="lab-stage">
      <canvas id="lab-canvas"></canvas>
      <div class="lab-caption"><strong id="lab-title"></strong><span id="lab-traits"></span></div>
      <p class="lab-tip">Click the tree for a new one · drag to orbit · scroll to zoom</p>
    </div>
    <aside class="lab-panel">
      <h1>Tree lab</h1>
      <label class="control"><span>Seed (a card id)</span>
        <input type="text" id="seed" spellcheck="false" autocomplete="off" /></label>
      <div class="row">
        <button type="button" id="new-tree">New tree</button>
        <button type="button" id="replay" class="secondary">Grow again</button>
      </div>
      <label class="control"><span>Growth <output id="grow-out"></output></span>
        <input type="range" id="grow" min="0" max="1" step="0.001" /></label>
      <label class="toggle"><input type="checkbox" id="bloom" checked /> Bloom</label>
      <div id="knobs"></div>
      <div class="row">
        <button type="button" id="save">Save</button>
        <button type="button" id="defaults" class="secondary">Defaults</button>
      </div>
      <p class="hint" id="save-status" role="status"></p>
      <div class="saved" id="saved"></div>
      <div class="stats" id="lab-stats"></div>
      <p class="hint"><a href="debug.html">← Tracking debug</a></p>
    </aside>
  </div>
`

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const stage = $<HTMLDivElement>('lab-stage')
const canvas = $<HTMLCanvasElement>('lab-canvas')
const seedInput = $<HTMLInputElement>('seed')
const growInput = $<HTMLInputElement>('grow')

// ---- state ------------------------------------------------------------------------------------
let style: TreeStyle = structuredClone(TREE_STYLE)
let seed = params.get('seed') ?? SAVED_PREVIEW_SEED
let tree: TreeData = generateTree(seed, style)
let grow = 0
let playing = true
let playStart = performance.now()

// ---- scene ------------------------------------------------------------------------------------
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: params.has('webgl') })
await renderer.init()
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2'

const scene = new THREE.Scene()
scene.background = new THREE.Color('#0b1510')
const pmrem = new THREE.PMREMGenerator(renderer)
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
scene.environmentIntensity = 0.45
scene.add(new THREE.HemisphereLight(0xdfe9ff, 0x2a1d12, 0.8))
const sun = new THREE.DirectionalLight(0xfff1dc, 2.2)
sun.position.set(0.8, 1.6, 1.0)
scene.add(sun)

const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 50)
camera.position.set(1.45, 0.95, 2.15)
const controls = new OrbitControls(camera, canvas)
controls.target.set(0, 0.53, 0)
controls.enableDamping = true
controls.minDistance = 0.4
controls.maxDistance = 6

// The card the tree stands on, at the tree's real scale (tree height = 1 unit).
const card = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: '#d8d1c2', roughness: 0.85 }),
)
scene.add(card)
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(4, 48),
  new THREE.MeshStandardMaterial({ color: '#13211a', roughness: 1 }),
)
floor.rotation.x = -Math.PI / 2
scene.add(floor)

const view = new TreeView(style)
scene.add(view.root)

const pipeline = new THREE.RenderPipeline(renderer)
const scenePass = pass(scene, camera)
const sceneColor = scenePass.getTextureNode('output')
// Only what is brighter than white (bulbs, star, ornament glints) blooms.
const withBloom = sceneColor.add(bloom(sceneColor, 0.55, 0.35, 1.05))
pipeline.outputNode = withBloom

function showTree() {
  view.setTree(tree)
  // Card size relative to this tree's real height, top face at y = 0.
  const unitsPerMm = 1 / (tree.heightM * 1000)
  const thickness = 0.8 * unitsPerMm
  card.scale.set(CARD_WIDTH_MM * unitsPerMm, thickness, CARD_HEIGHT_MM * unitsPerMm)
  card.position.y = -thickness / 2
  floor.position.y = -thickness - 0.001
  const s = tree.summary
  $('lab-title').textContent = `“${seed}”`
  $('lab-traits').textContent = [
    `${(tree.heightM * 100).toFixed(1)} cm`,
    `${s.whorls} whorls`,
    `${s.branches} branches`,
    `${s.palette} ornaments`,
    s.garland === 'none' ? 'no garland' : `${s.garland} garland`,
  ].join(' · ')
  seedInput.value = seed
}

function regenerate() {
  tree = generateTree(seed, style)
  showTree()
}

function setSeed(next: string, regrow = true) {
  seed = next.trim() || 'tree'
  regenerate()
  if (regrow) replay()
  const url = new URL(location.href)
  url.searchParams.set('seed', seed)
  history.replaceState(null, '', url)
}

function replay() {
  playing = true
  playStart = performance.now()
}

const randomSeed = () => Math.random().toString(36).slice(2, 8)

// ---- knobs ------------------------------------------------------------------------------------
const knobsEl = $<HTMLDivElement>('knobs')
const syncers: (() => void)[] = []
const RENDER_ONLY: (keyof TreeStyle)[] = [
  'needleDark',
  'needleLight',
  'bark',
  'growSeconds',
  'windStrength',
  'windSpeed',
  'twinkleSpeed',
]

function onKnobChange(key: keyof TreeStyle) {
  if (RENDER_ONLY.includes(key)) view.applyStyle(style)
  else regenerate()
}

const decimals = (step: number) => Math.max(0, -Math.floor(Math.log10(step)))
const groups = new Map<string, HTMLFieldSetElement>()
for (const knob of KNOBS) {
  let fieldset = groups.get(knob.group)
  if (!fieldset) {
    fieldset = document.createElement('fieldset')
    fieldset.innerHTML = `<legend>${knob.group}</legend>`
    knobsEl.append(fieldset)
    groups.set(knob.group, fieldset)
  }
  fieldset.append(knobControl(knob))
}

function knobControl(knob: Knob): HTMLElement {
  const wrap = document.createElement('label')
  wrap.className = 'control'
  const target = style as unknown as Record<string, unknown>
  const get = () => (style as unknown as Record<string, unknown>)[knob.key]
  if (knob.kind === 'range') {
    const d = decimals(knob.step)
    wrap.innerHTML = `<span>${knob.label} <output></output></span><div class="pair"></div>`
    const out = wrap.querySelector('output')!
    const pair = wrap.querySelector('.pair')!
    const inputs = [0, 1].map((i) => {
      const input = document.createElement('input')
      Object.assign(input, { type: 'range', min: knob.min, max: knob.max, step: knob.step })
      input.setAttribute('aria-label', `${knob.label} ${i ? 'max' : 'min'}`)
      pair.append(input)
      return input
    })
    const sync = () => {
      const [a, b] = get() as [number, number]
      inputs[0].value = String(a)
      inputs[1].value = String(b)
      out.textContent = a === b ? a.toFixed(d) : `${a.toFixed(d)}–${b.toFixed(d)}`
    }
    inputs.forEach((input, i) =>
      input.addEventListener('input', () => {
        const v = [...(get() as [number, number])] as [number, number]
        v[i] = Number(input.value)
        // Keep min ≤ max by pushing the other end along.
        if (v[0] > v[1]) v[1 - i] = v[i]
        target[knob.key] = v
        sync()
        onKnobChange(knob.key)
      }),
    )
    syncers.push(sync)
  } else if (knob.kind === 'number') {
    const d = decimals(knob.step)
    wrap.innerHTML = `<span>${knob.label} <output></output></span>`
    const out = wrap.querySelector('output')!
    const input = document.createElement('input')
    Object.assign(input, { type: 'range', min: knob.min, max: knob.max, step: knob.step })
    wrap.append(input)
    const sync = () => {
      input.value = String(get())
      out.textContent = (get() as number).toFixed(d)
    }
    input.addEventListener('input', () => {
      target[knob.key] = Number(input.value)
      sync()
      onKnobChange(knob.key)
    })
    syncers.push(sync)
  } else if (knob.kind === 'color') {
    wrap.classList.add('inline')
    wrap.innerHTML = `<span>${knob.label}</span>`
    const input = document.createElement('input')
    input.type = 'color'
    wrap.append(input)
    const sync = () => (input.value = get() as string)
    input.addEventListener('input', () => {
      target[knob.key] = input.value
      onKnobChange(knob.key)
    })
    syncers.push(sync)
  } else {
    wrap.innerHTML = `<span>${knob.label}</span>`
    const select = document.createElement('select')
    select.innerHTML = knob.options.map((o) => `<option>${o}</option>`).join('')
    wrap.append(select)
    const sync = () => (select.value = get() as string)
    select.addEventListener('change', () => {
      target[knob.key] = select.value
      onKnobChange(knob.key)
    })
    syncers.push(sync)
  }
  return wrap
}

function applyStyleEverywhere(next: TreeStyle) {
  style = structuredClone(next)
  view.applyStyle(style)
  for (const sync of syncers) sync()
}

// ---- save + saved rail ------------------------------------------------------------------------
interface SavedEntry {
  seed: string
  style: TreeStyle
  at: number
}
const loadSaved = (): SavedEntry[] => {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]') as SavedEntry[]
  } catch {
    return []
  }
}
function renderSaved() {
  const list = loadSaved()
  const el = $<HTMLDivElement>('saved')
  el.innerHTML = list.length ? '<span class="hint">Saved here (click to restore)</span>' : ''
  for (const entry of list) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'chip'
    const time = new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    b.textContent = `${entry.seed} · ${time}`
    b.addEventListener('click', () => {
      applyStyleEverywhere(entry.style)
      setSeed(entry.seed, false)
    })
    el.append(b)
  }
}

async function save() {
  const config = { seed, style }
  const json = JSON.stringify(config, null, 2)
  const status = $<HTMLParagraphElement>('save-status')
  const notes: string[] = []
  try {
    await navigator.clipboard.writeText(json)
    notes.push('copied to the clipboard')
  } catch {
    // Clipboard needs focus/permission; the file is what matters.
  }
  if (import.meta.env.DEV) {
    try {
      const res = await fetch('/__lab/tree-style', { method: 'POST', body: json })
      if (!res.ok) throw new Error(await res.text())
      const { path } = (await res.json()) as { path: string }
      notes.unshift(`Saved to ${path}`)
    } catch (err) {
      notes.unshift(`Could not write the file (${(err as Error).message})`)
    }
  }
  status.textContent = notes.length ? `${notes.join(', ')}.` : 'Nothing saved.'
  const list = [{ seed, style: structuredClone(style), at: Date.now() }, ...loadSaved()].slice(0, 12)
  localStorage.setItem(SAVED_KEY, JSON.stringify(list))
  renderSaved()
}

// ---- controls ---------------------------------------------------------------------------------
seedInput.addEventListener('change', () => setSeed(seedInput.value))
$('new-tree').addEventListener('click', () => setSeed(randomSeed()))
$('replay').addEventListener('click', replay)
growInput.addEventListener('input', () => {
  playing = false
  grow = Number(growInput.value)
})
$<HTMLInputElement>('bloom').addEventListener('change', (e) => {
  pipeline.outputNode = (e.target as HTMLInputElement).checked ? withBloom : sceneColor
  pipeline.needsUpdate = true
})
$('save').addEventListener('click', save)
$('defaults').addEventListener('click', () => {
  applyStyleEverywhere(DEFAULT_TREE_STYLE)
  regenerate()
})

// A click (not a drag) on the canvas grows a new tree.
let down: { x: number; y: number; t: number } | null = null
canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY, t: performance.now() }))
canvas.addEventListener('pointerup', (e) => {
  if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5 && performance.now() - down.t < 400)
    setSeed(randomSeed())
  down = null
})

function layout() {
  const w = stage.clientWidth
  const h = stage.clientHeight
  renderer.setSize(w, h, false)
  camera.aspect = w / Math.max(1, h)
  camera.updateProjectionMatrix()
}
new ResizeObserver(layout).observe(stage)

// ---- loop + stats -----------------------------------------------------------------------------
const stats = {
  backend,
  seed: '',
  fps: 0,
  frameMs: 0,
  worstFrameMs: 0,
  grow: 0,
  instances: 0,
  triangles: 0,
  counts: { wood: 0, needles: 0, ornaments: 0, bulbs: 0 },
  summary: tree.summary,
}
;(window as unknown as { __treeStats: typeof stats }).__treeStats = stats
let frames: number[] = []
let last = performance.now()

renderer.setAnimationLoop(() => {
  const now = performance.now()
  frames.push(now - last)
  last = now
  if (playing) {
    grow = Math.min(1, (now - playStart) / (style.growSeconds * 1000))
    if (grow >= 1) playing = false
    growInput.value = String(grow)
  }
  view.uniforms.grow.value = grow
  controls.update()
  view.update(camera)
  pipeline.render()
})

setInterval(() => {
  const total = frames.reduce((a, b) => a + b, 0)
  stats.fps = total ? Math.round((frames.length * 1000) / total) : 0
  stats.frameMs = frames.length ? total / frames.length : 0
  stats.worstFrameMs = frames.length ? Math.max(...frames) : 0
  frames = []
  stats.seed = seed
  stats.grow = grow
  stats.instances = tree.instanceCount
  stats.triangles = view.triangles
  stats.counts = {
    wood: tree.wood.count,
    needles: tree.needles.count,
    ornaments: tree.ornaments.count,
    bulbs: tree.bulbs.count,
  }
  stats.summary = tree.summary
  $<HTMLOutputElement>('grow-out').textContent = `${Math.round(grow * 100)}%`
  const n = (v: number) => v.toLocaleString('en')
  $<HTMLDivElement>('lab-stats').innerHTML = [
    `${backend} · ${stats.fps} fps · ${stats.frameMs.toFixed(1)} ms average · ${stats.worstFrameMs.toFixed(1)} ms worst`,
    `Instances ${n(tree.instanceCount)} / ${n(MAX_INSTANCES)}: wood ${n(tree.wood.count)}, needle tufts ${n(tree.needles.count)}, ornaments ${tree.ornaments.count}, bulbs ${tree.bulbs.count}, star 1`,
    `Triangles ${n(Math.round(stats.triangles))} · side branches ${n(tree.summary.sideBranches)} · needle spacing ${tree.summary.needleSpacing.toFixed(4)}`,
  ]
    .map((l) => `<div>${l}</div>`)
    .join('')
}, 500)

for (const sync of syncers) sync()
renderSaved()
layout()
showTree()
