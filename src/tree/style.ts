/**
 * Tree style: every taste decision about the tree, as one plain object.
 *
 * `generateTree(seed, style)` is a pure function of these values and the seed. Ranges are
 * `[min, max]`; each seed picks its own value inside every range, which is what makes trees from
 * different cards look different. The tree lab (`debug.html?view=tree`) edits this object and saves
 * it to `tree-style.json`, which the app imports.
 */
import saved from './tree-style.json'

export type Range = [number, number]

export interface TreeStyle {
  // Shape
  heightCm: Range
  whorls: Range
  crownWidth: Range
  crownBase: Range
  silhouette: Range
  // Branches
  branchesPerWhorl: Range
  droopDeg: Range
  subBranchPairs: Range
  subBranchLength: Range
  // Needles
  needleLength: number
  needleSpacing: number
  needleDark: string
  needleLight: string
  bark: string
  // Decorations
  palette: string
  ornamentShare: Range
  ornamentSize: number
  garlandChance: number
  garlandTurns: Range
  bulbSpacing: number
  // Motion (used at render time, not by the generator)
  growSeconds: number
  windStrength: number
  windSpeed: number
  twinkleSpeed: number
}

/** Ornament palettes, 3–4 colours each. With `palette: 'seeded'` the seed picks one. */
export const PALETTES: Record<string, string[]> = {
  classic: ['#c41e3a', '#e0b040', '#d9dde2'],
  nordic: ['#f2f2ee', '#b8c4cc', '#8fb8de', '#b3122e'],
  candy: ['#e0303a', '#f5f1ea', '#f08aa8'],
  jewel: ['#9b1b30', '#2456b0', '#7a48b0', '#d9a520'],
  copper: ['#c46a32', '#e3b448', '#7a1f2b', '#efe3c8'],
  frost: ['#cfd6dc', '#a9cbe8', '#f4f7fa'],
}

export const DEFAULT_TREE_STYLE: TreeStyle = {
  heightCm: [12, 15],
  whorls: [7, 12],
  crownWidth: [0.34, 0.44],
  crownBase: [0.12, 0.2],
  silhouette: [0.85, 1.15],
  branchesPerWhorl: [6, 9],
  droopDeg: [6, 16],
  subBranchPairs: [3, 5],
  subBranchLength: [0.5, 0.7],
  needleLength: 0.065,
  needleSpacing: 0.009,
  needleDark: '#0f2c1b',
  needleLight: '#3b6f3f',
  bark: '#4a3020',
  palette: 'seeded',
  ornamentShare: [0.3, 0.55],
  ornamentSize: 0.024,
  garlandChance: 0.6,
  garlandTurns: [3, 4.5],
  bulbSpacing: 0.036,
  growSeconds: 5,
  windStrength: 1,
  windSpeed: 1,
  twinkleSpeed: 1,
}

type Group = 'Shape' | 'Branches' | 'Needles' | 'Decorations' | 'Motion'
interface KnobBase<K extends keyof TreeStyle> {
  key: K
  label: string
  group: Group
}
export type Knob =
  | (KnobBase<keyof TreeStyle> & { kind: 'range'; min: number; max: number; step: number })
  | (KnobBase<keyof TreeStyle> & { kind: 'number'; min: number; max: number; step: number })
  | (KnobBase<keyof TreeStyle> & { kind: 'color' })
  | (KnobBase<keyof TreeStyle> & { kind: 'select'; options: string[] })

/**
 * Lab controls with tested bounds: anything inside them still makes a sound tree within the
 * instance budget. The plan's rules (7–12 whorls, 2nd-level branches) are the bounds themselves.
 */
