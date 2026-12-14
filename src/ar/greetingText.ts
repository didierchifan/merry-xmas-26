/**
 * "Merry Christmas" and the card's name in gold 3D letters at the foot of the tree, in Henny Penny
 * like the printed card. The letters pop in one by one once the star is on, wave gently while the
 * tree is up, fade with it when the card is lost, and start over when the tree regrows.
 *
 * Lives in the tree's frame (tree heights, y up from the card). It stands on the phone's side of
 * the tree, just clear of the lowest branches, and faces the phone: on screen it sits under the
 * tree like a caption, where the card already is. (Above the star it would be out of the picture
 * whenever the phone is close enough for the tree to fill the screen.)
 */
import { Font, type FontData } from 'three/addons/loaders/FontLoader.js'
import { uniform } from 'three/tsl'
import * as THREE from 'three/webgpu'
import rawFont from './greeting-font.json'
import type { GrowthState } from './growth.ts'

const font = new Font(rawFont as unknown as FontData)

export const GREETING_TIMING = {
  /** The letters start when growth reaches this (the star lands at 0.9–1). */
  startAt: 0.92,
  /** Between one letter and the next. */
  staggerMs: 55,
  /** Extra pause before the name. */
  linePauseMs: 220,
  /** One letter's pop. */
  popMs: 560,
}

