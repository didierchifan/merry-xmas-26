/**
 * The tree on the camera screen: runs the AR session on the shell's <video>, and turns the growth
 * state into hints and the personal message. Loaded on demand: it pulls in three.js.
 *
 * Whose card it is comes from the link (/c/<id>) or, when the link doesn't name one, from the marker
 * on the back: each card has its own, numbered like the card (marker 01 is card "01" in cards.json).
 * The name then goes into the 3D greeting above the tree and into the message under it.
 */
import rawDesign from '../../marker/marker.json'
import type { GrowthPhase, GrowthState } from '../ar/growth.ts'
import { ARSession } from '../ar/session.ts'
import { markerNumber, parseMarkerSet } from '../marker/design.ts'
import { VideoSource } from '../tracking/sources.ts'
import { TREE_STYLE } from '../tree/style.ts'
import type { ARShell } from './arShell.ts'
import { fetchCard, greetingFor, type Greeting } from './greeting.ts'
import { hintFor } from './hints.ts'

/** Every card's marker has the same size, so one set of numbers places the tree on any card. */
const design = parseMarkerSet(rawDesign)
/** Pause after the star lands before the message comes in. */
const MESSAGE_DELAY_MS = 600

/** The 3D view couldn't be built in this browser. */
export class No3DError extends Error {
  constructor(cause: Error | null) {
    super(cause?.message ?? 'No 3D')
    this.name = 'No3DError'
  }
}

export class TreeRun {
  private readonly shell: ARShell
  private readonly session: ARSession
  private phase: GrowthPhase | null = null
  private searchStart = 0
  private hadTree = false
  private grownAt: number | null = null

  /** `greeting` is the page's: when the link already named the card, the marker doesn't change it. */
  constructor(shell: ARShell, seed: string, greeting: Greeting) {
    this.shell = shell
    this.session = new ARSession({
      stage: shell.stage,
      bg: shell.bg,
      gl: shell.gl,
      markerSizeM: design.sizeMm / 1000,
      marginM: design.marginMm / 1000,
      seed,
      style: TREE_STYLE,
      onUpdate: (state, now) => this.update(state, now),
      onIdentify: (index) => {
        if (greeting.name === null) void this.greetCard(index)
      },
    })
    this.session.setGreetingName(greeting.name)
  }

  /** Loads the greeting of the card whose marker is in view, and shows its name. */
  private async greetCard(markerIndex: number): Promise<void> {
    const card = await fetchCard(markerNumber(markerIndex))
    if (!card) return
    const greeting = greetingFor(card)
    document.title = greeting.title
    this.shell.setGreeting(greeting)
    this.session.setGreetingName(greeting.name)
  }

  /**
   * Builds the scene and compiles its shaders before the camera starts, so growth starts without
   * a hitch. Throws No3DError if this browser can't show the tree.
   */
  async warmUp(): Promise<void> {
    await this.session.warmUp()
    if (this.session.sceneError) throw new No3DError(this.session.sceneError)
  }

  /** Tracks the camera playing in the shell's <video>. Throws No3DError if the tree can't be shown. */
  async start(): Promise<void> {
    this.phase = null
    this.hadTree = false
    this.grownAt = null
    await this.session.start(new VideoSource(this.shell.video))
    if (this.session.sceneError) {
      this.session.stop()
      throw new No3DError(this.session.sceneError)
    }
  }

  stop(): void {
    this.session.stop()
  }

  /** "Tap to grow again": only once the tree has finished growing. */
  regrow(): boolean {
    if (this.session.state.phase !== 'grown') return false
    this.session.growth.regrow()
    return true
  }

  private update(state: GrowthState, now: number): void {
    if (state.phase !== this.phase) {
      if (state.phase === 'searching') this.searchStart = now
      // A lost tree that comes back keeps its message; a regrown or forgotten one earns it again.
      if (state.phase === 'growing' || state.phase === 'searching') this.grownAt = null
      if (state.phase === 'grown' && this.grownAt === null) this.grownAt = now
      this.phase = state.phase
    }
    if (state.phase === 'growing') this.hadTree = true
    this.shell.setHint(
      hintFor({ phase: state.phase, searchingMs: now - this.searchStart, hadTree: this.hadTree }),
    )
    this.shell.showMessage(
      state.phase === 'grown' && this.grownAt !== null && now - this.grownAt >= MESSAGE_DELAY_MS,
    )
  }
}