export const KNOBS: Knob[] = [
  {
    key: 'heightCm',
    label: 'Height on the card (cm)',
    group: 'Shape',
    kind: 'range',
    min: 10,
    max: 18,
    step: 0.5,
  },
  { key: 'whorls', label: 'Whorls', group: 'Shape', kind: 'range', min: 7, max: 12, step: 1 },
  {
    key: 'crownWidth',
    label: 'Crown width',
    group: 'Shape',
    kind: 'range',
    min: 0.25,
    max: 0.55,
    step: 0.01,
  },
  { key: 'crownBase', label: 'Bare trunk', group: 'Shape', kind: 'range', min: 0.06, max: 0.3, step: 0.01 },
  {
    key: 'silhouette',
    label: 'Silhouette (<1 full, >1 slim)',
    group: 'Shape',
    kind: 'range',
    min: 0.7,
    max: 1.4,
    step: 0.05,
  },
  {
    key: 'branchesPerWhorl',
    label: 'Branches per whorl',
    group: 'Branches',
    kind: 'range',
    min: 4,
    max: 9,
    step: 1,
  },
  { key: 'droopDeg', label: 'Droop (°)', group: 'Branches', kind: 'range', min: 0, max: 30, step: 1 },
  {
    key: 'subBranchPairs',
    label: 'Side-branch pairs',
    group: 'Branches',
    kind: 'range',
    min: 1,
    max: 5,
    step: 1,
  },
  {
    key: 'subBranchLength',
    label: 'Side-branch length',
    group: 'Branches',
    kind: 'range',
    min: 0.3,
    max: 0.8,
    step: 0.05,
  },
  {
    key: 'needleLength',
    label: 'Needle length',
    group: 'Needles',
    kind: 'number',
    min: 0.025,
    max: 0.08,
    step: 0.001,
  },
  {
    key: 'needleSpacing',
    label: 'Needle spacing',
    group: 'Needles',
    kind: 'number',
    min: 0.006,
    max: 0.02,
    step: 0.001,
  },
  { key: 'needleDark', label: 'Needles, inside', group: 'Needles', kind: 'color' },
  { key: 'needleLight', label: 'Needles, tips', group: 'Needles', kind: 'color' },
  { key: 'bark', label: 'Bark', group: 'Needles', kind: 'color' },
  {
    key: 'palette',
    label: 'Ornament palette',
    group: 'Decorations',
    kind: 'select',
    options: ['seeded', ...Object.keys(PALETTES)],
  },
  {
    key: 'ornamentShare',
    label: 'Branch tips with an ornament',
    group: 'Decorations',
    kind: 'range',
    min: 0,
    max: 1,
    step: 0.05,
  },
  {
    key: 'ornamentSize',
    label: 'Ornament size',
    group: 'Decorations',
    kind: 'number',
    min: 0.015,
    max: 0.045,
    step: 0.001,
  },
  {
    key: 'garlandChance',
    label: 'Garland chance',
    group: 'Decorations',
    kind: 'number',
    min: 0,
    max: 1,
    step: 0.05,
  },
  {
    key: 'garlandTurns',
    label: 'Garland turns',
    group: 'Decorations',
    kind: 'range',
    min: 2,
    max: 6,
    step: 0.5,
  },
  {
    key: 'bulbSpacing',
    label: 'Bulb spacing',
    group: 'Decorations',
    kind: 'number',
    min: 0.02,
    max: 0.08,
    step: 0.002,
  },
  { key: 'growSeconds', label: 'Growth (s)', group: 'Motion', kind: 'number', min: 2, max: 10, step: 0.5 },
  { key: 'windStrength', label: 'Wind', group: 'Motion', kind: 'number', min: 0, max: 3, step: 0.05 },
  { key: 'windSpeed', label: 'Wind speed', group: 'Motion', kind: 'number', min: 0.2, max: 3, step: 0.05 },
  {
    key: 'twinkleSpeed',
    label: 'Twinkle speed',
    group: 'Motion',
    kind: 'number',
    min: 0.2,
    max: 4,
    step: 0.05,
  },
]

const clampTo = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)

/** Defaults overlaid with whatever valid values `partial` has, clamped to the knob bounds. */
export function resolveStyle(partial: unknown): TreeStyle {
  const out = structuredClone(DEFAULT_TREE_STYLE)
  if (!partial || typeof partial !== 'object') return out
  const src = partial as Record<string, unknown>
  const target = out as unknown as Record<string, unknown>
  for (const knob of KNOBS) {
    const v = src[knob.key]
    if (knob.kind === 'range') {
      if (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number' && Number.isFinite(x))) {
        const a = clampTo(Math.min(v[0], v[1]), knob.min, knob.max)
        const b = clampTo(Math.max(v[0], v[1]), knob.min, knob.max)
        target[knob.key] = [a, b]
      }
    } else if (knob.kind === 'number') {
      if (typeof v === 'number' && Number.isFinite(v)) target[knob.key] = clampTo(v, knob.min, knob.max)
    } else if (knob.kind === 'color') {
      if (isHex(v)) target[knob.key] = v.toLowerCase()
    } else if (typeof v === 'string' && knob.options.includes(v)) {
      target[knob.key] = v
    }
  }
  return out
}

/** The style saved from the tree lab, used by the app. */
export const TREE_STYLE: TreeStyle = resolveStyle(saved.style)
/** The seed that was on screen when the style was saved (lab only). */
export const SAVED_PREVIEW_SEED: string = typeof saved.seed === 'string' ? saved.seed : 'alex'
