/**
 * The AR layer drawn over the camera image: the tree standing on the card, plus optional debug
 * helpers (axes, marker square, card outline).
 *
 * Scene graph, all in the OpenCV-style camera frame the pose comes in (see pose.ts):
 *
 *   markerAnchor   matrix = tracked pose (marker → camera), matrixAutoUpdate off
 *   ├── occluder   card-sized box under the card surface: writes depth only, so the trunk below
 *   │              the surface is hidden and the tree seems to come out of the card
 *   ├── shadow     soft contact shadow under the crown, so the tree sits on the card
 *   ├── glowRing   soft light on the card while the trunk breaks through
 *   ├── light      a "room light" above the table, so shading doesn't follow the phone
 *   ├── debug      axes + squares (optional)
 *   └── treeRoot   rotation.x = π/2 (tree +Y = marker normal), at TREE_ORIGIN_MM, scale = height
 *       ├── tree      TreeView
 *       ├── snow      instanced sprites falling in a cylinder above the card
 *       └── greeting  "Merry Christmas" and the name in 3D letters at the tree's foot, facing the
 *                     phone (greetingText.ts)
 *
 * The canvas is transparent; the page draws the camera frame underneath, from the same tracker
 * frame the pose came from. The output alpha is set so glow and bloom lighten the camera image
 * (screen blend) instead of covering it.
 */
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import {
  cos,
  exp,
  float,
  fract,
  hash,
  instanceIndex,
  max,
  mix,
  pass,
  renderOutput,
  sin,
  smoothstep,
  sqrt,
  time,
  uniform,
  uv,
  vec3,
  vec4,
} from 'three/tsl'
import * as THREE from 'three/webgpu'
import { CARD_CENTER_IN_MARKER_MM, CARD_HEIGHT_MM, CARD_WIDTH_MM, TREE_ORIGIN_MM } from '../card/geometry.ts'
import type { CameraModel } from '../tracking/fov.ts'
import { poseToThreeMatrix } from '../tracking/pose.ts'
import type { TrackedPose } from '../tracking/poseTracker.ts'
import type { TreeData } from '../tree/generate.ts'
import type { TreeStyle } from '../tree/style.ts'
import { PHASES } from '../tree/timeline.ts'
import { TreeView } from '../tree/treeView.ts'
import { GreetingText } from './greetingText.ts'
import type { GrowthState } from './growth.ts'
import type { Quality } from './quality.ts'

export const SNOW_COUNT = 300
const OCCLUDER_DEPTH_MM = 30
const GLOW_SIZE_MM = 56

export interface ARSceneOptions {
  canvas: HTMLCanvasElement
  markerSizeM: number
  marginM: number
  style: TreeStyle
  forceWebGL?: boolean
}

/** A closed rectangle in the marker plane. (WebGPURenderer has no LineLoop: repeat the first point.) */
function rectLoop(w: number, h: number, color: number, opacity = 1): THREE.Line {
  const g = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-w / 2, h / 2, 0),
    new THREE.Vector3(w / 2, h / 2, 0),
    new THREE.Vector3(w / 2, -h / 2, 0),
    new THREE.Vector3(-w / 2, -h / 2, 0),
    new THREE.Vector3(-w / 2, h / 2, 0),
  ])
  const m = new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity, depthTest: false })
  const line = new THREE.Line(g, m)
  line.renderOrder = 10
  return line
}

export class ARScene {
  readonly backend: string
  readonly tree: TreeView
  /** Axes and squares at the tracked pose (Phase 2 debug overlay). */
  readonly debug = new THREE.Group()
  readonly treeRoot = new THREE.Group()
  readonly snow: THREE.Sprite
  readonly greeting: GreetingText
  private readonly shadow: THREE.Mesh
  /** The camera's position in the tree's frame, for turning the greeting towards it. */
  private readonly cameraInTree = new THREE.Vector3()

