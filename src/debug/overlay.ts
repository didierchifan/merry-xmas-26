/**
 * three.js layer for the tracking debug view: axes, the 40 mm marker square, its 50 mm white margin
 * and the card outline, all placed at the tracked pose.
 */
import * as THREE from 'three/webgpu'
import { CARD_HEIGHT_MM, CARD_WIDTH_MM } from '../card/geometry.ts'
import type { CameraModel } from '../tracking/fov.ts'
import { poseToThreeMatrix } from '../tracking/pose.ts'
import type { TrackedPose } from '../tracking/poseTracker.ts'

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
  line.renderOrder = 1
  return line
}

export interface Overlay {
  readonly backend: string
  resize(width: number, height: number, pixelRatio: number): void
  render(model: CameraModel, pose: TrackedPose | null): void
}

export async function createOverlay(
  canvas: HTMLCanvasElement,
  markerSizeM: number,
  marginM: number,
): Promise<Overlay> {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, alpha: true })
  await renderer.init()
  renderer.setClearColor(0x000000, 0)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(50, 1, 0.005, 20)
  const anchor = new THREE.Group()
  anchor.matrixAutoUpdate = false
  anchor.visible = false
  scene.add(anchor)

  const axes = new THREE.AxesHelper(0.03)
  axes.renderOrder = 2
  ;(axes.material as THREE.Material).depthTest = false
  anchor.add(axes)
  anchor.add(rectLoop(markerSizeM, markerSizeM, 0x39ff88))
  anchor.add(rectLoop(markerSizeM + 2 * marginM, markerSizeM + 2 * marginM, 0xffffff, 0.5))
  anchor.add(rectLoop(CARD_WIDTH_MM / 1000, CARD_HEIGHT_MM / 1000, 0xffc233, 0.8))

  const matrix = new Array<number>(16)
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2'

  return {
    backend,
    resize(width, height, pixelRatio) {
      renderer.setPixelRatio(pixelRatio)
      renderer.setSize(width, height, false)
    },
    render(model, pose) {
      // Both numbers come from fov.ts, like the pose solver's focal length.
      if (camera.fov !== model.viewFovDeg || camera.aspect !== model.aspect) {
        camera.fov = model.viewFovDeg
        camera.aspect = model.aspect
        camera.updateProjectionMatrix()
      }
      anchor.visible = pose !== null
      if (pose) {
        anchor.matrix.fromArray(poseToThreeMatrix(pose.R, pose.t, matrix))
        anchor.matrixWorldNeedsUpdate = true
      }
      renderer.render(scene, camera)
    },
  }
}
