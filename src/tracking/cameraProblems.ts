/** The ways opening the camera can fail (see camera.ts). DOM-free, so pure code and tests can use it. */
export const CAMERA_PROBLEMS = ['insecure', 'unsupported', 'denied', 'not-found', 'in-use', 'failed'] as const
export type CameraProblem = (typeof CAMERA_PROBLEMS)[number]
