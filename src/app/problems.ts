/**
 * What to tell the person when the camera or the 3D view can't start, and what the button does.
 * Settings paths differ between iPhone and Android, so the copy is per platform.
 */
import type { CameraProblem } from '../tracking/cameraProblems.ts'

export type Problem = CameraProblem | 'no-3d' | 'load-failed'
export type Platform = 'ios' | 'android' | 'other'

export interface ProblemCopy {
  title: string
  body: string
  /** retry: the Start button says "Try again". copy-link: it copies the page link instead. */
  action: 'retry' | 'copy-link'
}

/** Only used to pick which settings path to describe; everything else uses feature checks. */
export function platformOf(userAgent: string, maxTouchPoints: number): Platform {
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'ios'
  // iPadOS reports itself as a Mac; a touch screen gives it away.
  if (/Macintosh/.test(userAgent) && maxTouchPoints > 1) return 'ios'
  if (/Android/.test(userAgent)) return 'android'
  return 'other'
}

const BROWSER: Record<Platform, string> = { ios: 'Safari', android: 'Chrome', other: 'Safari or Chrome' }

export function problemCopy(problem: Problem, platform: Platform): ProblemCopy {
  switch (problem) {
    case 'denied':
      return {
        title: 'Camera access is off',
        body:
          platform === 'ios'
            ? 'In Safari, tap aA in the address bar, then Website Settings → Camera → Allow. Then tap Try again.'
            : platform === 'android'
              ? 'Tap the icon at the left of the address bar, then Permissions → Camera → Allow. Then tap Try again.'
              : 'Allow the camera in your browser’s settings for this site, then tap Try again.',
        action: 'retry',
      }
    case 'not-found':
      return {
        title: 'No camera found',
        body: 'Open this page on a phone: scan the QR code on the front of your card.',
        action: 'retry',
      }
    case 'in-use':
      return {
        title: 'The camera is busy',
        body: 'Another app is using it. Close that app, then tap Try again.',
        action: 'retry',
      }
    case 'insecure':
      return {
        title: 'This link can’t use the camera',
        body: 'The camera only works on secure (https://) pages. Scan the QR code on your card again.',
        action: 'retry',
      }
    case 'unsupported':
      return {
        title: 'This browser can’t use the camera',
        body: `Copy the link and open it in ${BROWSER[platform]}.`,
        action: 'copy-link',
      }
    case 'no-3d':
      return {
        title: 'This browser can’t show the tree',
        body: `It needs 3D graphics this browser doesn’t offer. Copy the link and open it in ${BROWSER[platform]}, or update your browser.`,
        action: 'copy-link',
      }
    case 'load-failed':
      return {
        title: 'The tree didn’t load',
        body: 'Check your internet connection, then tap Try again.',
        action: 'retry',
      }
    case 'failed':
      return {
        title: 'The camera didn’t start',
        body: 'Tap Try again. If it keeps failing, close the browser and scan your card again.',
        action: 'retry',
      }
  }
}
