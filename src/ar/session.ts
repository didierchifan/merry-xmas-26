/**
 * One AR run: frames from a source → detector worker → pose → the tree drawn over the camera image.
 * Shared by the app and the debug page, so the debug page tests exactly what people see.
 *
 * Drawing runs once per display frame. The camera image and the pose always come from the same
 * tracker frame, so the tree can't drift against the picture; between tracker frames only the
 * animation moves.
 *
 * The 3D scene is built on the first start and kept: stopping and starting again (closing and
 * reopening the camera) reuses it, so the shaders are only compiled once.
 *
 * Every card has its own marker. Once a few frames agree on which one is in view, the session
 * knows the card (onIdentify) and from then on tracks that card's marker only.
 */
import type { CameraModel } from '../tracking/fov.ts'
import { cameraModel, loadFov } from '../tracking/fov.ts'
import type { TrackedPose } from '../tracking/poseTracker.ts'
import type { FrameSource } from '../tracking/sources.ts'
import { Tracker, type TrackerFrame, type TrackerSettings } from '../tracking/tracker.ts'
import { generateTree } from '../tree/generate.ts'
import type { TreeStyle } from '../tree/style.ts'
import { ARScene } from './arScene.ts'
import { CardIdentity } from './cardIdentity.ts'
import { GrowthController, type GrowthState } from './growth.ts'
import { FrameTimeWatch, type Quality } from './quality.ts'

export interface ARSessionOptions {
  /** The element the canvases fill; its size is the view size. */
  stage: HTMLElement
  /** 2D canvas the camera frames are drawn on. */
  bg: HTMLCanvasElement
  /** Transparent canvas for the 3D scene, above `bg`. */
  gl: HTMLCanvasElement
  markerSizeM: number
  marginM: number
  /** Card id (or any string) the tree is generated from. */
  seed: string
  style: TreeStyle
  forceWebGL?: boolean
  /** Every tracker result, before it is drawn. */
  onFrame?: (frame: TrackerFrame) => void
  /** After a camera frame is drawn on `bg`, to draw on top of it. */
  onDrawFrame?: (ctx: CanvasRenderingContext2D, frame: TrackerFrame, model: CameraModel) => void
  /** Every display frame once the first camera frame is on screen. */
  onUpdate?: (state: GrowthState, now: number) => void
  /** Once, when it's clear which card is in view: its marker index (0 = card 01). */
  onIdentify?: (markerIndex: number) => void
  /** Drop to low quality when frames are slow (see quality.ts). Default true. */
  adaptiveQuality?: boolean
  /** Start at this quality (the debug page can force 'low'). Default 'high'. */
  quality?: Quality
}

export class ARSession {
  /** The 3D layer, once built. Null if it couldn't be built (see sceneError). */
  scene: ARScene | null = null
  sceneError: Error | null = null
  /** Time spent building the scene and compiling its shaders, ms. */
  prepareMs = 0
  tracker: Tracker | null = null
  growth: GrowthController
  /** Draw the tree (the debug page can turn it off). */
  showTree = true
  /** Camera model and pose of the frame on screen. */
  model: CameraModel | null = null
  pose: TrackedPose | null = null
  state: GrowthState = { phase: 'searching', grow: 0, visibility: 0, streak: 0 }
  viewW = 0
  viewH = 0
  dpr = 1
  /** Low once frames were too slow; stays low (see quality.ts). */
  quality: Quality
  /** Which card this is, once seen; kept across stops and starts. */
  readonly card = new CardIdentity()

  private readonly opts: ARSessionOptions
  private readonly ctx: CanvasRenderingContext2D
  /** The newest tracker frame not drawn yet (older ones are dropped). */
  private pending: TrackerFrame | null = null
  private running = false
  private raf = 0
  private sceneReady: Promise<void> | null = null
  private frameWatch = new FrameTimeWatch()
  private greetingName: string | null = null

  constructor(opts: ARSessionOptions) {
    this.opts = opts
    this.quality = opts.quality ?? 'high'
    this.ctx = opts.bg.getContext('2d')!
    this.growth = new GrowthController(opts.style.growSeconds)
    new ResizeObserver(() => this.layout()).observe(opts.stage)
  }

  /** Average display frame time over the last 2 s, ms. */
  get frameMs(): number {
    return this.frameWatch.averageMs
  }

  /**
   * Builds the 3D scene and compiles its shaders ahead of time (the card page does this while the
   * greeting is on screen), so the tree starts growing without a hitch. Safe to call more than once;
   * start() waits for the same work.
   */
  warmUp(fovDeg = loadFov()): Promise<void> {
    return (this.sceneReady ??= this.buildScene(fovDeg))
  }

