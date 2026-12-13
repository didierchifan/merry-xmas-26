/** The rear camera as a <video>, with the ways it can fail named so the UI can explain them. */

export type CameraProblem = 'insecure' | 'unsupported' | 'denied' | 'not-found' | 'in-use' | 'failed'

export class CameraError extends Error {
  readonly problem: CameraProblem
  constructor(problem: CameraProblem, message: string) {
    super(message)
    this.name = 'CameraError'
    this.problem = problem
  }
}

export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!window.isSecureContext)
    throw new CameraError('insecure', 'The camera only works on pages served over https://')
  if (!navigator.mediaDevices?.getUserMedia)
    throw new CameraError('unsupported', 'This browser cannot use the camera')

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
    })
  } catch (err) {
    const name = (err as DOMException).name
    if (name === 'NotAllowedError' || name === 'SecurityError')
      throw new CameraError('denied', 'Camera access was blocked')
    if (name === 'NotFoundError' || name === 'OverconstrainedError')
      throw new CameraError('not-found', 'No camera was found')
    if (name === 'NotReadableError' || name === 'AbortError')
      throw new CameraError('in-use', 'The camera is in use by another app')
    throw new CameraError('failed', (err as Error).message || 'The camera could not start')
  }

  video.muted = true
  video.playsInline = true
  video.setAttribute('playsinline', '')
  video.srcObject = stream
  await video.play()
  if (!video.videoWidth) await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }))
  return stream
}

export function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((t) => t.stop())
}