/** Sizes in tree heights. */
const TEXT = {
  /** Space between the widest branches and the letters, and between the card and the letters. */
  clearance: 0.14,
  lift: 0.03,
  /** "Merry Christmas" over a name, the name, and "Merry Christmas" on its own. */
  firstLine: 0.1,
  name: 0.15,
  alone: 0.13,
  /** Neither line gets wider than this; a long name is set smaller. */
  maxWidth: 1.25,
  lineGap: 0.03,
  /** Extrusion depth and bevel, as fractions of the letter size. */
  depth: 0.2,
  bevel: 0.035,
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3
/** Overshoots to about 1.1 and settles: the pop. */
const easeOutBack = (t: number) => {
  const c = 1.6
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2
}

/** When a letter starts its pop, ms after the greeting starts: in reading order, a pause before the name. */
export function letterStart(order: number, line: number): number {
  return order * GREETING_TIMING.staggerMs + line * GREETING_TIMING.linePauseMs
}

/** How far a letter is through its pop, 0 → 1, `clockMs` after the greeting started. */
export function letterProgress(clockMs: number, order: number, line: number): number {
  return clamp01((clockMs - letterStart(order, line)) / GREETING_TIMING.popMs)
}

/** The greeting's lines: "Merry Christmas", and the name under it when there is one. */
export function greetingLines(name: string | null): string[] {
  const n = name?.trim()
  return n ? ['Merry Christmas', n] : ['Merry Christmas']
}

/** Characters the font can't draw (they are left out of the 3D text). */
export function missingGlyphs(text: string): string[] {
  return [...new Set([...text])].filter((ch) => ch !== ' ' && !font.data.glyphs[ch])
}

interface Letter {
  mesh: THREE.Mesh
  /** Where it rests, in the text block. */
  home: THREE.Vector3
  order: number
  line: number
}

export class GreetingText {
  /** Add to the tree's root (tree heights). */
  readonly group = new THREE.Group()
  private readonly block = new THREE.Group()
  private readonly material: THREE.MeshStandardNodeMaterial
  private readonly opacity = uniform(1)
  private letters: Letter[] = []
  private text = ''
  /** ms since the letters started; null before the star (and after a regrow or a lost tree). */
  private clock: number | null = null
  private last: number | null = null
  private readonly reducedMotion: boolean
  /** Widest branches from the trunk (the tree's crown width), in tree heights. */
  private crownRadius = 0.44
  /** Height of the text block. */
  private blockHeight = 0
  /** Direction from the trunk towards the phone, smoothed; null until the first frame. */
  private yaw: number | null = null

  constructor(reducedMotion = false) {
    this.reducedMotion = reducedMotion
    this.material = new THREE.MeshStandardNodeMaterial({
      color: 0xf4c35a,
      metalness: 0.85,
      roughness: 0.28,
      emissive: 0x6b4308,
      emissiveIntensity: 0.55,
      transparent: true,
    })
    this.material.opacityNode = this.opacity
    this.group.add(this.block)
    this.group.rotation.order = 'YXZ'
    this.group.visible = false
    this.setName(null)
  }

  /** The name under "Merry Christmas" (null: just "Merry Christmas"). Letters already shown stay. */
  setName(name: string | null) {
    const lines = greetingLines(name)
    const text = lines.join('\n')
    if (text === this.text) return
    this.text = text
    // Letters on screen stay on screen; the rest carry on from here.
    const shown = this.clock === null ? 0 : this.letters.filter((l) => this.progress(l) > 0).length
    for (const l of this.letters) l.mesh.geometry.dispose()
    this.block.clear()
    this.letters = this.build(lines)
    const next = this.letters[Math.min(shown, this.letters.length - 1)]
    if (this.clock !== null && shown > 0 && next) this.clock = letterStart(next.order, next.line)
  }

  private build(lines: string[]): Letter[] {
    const letters: Letter[] = []
    const res = font.data.resolution
    const space = font.data.glyphs[' ']?.ha ?? res * 0.3
    const rows: { y: number; size: number; text: string; width: number }[] = []
    let y = 0
    // Bottom line first, so the block grows upwards from the baseline of the last line.
    for (let i = lines.length - 1; i >= 0; i--) {
      const text = lines[i]
      let size = lines.length === 1 ? TEXT.alone : i === 0 ? TEXT.firstLine : TEXT.name
      const advance = (s: number) =>
        [...text].reduce((w, ch) => w + ((font.data.glyphs[ch]?.ha ?? space) * s) / res, 0)
      if (advance(size) > TEXT.maxWidth) size *= TEXT.maxWidth / advance(size)
      if (i < lines.length - 1) {
        // Clear the descenders of this line above the capitals of the one below.
        const below = rows[0]
        y += below.size * 0.82 + size * 0.42 + TEXT.lineGap
      }
      rows.unshift({ y, size, text, width: advance(size) })
    }
    let order = 0
    rows.forEach((row, line) => {
      let x = -row.width / 2
      for (const ch of row.text) {
        const glyph = font.data.glyphs[ch]
        const ha = ((glyph?.ha ?? space) * row.size) / res
        if (glyph?.o && ch !== ' ') {
          const geometry = new THREE.ExtrudeGeometry(font.generateShapes(ch, row.size), {
            depth: row.size * TEXT.depth,
            // The font's outlines are already finely cut (about 95 curves a letter): one straight
            // piece per curve and a one-step bevel look smooth at this size, for ~2,000 vertices
            // a letter instead of ~13,000.
            curveSegments: 1,
            bevelEnabled: true,
            bevelThickness: row.size * TEXT.bevel,
            bevelSize: row.size * TEXT.bevel * 0.6,
            bevelSegments: 1,
          })
          geometry.clearGroups()
          geometry.computeBoundingBox()
          // Centre each letter on its own origin, so it pops and turns about its middle.
          const c = geometry.boundingBox!.getCenter(new THREE.Vector3())
          geometry.translate(-c.x, -c.y, -c.z)
          const mesh = new THREE.Mesh(geometry, this.material)
          mesh.renderOrder = 4
          const home = new THREE.Vector3(x + c.x, row.y + c.y, 0)
          mesh.position.copy(home)
          this.block.add(mesh)
          letters.push({ mesh, home, order, line })
        }
        if (ch !== ' ') order++
        x += ha
      }
    })
    // Centre the block on the group's origin, so it turns about its middle.
    const box = new THREE.Box3()
    for (const l of letters) {
      l.mesh.updateMatrix()
      box.union(l.mesh.geometry.boundingBox!.clone().applyMatrix4(l.mesh.matrix))
    }
    if (!box.isEmpty()) {
      this.block.position.y = -(box.min.y + box.max.y) / 2
      this.blockHeight = box.max.y - box.min.y
    }
    return letters
  }

  private progress(l: Letter): number {
    return this.clock === null ? 0 : letterProgress(this.clock, l.order, l.line)
  }

  /** How far the tree's branches reach from the trunk, so the letters stand clear of them. */
  setCrownRadius(radius: number) {
    this.crownRadius = radius
  }

  /** Every letter at rest, for compiling the shaders before the tree grows. */
  showAll() {
    this.clock = Infinity
    this.pose(0)
    this.group.visible = true
    this.opacity.value = 1
  }

  /** Back to waiting for the star. */
  reset() {
    this.clock = null
    this.last = null
    this.yaw = null
    this.group.visible = false
  }

  /**
   * Advance to `now` (ms) for this growth state, and turn to face the camera. `cameraLocal` is the
   * camera's position in the tree's frame.
   */
  update(now: number, growth: GrowthState, cameraLocal: THREE.Vector3) {
    const dt = this.last === null ? 0 : Math.min(100, Math.max(0, now - this.last))
    this.last = now
    if (growth.phase === 'searching' || growth.grow < GREETING_TIMING.startAt) this.clock = null
    else if (this.clock === null) this.clock = 0
    else if (growth.phase !== 'lost') this.clock += dt
    this.group.visible = this.clock !== null && growth.visibility > 0
    if (!this.group.visible) return
    this.opacity.value = growth.visibility
    this.face(cameraLocal, dt)
    this.pose(now)
  }

  /** Stand between the trunk and the phone, facing it. */
  private face(c: THREE.Vector3, dt: number) {
    const across = Math.hypot(c.x, c.z)
    // Looking straight down, the direction to the phone is noise: keep the last one.
    if (across > 0.15 || this.yaw === null) {
      const target = Math.atan2(c.x, c.z)
      if (this.yaw === null) this.yaw = target
      else {
        const turn = Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw))
        this.yaw += turn * Math.min(1, dt / 150)
      }
    }
    const out = this.crownRadius + TEXT.clearance
    const y = TEXT.lift + this.blockHeight / 2
    this.group.position.set(Math.sin(this.yaw) * out, y, Math.cos(this.yaw) * out)
    this.group.rotation.y = this.yaw
    // Tip back to face the phone looking down on it (a little less, so it still stands on the card).
    const elevation = Math.atan2(c.y - y, Math.max(1e-6, across - out))
    this.group.rotation.x = -Math.max(0, Math.min(1.2, elevation * 0.85))
  }

  private pose(now: number) {
    for (const l of this.letters) {
      const p = this.progress(l)
      l.mesh.visible = p > 0
      if (!l.mesh.visible) continue
      const rise = 1 - easeOutCubic(p)
      const scale = this.reducedMotion ? easeOutCubic(p) : easeOutBack(p)
      l.mesh.scale.setScalar(Math.max(1e-4, scale))
      l.mesh.position.copy(l.home)
      if (!this.reducedMotion) {
        l.mesh.position.y -= rise * 0.08
        l.mesh.rotation.y = -rise * 1.4
        // Once it has landed, a slow wave runs along the letters.
        l.mesh.position.y += Math.sin(now / 520 - l.order * 0.45) * 0.006 * p
      }
    }
  }

  dispose() {
    for (const l of this.letters) l.mesh.geometry.dispose()
    this.material.dispose()
  }
}