  /**
   * Builds the scene if needed, then starts tracking `source`. Resolves once frames are flowing.
   * If the 3D layer can't be built, tracking still runs and `sceneError` says why.
   */
  async start(source: FrameSource, settings: Partial<TrackerSettings> = {}): Promise<void> {
    this.stop()
    this.running = true
    this.growth = new GrowthController(this.opts.style.growSeconds)
    this.state = this.growth.update(performance.now())
    this.frameWatch = new FrameTimeWatch()
    const fovDeg = settings.fovDeg ?? loadFov()
    this.layout()
    await this.warmUp(fovDeg)
    if (!this.running) return
    const tracker = new Tracker(source, this.opts.markerSizeM, (f) => this.onFrame(f), {
      ...settings,
      fovDeg,
      // A card seen before: look for its marker only.
      detector: {
        ...settings.detector,
        onlyMarker: this.card.index ?? settings.detector?.onlyMarker ?? null,
      },
    })
    this.tracker = tracker
    this.raf = requestAnimationFrame(this.draw)
    await tracker.start()
  }

  stop(): void {
    this.running = false
    cancelAnimationFrame(this.raf)
    this.tracker?.stop()
    this.tracker = null
    this.pending?.bitmap.close()
    this.pending = null
    this.model = null
    this.pose = null
    this.scene?.reset()
    this.ctx.clearRect(0, 0, this.opts.bg.width, this.opts.bg.height)
  }

  layout(): void {
    const { stage, bg } = this.opts
    // While the camera screen is still hidden (warming up), size things for the window.
    this.viewW = stage.clientWidth || window.innerWidth
    this.viewH = stage.clientHeight || window.innerHeight
    this.dpr = this.quality === 'low' ? 1 : Math.min(2, window.devicePixelRatio || 1)
    bg.width = Math.round(this.viewW * this.dpr)
    bg.height = Math.round(this.viewH * this.dpr)
    this.scene?.resize(this.viewW, this.viewH, this.dpr)
  }

  /** The name in the 3D greeting above the tree (null: just "Merry Christmas"). */
  setGreetingName(name: string | null): void {
    this.greetingName = name
    this.scene?.setGreetingName(name)
  }

  /** Pixel ratio 1, half the snow, no bloom. */
  setQuality(quality: Quality): void {
    this.quality = quality
    this.scene?.setQuality(quality)
    this.layout()
  }

  private async buildScene(fovDeg: number): Promise<void> {
    const t0 = performance.now()
    this.layout()
    const { opts } = this
    // Hand the main thread back between the heavy steps, so a tap (on Start) is never kept
    // waiting for all of them at once.
    const breathe = () => new Promise((r) => setTimeout(r, 0))
    try {
      const scene = await ARScene.create({
        canvas: opts.gl,
        markerSizeM: opts.markerSizeM,
        marginM: opts.marginM,
        style: opts.style,
        forceWebGL: opts.forceWebGL,
      })
      await breathe()
      const tree = generateTree(opts.seed, opts.style)
      await breathe()
      scene.setTree(tree)
      scene.setGreetingName(this.greetingName)
      scene.setQuality(this.quality)
      scene.resize(this.viewW, this.viewH, this.dpr)
      await breathe()
      // A portrait 720p frame stands in for the camera's until the first one arrives.
      await scene.prepare(cameraModel(720, 1280, this.viewW, this.viewH, fovDeg))
      this.scene = scene
      // In case the name arrived while the shaders were compiling.
      scene.setGreetingName(this.greetingName)
    } catch (err) {
      this.sceneError = err instanceof Error ? err : new Error(String(err))
    }
    this.prepareMs = Math.round(performance.now() - t0)
  }

  private onFrame(f: TrackerFrame): void {
    if (!this.running) {
      f.bitmap.close()
      return
    }
    this.growth.onDetection(!!f.pose, performance.now())
    const seen = f.pose ? (f.detection?.marker?.markerIndex ?? null) : null
    const identified = this.card.observe(seen)
    if (identified !== null) {
      if (this.tracker)
        this.tracker.settings.detector = { ...this.tracker.settings.detector, onlyMarker: identified }
      this.opts.onIdentify?.(identified)
    }
    this.opts.onFrame?.(f)
    this.pending?.bitmap.close()
    this.pending = f
  }

  private readonly draw = (now: number): void => {
    if (!this.running) return
    this.raf = requestAnimationFrame(this.draw)
    const f = this.pending
    if (f && this.tracker) {
      if (!this.viewW) this.layout()
      const model = cameraModel(
        f.bitmap.width,
        f.bitmap.height,
        this.viewW,
        this.viewH,
        this.tracker.settings.fovDeg,
      )
      const { crop } = model
      const { bg } = this.opts
      this.ctx.drawImage(f.bitmap, crop.x, crop.y, crop.w, crop.h, 0, 0, bg.width, bg.height)
      this.opts.onDrawFrame?.(this.ctx, f, model)
      this.model = model
      this.pose = f.pose
      f.bitmap.close()
      this.pending = null
    }
    if (!this.model) return
    if (this.frameWatch.tick(now) && this.quality === 'high' && this.opts.adaptiveQuality !== false)
      this.setQuality('low')
    this.state = this.growth.update(now)
    this.scene?.render(this.model, this.pose, this.state, this.showTree)
    this.opts.onUpdate?.(this.state, now)
  }
}
