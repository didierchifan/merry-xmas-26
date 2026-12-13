/** Base meshes for the tree's instances. Each is built once; instances place and grow them. */
import * as THREE from 'three/webgpu'
import { mulberry32 } from '../random.ts'

/** Unit cylinder standing on the origin: radius 1, height 1 along +Y. */
export function woodGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, 7, 1, false)
  g.translate(0, 0.5, 0)
  g.deleteAttribute('uv')
  return g
}

/**
 * A tuft of needles around a short stretch of branch along +Y. Each needle is one thin triangle
 * leaning forward from the branch. `position` is the needle's own shape (length 1); `aNeedle.x` says
 * where along the stretch it sits (0–1) and `aNeedle.y` is 0 at the needle's base and 1 at its tip,
 * so the shader can scale needle length and tuft length independently.
 */
export function needleTuftGeometry(rings = 3, perRing = 5): THREE.BufferGeometry {
  const rand = mulberry32(7)
  const positions: number[] = []
  const normals: number[] = []
  const needle: number[] = []
  const lean = (38 * Math.PI) / 180
  for (let r = 0; r < rings; r++) {
    const along = (r + 0.5) / rings
    const offset = ((r % 2) * Math.PI) / perRing
    for (let k = 0; k < perRing; k++) {
      const az = offset + (k * 2 * Math.PI) / perRing + (rand() - 0.5) * 0.5
      const tilt = lean + (rand() - 0.5) * 0.35
      const len = 0.85 + rand() * 0.3
      const radial = [Math.cos(az), 0, Math.sin(az)]
      const tangent = [-Math.sin(az), 0, Math.cos(az)]
      const dir = [radial[0] * Math.cos(tilt), Math.sin(tilt), radial[2] * Math.cos(tilt)]
      const halfWidth = 0.045
      const v0 = [0, 1, 2].map((i) => tangent[i] * halfWidth + radial[i] * 0.02)
      const v1 = [0, 1, 2].map((i) => -tangent[i] * halfWidth + radial[i] * 0.02)
      const v2 = dir.map((d) => d * len)
      const e1 = new THREE.Vector3(v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2])
      const e2 = new THREE.Vector3(v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2])
      const n = e1.cross(e2).normalize()
      positions.push(...v0, ...v1, ...v2)
      for (let i = 0; i < 3; i++) normals.push(n.x, n.y, n.z)
      needle.push(along, 0, along, 0, along, 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  g.setAttribute('aNeedle', new THREE.Float32BufferAttribute(needle, 2))
  return g
}

export function ballGeometry(widthSegments: number, heightSegments: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, widthSegments, heightSegments)
  g.deleteAttribute('uv')
  return g
}

/** Five-pointed star, point up, about 2 units across, centred on the origin, facing +Z. */
export function starGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.45 : 1
    const a = Math.PI / 2 + (i * Math.PI) / 5
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  shape.closePath()
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.08,
    bevelSegments: 2,
    curveSegments: 1,
  })
  g.translate(0, 0, -0.11)
  g.deleteAttribute('uv')
  return g
}