  private readonly renderer: THREE.WebGPURenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.005, 20)
  private readonly anchor = new THREE.Group()
  private readonly pipeline: THREE.RenderPipeline
  private readonly outputs: { bloom: THREE.Node; plain: THREE.Node }
  private readonly u = {
    grow: uniform(0),
    visibility: uniform(0),
  }
  private readonly matrix = new Array<number>(16)
  private hasPose = false

  private constructor(renderer: THREE.WebGPURenderer, opts: ARSceneOptions) {
    this.renderer = renderer
    this.backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2'
    const mm = (v: number) => v / 1000
    const { scene, anchor, u } = this

    const pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environmentIntensity = 0.45
    anchor.matrixAutoUpdate = false
    anchor.visible = false
    scene.add(anchor)

    // Light from above the table, whatever the phone does.
    scene.add(new THREE.HemisphereLight(0xdfe9ff, 0x2a1d12, 0.8))
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.2)
    sun.position.set(0.3, 0.4, 0.8)
    anchor.add(sun, sun.target)

    // ---- occluder ---------------------------------------------------------------------------------
    const occluder = new THREE.Mesh(
      new THREE.BoxGeometry(mm(CARD_WIDTH_MM), mm(CARD_HEIGHT_MM), mm(OCCLUDER_DEPTH_MM)),
      new THREE.MeshBasicNodeMaterial({ colorWrite: false }),
    )
    occluder.position.set(
      mm(CARD_CENTER_IN_MARKER_MM.x),
      mm(CARD_CENTER_IN_MARKER_MM.y),
      -mm(OCCLUDER_DEPTH_MM) / 2,
    )
    occluder.renderOrder = -1
    anchor.add(occluder)

    // ---- contact shadow: darkens the camera image under the crown --------------------------------
    const shadowMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
    const sd = uv().sub(0.5).length().mul(2)
    shadowMat.colorNode = vec3(0, 0, 0)
    shadowMat.opacityNode = float(1)
      .sub(smoothstep(0, 1, sd))
      .pow(2)
      .mul(0.38)
      .mul(smoothstep(PHASES.branches[0], PHASES.branches[1], u.grow))
      .mul(u.visibility)
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat)
    this.shadow.position.set(mm(TREE_ORIGIN_MM.x), mm(TREE_ORIGIN_MM.y), mm(0.2))
    this.shadow.renderOrder = 1
    anchor.add(this.shadow)

    // ---- glow ring on the card while the trunk breaks through -----------------------------------
    const glowMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
    // Add light without touching alpha: the output pass turns it into a screen blend.
    glowMat.blending = THREE.CustomBlending
    glowMat.blendSrc = THREE.OneFactor
    glowMat.blendDst = THREE.OneFactor
    glowMat.blendSrcAlpha = THREE.ZeroFactor
    glowMat.blendDstAlpha = THREE.OneFactor
    const d = uv().sub(0.5).length().mul(2)
    const trunkEnd = PHASES.trunk[1]
    const on = smoothstep(0, 0.03, u.grow).mul(
      float(1).sub(smoothstep(trunkEnd * 0.8, trunkEnd * 1.6, u.grow)),
    )
    const radius = mix(0.1, 0.85, smoothstep(0, trunkEnd * 1.4, u.grow))
    // (Squares by multiplication: WGSL's pow() is undefined for negative bases.)
    const ringX = d.sub(radius).div(0.11)
    const coreX = d.div(0.22)
    const ring = exp(ringX.mul(ringX).negate())
    const core = exp(coreX.mul(coreX).negate()).mul(0.7)
    glowMat.colorNode = vec3(1, 0.82, 0.48).mul(ring.add(core)).mul(on).mul(u.visibility).mul(1.6)
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(mm(GLOW_SIZE_MM), mm(GLOW_SIZE_MM)), glowMat)
    glow.position.set(mm(TREE_ORIGIN_MM.x), mm(TREE_ORIGIN_MM.y), mm(0.3))
    glow.renderOrder = 2
    anchor.add(glow)

    // ---- tree -------------------------------------------------------------------------------------
    this.treeRoot.rotation.x = Math.PI / 2
    this.treeRoot.position.set(mm(TREE_ORIGIN_MM.x), mm(TREE_ORIGIN_MM.y), 0)
    anchor.add(this.treeRoot)
    this.tree = new TreeView(opts.style)
    this.treeRoot.add(this.tree.root)

    // ---- snow: sprites falling through a cylinder above the card, in tree units --------------------
    const snowMat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false })
    const i = float(instanceIndex)
    const h1 = hash(i)
    const h2 = hash(i.add(17.31))
    const h3 = hash(i.add(41.77))
    const h4 = hash(i.add(73.13))
    const top = 1.45
    const speed = mix(0.1, 0.2, h3)
    const fall = fract(h4.add(time.mul(speed).div(top)))
    const y = float(top).mul(float(1).sub(fall))
    const r = sqrt(h1).mul(0.62)
    const a = h2.mul(2 * Math.PI)
    const sway = sin(time.mul(mix(0.6, 1.3, h3)).add(h1.mul(6.283))).mul(0.035)
    snowMat.positionNode = vec3(cos(a).mul(r).add(sway), y, sin(a).mul(r).add(sway.mul(0.6)))
    snowMat.scaleNode = mix(0.008, 0.016, h2)
    const flake = smoothstep(0.5, 0.12, uv().sub(0.5).length())
    const edges = smoothstep(0, 0.1, y).mul(smoothstep(top, top - 0.25, y))
    const amount = smoothstep(0.2, 0.5, u.grow)
    snowMat.colorNode = vec3(0.92, 0.96, 1)
    snowMat.opacityNode = flake.mul(edges).mul(amount).mul(u.visibility).mul(0.9)
    this.snow = new THREE.Sprite(snowMat)
    this.snow.count = SNOW_COUNT
    this.snow.frustumCulled = false
    this.snow.renderOrder = 3
    this.treeRoot.add(this.snow)

    // ---- greeting: 3D letters at the foot of the tree ---------------------------------------------
    const reducedMotion =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    this.greeting = new GreetingText(reducedMotion)
    this.treeRoot.add(this.greeting.group)

    // ---- debug helpers ----------------------------------------------------------------------------
    const axes = new THREE.AxesHelper(0.03)
    axes.renderOrder = 11
    ;(axes.material as THREE.Material).depthTest = false
    const framed = opts.markerSizeM + 2 * opts.marginM
    this.debug.add(
      axes,
      rectLoop(opts.markerSizeM, opts.markerSizeM, 0x39ff88),
      rectLoop(framed, framed, 0xffffff, 0.5),
      rectLoop(mm(CARD_WIDTH_MM), mm(CARD_HEIGHT_MM), 0xffc233, 0.8),
    )
    this.debug.visible = false
    anchor.add(this.debug)

    // ---- output: tone-mapped tree + bloom, alpha that lets glow lighten the camera image ----------
    this.pipeline = new THREE.RenderPipeline(renderer)
    this.pipeline.outputColorTransform = false
    const scenePass = pass(scene, this.camera)
    const color = scenePass.getTextureNode('output')
    // The pass holds premultiplied colour (normal blending onto a clear target), and the glow is
    // light with alpha 0. renderOutput un-premultiplies, which zeroes rgb wherever alpha is 0, so
    // tone-map with alpha 1 and build the alpha afterwards: at least the pixel's brightness, which
    // makes added light screen over the camera image instead of vanishing.
    const finish = (rgb: THREE.Node<'vec3'>) => {
      const out = renderOutput(vec4(rgb, 1), THREE.ACESFilmicToneMapping, THREE.SRGBColorSpace)
      return vec4(out.rgb, max(color.a, max(out.r, max(out.g, out.b))))
    }
    this.outputs = {
      bloom: finish(color.rgb.add(bloom(color, 0.55, 0.35, 1.05).rgb)),
      plain: finish(color.rgb),
    }
    this.pipeline.outputNode = this.outputs.bloom
  }

  static async create(opts: ARSceneOptions): Promise<ARScene> {
    const renderer = new THREE.WebGPURenderer({
      canvas: opts.canvas,
      antialias: true,
      alpha: true,
      forceWebGL: opts.forceWebGL ?? false,
    })
    await renderer.init()
    renderer.setClearColor(0x000000, 0)
    return new ARScene(renderer, opts)
  }

  setTree(data: TreeData) {
    this.tree.setTree(data)
    this.treeRoot.scale.setScalar(data.heightM)
    this.greeting.setCrownRadius(data.summary.crownWidth)
    // Shadow a little wider than the crown.
    this.shadow.scale.setScalar(2.4 * data.summary.crownWidth * data.heightM)
  }

  /**
   * Builds every shader now, by drawing one invisible frame with the whole tree in view. Building
   * them takes a moment on the main thread; doing it before tracking starts keeps that pause out of
   * the growth sequence. Call after setTree.
   */
  async prepare(model: CameraModel): Promise<number> {
    const t0 = performance.now()
    const { anchor, camera } = this
    camera.fov = model.viewFovDeg
    camera.aspect = model.aspect
    camera.updateProjectionMatrix()
    anchor.matrix.makeTranslation(0, 0, -0.35)
    anchor.matrixWorldNeedsUpdate = true
    anchor.visible = true
    this.treeRoot.visible = true
    this.tree.uniforms.grow.value = 1
    this.tree.uniforms.fade.value = 0
    this.u.grow.value = 0.1
    this.u.visibility.value = 0
    this.greeting.showAll()
    this.pipeline.render()
    await new Promise(requestAnimationFrame)
    anchor.visible = false
    this.greeting.reset()
    this.pipeline.render()
    this.drewEmpty = true
    return performance.now() - t0
  }

  /** The name under "Merry Christmas" in 3D, or null for just "Merry Christmas". */
  setGreetingName(name: string | null) {
    this.greeting.setName(name)
  }

  /** Forget the last pose and clear the canvas, for when tracking stops. */
  reset() {
    this.greeting.reset()
    this.hasPose = false
    this.anchor.visible = false
    this.pipeline.render()
    this.drewEmpty = true
  }

  /** Bloom as asked for (the debug toggle); it is also off whenever quality is low. */
  setBloom(on: boolean) {
    this.bloomWanted = on
    this.applyOutput()
  }

  /**
   * Low quality for phones that can't keep up: half the snow and no bloom. (The caller also drops
   * the pixel ratio to 1, see ARSession.)
   */
  setQuality(quality: Quality) {
    this.quality = quality
    this.snow.count = quality === 'high' ? SNOW_COUNT : SNOW_COUNT / 2
    this.applyOutput()
  }

  private applyOutput() {
    const bloom = this.bloomWanted && this.quality === 'high'
    const node = bloom ? this.outputs.bloom : this.outputs.plain
    if (this.pipeline.outputNode === node) return
    this.pipeline.outputNode = node
    this.pipeline.needsUpdate = true
  }

  resize(width: number, height: number, pixelRatio: number) {
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(width, height, false)
  }

  /**
   * Draw one frame. `pose` is the pose for the camera frame on screen, or null when the marker
   * isn't seen in it; the tree then stays at the last pose while `growth` holds or fades it.
   */
  render(model: CameraModel, pose: TrackedPose | null, growth: GrowthState, showTree = true) {
    const { camera, anchor } = this
    // Both come from fov.ts, like the pose solver's focal length.
    if (camera.fov !== model.viewFovDeg || camera.aspect !== model.aspect) {
      camera.fov = model.viewFovDeg
      camera.aspect = model.aspect
      camera.updateProjectionMatrix()
    }
    if (pose) {
      anchor.matrix.fromArray(poseToThreeMatrix(pose.R, pose.t, this.matrix))
      anchor.matrixWorldNeedsUpdate = true
      this.hasPose = true
    }
    const treeShown = showTree && growth.visibility > 0
    this.u.grow.value = growth.grow
    this.u.visibility.value = growth.visibility
    this.tree.uniforms.grow.value = growth.grow
    this.tree.uniforms.fade.value = growth.visibility
    this.treeRoot.visible = treeShown
    this.debug.visible = this.debugEnabled && pose !== null
    anchor.visible = this.hasPose && (treeShown || this.debug.visible)
    if (anchor.visible) {
      this.tree.update(camera)
      // The camera sits at the origin of the camera frame the pose is in.
      this.treeRoot.updateWorldMatrix(true, false)
      this.treeRoot.worldToLocal(this.cameraInTree.set(0, 0, 0))
    }
    this.greeting.update(performance.now(), growth, this.cameraInTree)
    // Nothing to draw (still looking for the card): clear once, then skip the passes entirely.
    if (!anchor.visible && this.drewEmpty) return
    this.drewEmpty = !anchor.visible
    this.pipeline.render()
  }

  debugEnabled = false
  quality: Quality = 'high'
  private bloomWanted = true
  private drewEmpty = false
}
