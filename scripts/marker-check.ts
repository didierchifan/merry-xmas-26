/**
 * npm run marker:check
 * Validates marker/marker.json, prints its metrics, and writes marker/marker.svg at true size.
 * Exits 1 if the design has errors (the SVG is not written in that case).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import {
  analyzeMarker,
  MarkerDesignError,
  parseMarkerDesign,
  renderMarkerSvg,
  type MarkerDesign,
} from '../src/marker/design.ts'
import { DEFAULT_VERTICAL_FOV_DEG, focalLengthPx } from '../src/tracking/fov.ts'

const root = resolve(import.meta.dirname, '..')
const designPath = resolve(root, 'marker/marker.json')
const svgPath = resolve(root, 'marker/marker.svg')
const rel = (p: string) => relative(process.cwd(), p) || p

function load(): MarkerDesign {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(designPath, 'utf8'))
  } catch (err) {
    console.error(`✗ Could not read ${rel(designPath)}: ${(err as Error).message}`)
    process.exit(1)
  }
  try {
    return parseMarkerDesign(raw)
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

const design = load()
const a = analyzeMarker(design)
const pct = (v: number) => `${Math.round(v * 100)}%`

console.log(`Marker "${design.name}" (${rel(designPath)})`)
console.log(preview(design))
console.log(
  [
    `  grid          ${design.gridCells}×${design.gridCells} cells (${design.n}×${design.n} bits + ${design.borderCells}-cell border), ${design.cellMm.toFixed(2)} mm per cell`,
    `  printed       ${design.sizeMm} mm black square + ${design.marginMm} mm white margin = ${design.footprintMm} mm footprint`,
    `  black bits    ${a.blackBits}/${design.n * design.n} (${pct(a.blackRatio)})`,
    `  rotation gap  ${a.rotationDistance} bits → orientation survives up to ${a.correctableBits} misread bits`,
    `  detail        ${a.transitions} bit transitions, largest same-colour blob ${a.largestBlob} cells`,
  ].join('\n'),
)

// How many camera pixels each cell covers, head-on, at the default FOV.
const heights = [480, 720, 960]
console.log(`  px per cell   (head-on, ${DEFAULT_VERTICAL_FOV_DEG}° vertical FOV; ≥ 4 px reads reliably)`)
console.log(`    frame height ${heights.map((h) => `${h} px`.padStart(8)).join('')}`)
for (const distM of [0.2, 0.35, 0.5]) {
  const cells = heights.map((h) => ((focalLengthPx(h) * design.cellMm) / 1000 / distM).toFixed(1).padStart(8))
  console.log(`    at ${String(distM * 100).padStart(2)} cm     ${cells.join('')}`)
}

for (const issue of a.issues) console.log(`  ${issue.level === 'error' ? '✗' : '!'} ${issue.message}`)
if (a.issues.some((i) => i.level === 'error')) {
  console.error(`✗ ${rel(designPath)} has errors; ${rel(svgPath)} was not written`)
  process.exit(1)
}

writeFileSync(svgPath, renderMarkerSvg(design))
console.log(`✓ Wrote ${rel(svgPath)}`)
