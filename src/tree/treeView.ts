/**
 * The tree on the GPU: one instanced draw per kind of part, animated entirely in TSL.
 *
 * `grow` (0 → 1) drives the whole growth sequence; each instance reads its own birth and duration.
 * Wind and twinkle run on `time`, always. Nothing is updated per frame on the CPU except uniforms.
 */
import * as THREE from 'three/webgpu'
import {
  attribute,
  clamp,
  cos,
  cross,
  float,
  Fn,
  interleavedGradientNoise,
  length,
  mix,
  mx_noise_vec3,
  normalize,
  normalLocal,
  normalViewGeometry,
  positionLocal,
  pow,
  screenCoordinate,
  sin,
  smoothstep,
  step,
  time,
  uniform,
  vec3,
} from 'three/tsl'
import type { BallData, TreeData } from './generate.ts'
import { ballGeometry, needleTuftGeometry, starGeometry, woodGeometry } from './geometry.ts'
import type { TreeStyle } from './style.ts'

// TSL's node types are too deep for helper signatures; the helpers below take and return nodes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any

/** Rotates v by the unit quaternion q (xyzw). */
const qrot = (q: N, v: N): N => {
  const t = cross(q.xyz, v).mul(2)
  return v.add(t.mul(q.w)).add(cross(q.xyz, t))
}

/** 0 → 1 with a damped overshoot (needles). Matches `elastic` in timeline.ts. */
const elastic = (t: N): N => float(1).sub(pow(float(1).sub(t), 4).mul(cos(t.mul(1.75 * Math.PI))))
/** 0 → 1 with a ~30 % pop (ornaments, bulbs, star). Matches `pop` in timeline.ts. */
const popIn = (t: N): N => float(1).sub(pow(float(1).sub(t), 2).mul(cos(t.mul(2 * Math.PI))))

type FloatUniform = THREE.UniformNode<'float', number>
type ColorUniform = THREE.UniformNode<'color', THREE.Color>

export interface TreeUniforms {
  grow: FloatUniform
  /** 1 = fully shown, 0 = gone. In between, a dithered dissolve (no transparency sorting). */
  fade: FloatUniform
  windStrength: FloatUniform
  windSpeed: FloatUniform
  twinkleSpeed: FloatUniform
  needleDark: ColorUniform
  needleLight: ColorUniform
  bark: ColorUniform
}

export class TreeView {
  readonly root = new THREE.Group()
  readonly uniforms: TreeUniforms
  private readonly star = {
    center: uniform(new THREE.Vector3()),
    size: uniform(0.075),
    birth: uniform(0.9),
    duration: uniform(0.1),
    /** Turn about the trunk that makes the star face the camera (set by `update`). */
    yaw: uniform(0),
  }
  private readonly cameraLocal = new THREE.Vector3()
  private readonly base = {
    wood: woodGeometry(),
    needles: needleTuftGeometry(),
    ornament: ballGeometry(18, 12),
    bulb: ballGeometry(8, 6),
  }
  private readonly meshes: Record<'wood' | 'needles' | 'ornaments' | 'bulbs', THREE.Mesh>
  private readonly starMesh: THREE.Mesh
  data: TreeData | null = null

