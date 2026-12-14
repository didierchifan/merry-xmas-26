/**
 * npm run marker:check
 * Validates marker/marker.json (one marker per card), prints their metrics and how far apart they
 * are, and writes each at true size: marker/markers/<NN>.svg, plus marker/marker.svg (card 01's,
 * handy for testing on a screen). Exits 1 if the set has errors (no SVG is written then).
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import {
  analyzeMarkerSet,
  MarkerDesignError,
  markerNumber,
  parseMarkerSet,
  renderMarkerSvg,
  type MarkerDesign,
  type MarkerSet,
} from '../src/marker/design.ts'
import { DEFAULT_FOV_DEG, focalLengthPx } from '../src/tracking/fov.ts'

const root = resolve(import.meta.dirname, '..')
const designPath = resolve(root, 'marker/marker.json')
const svgPath = resolve(root, 'marker/marker.svg')
const svgDir = resolve(root, 'marker/markers')
const rel = (p: string) => relative(process.cwd(), p) || p

function load(): MarkerSet {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(designPath, 'utf8'))
  } catch (err) {
    console.error(`✗ Could not read ${rel(designPath)}: ${(err as Error).message}`)
    process.exit(1)
  }
  try {
    return parseMarkerSet(raw)
  } catch (err) {
    if (err instanceof MarkerDesignError) {
      console.error(`✗ ${rel(designPath)}\n  - ${err.problems.join('\n  - ')}`)
      process.exit(1)
    }
    throw err
  }
}

function preview(d: MarkerDesign): string {
  const lines: string[] = []
  const b = d.borderCells
  for (let r = 0; r < d.gridCells; r++) {
    let line = '    '
    for (let c = 0; c < d.gridCells; c++) {
      const inBits = r >= b && c >= b && r < b + d.n && c < b + d.n
      const black = !inBits || d.bits[(r - b) * d.n + (c - b)] === 1
      line += black ? '██' : '  '
    }
    lines.push(line)
  }
  return lines.join('\n')
}

const set = load()
const design = set.markers[0]
const analysis = analyzeMarkerSet(set)
const pct = (v: number) => `${Math.round(v * 100)}%`

console.log(`Markers "${set.name}" (${rel(designPath)}): ${set.markers.length}, one per card`)
console.log(`  01 (card 01's, as marker/marker.svg):`)
console.log(preview(design))
console.log(
  [
    `  grid          ${design.gridCells}×${design.gridCells} cells (${design.n}×${design.n} bits + ${design.borderCells}-cell border), ${design.cellMm.toFixed(2)} mm per cell`,
    `  printed       ${design.sizeMm} mm black square + ${design.marginMm} mm white margin = ${design.footprintMm} mm footprint`,
  ].join('\n'),
)
const minOf = (f: (i: number) => number) => Math.min(...analysis.markers.map((_, i) => f(i)))
const maxOf = (f: (i: number) => number) => Math.max(...analysis.markers.map((_, i) => f(i)))
const rot = (i: number) => analysis.markers[i].rotationDistance
const black = (i: number) => analysis.markers[i].blackRatio
console.log(
  [
    `  black bits    ${pct(minOf(black))}–${pct(maxOf(black))}`,
    `  rotation gap  ${minOf(rot)}–${maxOf(rot)} bits: each reads the right way up with up to ${Math.floor((minOf(rot) - 1) / 2)} misread bits`,
    analysis.closest
      ? `  between cards ${analysis.setDistance} bits at the closest (${markerNumber(analysis.closest[0])} and ${markerNumber(analysis.closest[1])}, any rotation): one card is never read as another with up to ${Math.floor((analysis.setDistance - 1) / 2)} misread bits`
      : `  between cards (only one marker)`,
  ].join('\n'),
)

// How many camera pixels each cell covers, head-on, at the default FOV.
const heights = [480, 720, 960]
console.log(`  px per cell   (head-on, ${DEFAULT_FOV_DEG}° FOV on the long side; ≥ 4 px reads reliably)`)
console.log(`    frame height ${heights.map((h) => `${h} px`.padStart(8)).join('')}`)
for (const distM of [0.2, 0.35, 0.5]) {
  const cells = heights.map((h) => ((focalLengthPx(h) * design.cellMm) / 1000 / distM).toFixed(1).padStart(8))
  console.log(`    at ${String(distM * 100).padStart(2)} cm     ${cells.join('')}`)
}

for (const issue of analysis.issues) console.log(`  ${issue.level === 'error' ? '✗' : '!'} ${issue.message}`)
if (analysis.issues.some((i) => i.level === 'error')) {
  console.error(`✗ ${rel(designPath)} has errors; no SVG was written`)
  process.exit(1)
}

mkdirSync(svgDir, { recursive: true })
for (const name of readdirSync(svgDir)) if (/^\d+\.svg$/.test(name)) rmSync(join(svgDir, name))
set.markers.forEach((m, i) => writeFileSync(join(svgDir, `${markerNumber(i)}.svg`), renderMarkerSvg(m)))
writeFileSync(svgPath, renderMarkerSvg(design))
console.log(`✓ Wrote ${rel(svgPath)} and ${rel(svgDir)}/01–${markerNumber(set.markers.length - 1)}.svg`)
