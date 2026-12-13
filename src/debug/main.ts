import '../style.css'
import rawDesign from '../../marker/marker.json'
import { analyzeMarker, markerSvgGroup, parseMarkerDesign } from '../marker/design.ts'
import { DEFAULT_VERTICAL_FOV_DEG } from '../tracking/fov.ts'

// Phase 0: shows the marker the app will track. Tracking (Phase 2) and the tree (Phase 3) land here.
const root = document.querySelector<HTMLElement>('#debug')!
const design = parseMarkerDesign(rawDesign)
const a = analyzeMarker(design)
const f = design.footprintMm

root.innerHTML = `
  <h1>Debug</h1>
  <figure class="marker">
    <svg viewBox="0 0 ${f} ${f}" role="img" aria-label="AR marker ${design.name}">${markerSvgGroup(design)}</svg>
  </figure>
  <dl class="stats">
    <dt>Marker</dt><dd>${design.name}</dd>
    <dt>Size</dt><dd>${design.sizeMm} mm, ${design.marginMm} mm margin</dd>
    <dt>Rotation gap</dt><dd>${a.rotationDistance} bits</dd>
    <dt>Default FOV</dt><dd>${DEFAULT_VERTICAL_FOV_DEG}° vertical</dd>
  </dl>
`