  constructor(style: TreeStyle) {
    const u: TreeUniforms = {
      grow: uniform(0),
      fade: uniform(1),
      windStrength: uniform(1),
      windSpeed: uniform(1),
      twinkleSpeed: uniform(1),
      needleDark: uniform(new THREE.Color()),
      needleLight: uniform(new THREE.Color()),
      bark: uniform(new THREE.Color()),
    }
    this.uniforms = u
    this.applyStyle(style)

    /** Wind: smooth noise drifting through the tree, stronger with height and towards branch tips. */
    const wind = (p: N): N => {
      const t = time.mul(u.windSpeed)
      const n = mx_noise_vec3(
        vec3(p.x.mul(2.2).add(t.mul(0.55)), p.y.mul(1.4).sub(t.mul(0.2)), p.z.mul(2.2).add(t.mul(0.3))),
      )
      const sway = sin(t.mul(0.8)).mul(0.35)
      const h = clamp(p.y, 0, 1.2)
      const reach = float(0.6).add(length(p.xz).mul(2))
      const w = h.mul(h).mul(reach).mul(u.windStrength).mul(0.02)
      return vec3(n.x.add(sway), n.y.mul(0.3), n.z.add(sway.mul(0.5))).mul(w)
    }

    // ---- wood: trunk, branches, side branches ---------------------------------------------------
    const woodMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 })
    woodMat.colorNode = u.bark
    woodMat.positionNode = Fn(() => {
      const base = attribute('iBase', 'vec3')
      const q = attribute('iQuat', 'vec4')
      const shape = attribute('iShape', 'vec4')
      const timing = attribute('iTiming', 'vec4')
      const g = smoothstep(timing.x, timing.x.add(timing.y), u.grow)
      // A bent branch's pieces share g; each grows over its own share of it.
      const gs = clamp(g.sub(timing.z).div(timing.w.sub(timing.z)), 0, 1)
      const p = positionLocal
      const radius = shape.x
        .mul(mix(1, shape.z, p.y))
        .mul(mix(0.3, 1, gs))
        .mul(step(1e-4, gs))
      const local = vec3(p.x.mul(radius), p.y.mul(gs).mul(shape.y), p.z.mul(radius))
      const world = base.add(qrot(q, local))
      normalLocal.assign(qrot(q, normalLocal))
      return world.add(wind(world))
    })()

    // ---- needle tufts ---------------------------------------------------------------------------
    const needleMat = new THREE.MeshStandardNodeMaterial({
      roughness: 0.75,
      metalness: 0,
      side: THREE.DoubleSide,
    })
    const needleShape = attribute('iShape', 'vec4')
    const needleInfo = attribute('aNeedle', 'vec2')
    needleMat.positionNode = Fn(() => {
      const base = attribute('iBase', 'vec3')
      const q = attribute('iQuat', 'vec4')
      const timing = attribute('iTiming', 'vec2')
      const t = clamp(u.grow.sub(timing.x).div(timing.y), 0, 1)
      const e = elastic(t)
      const local = vec3(0, needleInfo.x.mul(needleShape.y), 0).add(positionLocal.mul(needleShape.x)).mul(e)
      const world = base.add(qrot(q, local))
      // Foliage reads as a volume: bend each needle's normal towards "out of the crown".
      const outward = normalize(vec3(world.x, world.y.sub(0.45).mul(0.5).add(0.25), world.z))
      normalLocal.assign(normalize(mix(qrot(q, normalLocal), outward, 0.7)))
      return world.add(wind(world))
    })()
    // The normals already point out of the crown, so don't flip them on back faces.
    needleMat.normalNode = normalViewGeometry
    needleMat.colorNode = mix(
      u.needleDark,
      u.needleLight,
      clamp(needleShape.z.mul(0.75).add(needleInfo.y.mul(0.35)).sub(0.1), 0, 1),
    )

    // ---- ornaments and garland bulbs ------------------------------------------------------------
    const ballCenter = attribute('iCenter', 'vec3')
    const ballParams = attribute('iParams', 'vec4') // radius, phase, birth, duration
    const ballColor = attribute('iColor', 'vec3')
    const ballPosition = Fn(() => {
      const t = clamp(u.grow.sub(ballParams.z).div(ballParams.w), 0, 1)
      return ballCenter.add(positionLocal.mul(ballParams.x).mul(popIn(t))).add(wind(ballCenter))
    })
    const phaseAngle = ballParams.y.mul(2 * Math.PI)

    const ornamentMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.22, metalness: 0.55 })
    ornamentMat.positionNode = ballPosition()
    ornamentMat.colorNode = ballColor
    // Twinkle: short, bright glints at a per-ornament rate and phase.
    const twinkle = pow(
      sin(
        time
          .mul(u.twinkleSpeed)
          .mul(mix(1.5, 3, ballParams.y))
          .add(phaseAngle),
      )
        .mul(0.5)
        .add(0.5),
      16,
    )
    ornamentMat.emissiveNode = ballColor.mul(twinkle.mul(1.1).add(0.04))

    const bulbMat = new THREE.MeshBasicNodeMaterial()
    bulbMat.positionNode = ballPosition()
    const lit = smoothstep(ballParams.z, ballParams.z.add(ballParams.w), u.grow)
    const flicker = sin(time.mul(u.twinkleSpeed).mul(2.2).add(phaseAngle)).mul(0.3).add(0.85)
    bulbMat.colorNode = ballColor.mul(lit.mul(flicker).mul(2.6).add(0.08))

    // ---- star -----------------------------------------------------------------------------------
    const s = this.star
    const starT = clamp(u.grow.sub(s.birth).div(s.duration), 0, 1)
    const starMat = new THREE.MeshStandardNodeMaterial({ color: 0xffc94a, roughness: 0.3, metalness: 0.8 })
    starMat.positionNode = Fn(() => {
      // Spins in as it pops, then faces the viewer with a gentle sway, never showing its edge.
      const angle = float(1)
        .sub(starT)
        .mul(2 * Math.PI)
        .add(s.yaw)
        .add(sin(time.mul(0.7)).mul(0.25))
      const c = cos(angle)
      const sn = sin(angle)
      const turn = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(sn)), v.y, v.z.mul(c).sub(v.x.mul(sn)))
      normalLocal.assign(turn(normalLocal))
      return s.center.add(turn(positionLocal).mul(s.size).mul(popIn(starT))).add(wind(s.center))
    })()
    const flash = pow(sin(starT.mul(Math.PI)), 2).mul(5)
    starMat.emissiveNode = vec3(1, 0.72, 0.25)
      .mul(
        float(0.5)
          .add(sin(time.mul(1.6)).mul(0.15))
          .add(flash),
      )
      .mul(step(1e-4, starT))

    // Fading: each pixel survives while its noise value is below `fade`.
    const dissolve = interleavedGradientNoise(screenCoordinate).lessThan(u.fade)
    const mesh = (material: THREE.NodeMaterial, geometry: THREE.BufferGeometry) => {
      material.maskNode = dissolve
      const m = new THREE.Mesh(geometry, material)
      m.frustumCulled = false
      this.root.add(m)
      return m
    }
    const empty = () => new THREE.InstancedBufferGeometry()
    this.meshes = {
      wood: mesh(woodMat, empty()),
      needles: mesh(needleMat, empty()),
      ornaments: mesh(ornamentMat, empty()),
      bulbs: mesh(bulbMat, empty()),
    }
    this.starMesh = mesh(starMat, starGeometry())
  }

  /** Call once per frame before rendering: turns the star towards the camera. */
  update(camera: THREE.Camera) {
    this.root.updateWorldMatrix(true, false)
    const c = this.root.worldToLocal(camera.getWorldPosition(this.cameraLocal))
    const center = this.star.center.value
    this.star.yaw.value = Math.atan2(c.x - center.x, c.z - center.z)
  }

  /** Colours and motion settings; cheap, no rebuild. */
  applyStyle(style: TreeStyle) {
    const u = this.uniforms
    u.needleDark.value.set(style.needleDark)
    u.needleLight.value.set(style.needleLight)
    u.bark.value.set(style.bark)
    u.windStrength.value = style.windStrength
    u.windSpeed.value = style.windSpeed
    u.twinkleSpeed.value = style.twinkleSpeed
  }

  setTree(data: TreeData) {
    this.data = data
    const { wood, needles, ornaments, bulbs, star } = data
    this.replace('wood', this.base.wood, wood.count, {
      iBase: [wood.base, 3],
      iQuat: [wood.quat, 4],
      iShape: [wood.shape, 4],
      iTiming: [wood.timing, 4],
    })
    this.replace('needles', this.base.needles, needles.count, {
      iBase: [needles.base, 3],
      iQuat: [needles.quat, 4],
      iShape: [needles.shape, 4],
      iTiming: [needles.timing, 2],
    })
    this.replace('ornaments', this.base.ornament, ornaments.count, ballAttributes(ornaments))
    this.replace('bulbs', this.base.bulb, bulbs.count, ballAttributes(bulbs))
    this.star.center.value.set(...star.center)
    this.star.size.value = star.size
    this.star.birth.value = star.birth
    this.star.duration.value = star.duration
  }

  /** Triangles drawn at full growth. */
  get triangles(): number {
    let total = 0
    for (const m of [...Object.values(this.meshes), this.starMesh]) {
      const g = m.geometry
      const per = (g.index ? g.index.count : g.attributes.position.count) / 3
      total +=
        per *
        ((g as THREE.InstancedBufferGeometry).isInstancedBufferGeometry
          ? (g as THREE.InstancedBufferGeometry).instanceCount
          : 1)
    }
    return total
  }

  dispose() {
    for (const m of [...Object.values(this.meshes), this.starMesh]) {
      m.geometry.dispose()
      ;(m.material as THREE.Material).dispose()
    }
    for (const g of Object.values(this.base)) g.dispose()
  }

  private replace(
    key: keyof TreeView['meshes'],
    base: THREE.BufferGeometry,
    count: number,
    attributes: Record<string, [Float32Array, number]>,
  ) {
    const mesh = this.meshes[key]
    mesh.geometry.dispose()
    // copy() clones the base attributes, so disposing this geometry later never frees shared buffers.
    const g = new THREE.InstancedBufferGeometry().copy(base as THREE.InstancedBufferGeometry)
    for (const [name, [array, size]] of Object.entries(attributes))
      g.setAttribute(name, new THREE.InstancedBufferAttribute(array, size))
    g.instanceCount = count
    mesh.geometry = g
    mesh.visible = count > 0
  }
}

function ballAttributes(balls: BallData): Record<string, [Float32Array, number]> {
  // Colours are stored as sRGB; shaders work in linear.
  const linear = new Float32Array(balls.color.length)
  const c = new THREE.Color()
  for (let i = 0; i < balls.count; i++) {
    c.setRGB(balls.color[i * 3], balls.color[i * 3 + 1], balls.color[i * 3 + 2], THREE.SRGBColorSpace)
    linear.set([c.r, c.g, c.b], i * 3)
  }
  return { iCenter: [balls.center, 3], iParams: [balls.params, 4], iColor: [linear, 3] }
}
