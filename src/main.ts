/**
 * The card page, `/c/:id`: greeting and Start, then the camera screen where the tree grows.
 *
 * Start opens the camera screen at once and asks for the camera while the 3D code (fetched in the
 * background since the page loaded) finishes arriving. Any failure goes back to the greeting with
 * a message that says what to do.
 */
import './style.css'
import { createARShell } from './app/arShell.ts'
import { DEFAULT_SEED, fetchCard, greetingFor } from './app/greeting.ts'
import { STARTING_HINT } from './app/hints.ts'
import { createLanding } from './app/landing.ts'
import { platformOf, problemCopy, type Problem, type ProblemCopy } from './app/problems.ts'
import type { TreeRun } from './app/treeRun.ts'
import { cardIdFromPath } from './route.ts'
import { CameraError, openCamera, stopStream } from './tracking/camera.ts'

const id = cardIdFromPath(location.pathname)
const seed = id ?? DEFAULT_SEED
const platform = platformOf(navigator.userAgent, navigator.maxTouchPoints)
const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
const LANDING_THEME = themeColor?.content ?? '#0f1f17'
/** Let the greeting finish arriving before the shader compile takes the main thread. */
const WARM_UP_AFTER_MS = 600

async function main() {
  const greeting = greetingFor(id ? await fetchCard(id) : null)
  document.title = greeting.title

  const landing = createLanding(greeting)
  const shell = createARShell(greeting)
  document.querySelector('#app')!.replaceChildren(landing.el, shell.el)
  performance.mark('landing-shown')

  // The 3D code is the big download: start it now, while the greeting is being read.
  let treeModule: Promise<typeof import('./app/treeRun.ts')> | null = null
  const loadTree = () =>
    (treeModule ??= import('./app/treeRun.ts').catch((err) => {
      treeModule = null
      throw err
    }))
  const shownAt = performance.now()

  let run: TreeRun | null = null
  let stream: MediaStream | null = null
  let wakeLock: WakeLockSentinel | null = null
  /** Bumped on every start and close, so a start that was closed halfway stops quietly. */
  let attempt = 0

  const showCamera = (shown: boolean) => {
    shell.el.hidden = !shown
    landing.el.hidden = shown
    document.documentElement.classList.toggle('camera-open', shown)
    if (themeColor) themeColor.content = shown ? '#000000' : LANDING_THEME
  }

  const keepAwake = async () => {
    try {
      wakeLock = (await navigator.wakeLock?.request('screen')) ?? null
    } catch {
      // Not allowed (low battery, or not supported): the screen may dim, nothing else changes.
    }
  }

  /** A camera stream that opened after the screen was closed. */
  const dropStream = (s: MediaStream) => {
    stopStream(s)
    if (shell.video.srcObject === s) shell.video.srcObject = null
  }

  const stopCamera = () => {
    attempt++
    run?.stop()
    stopStream(stream)
    stream = null
    shell.video.srcObject = null
    void wakeLock?.release().catch(() => {})
    wakeLock = null
  }

  let problem: ProblemCopy | null = null
  const fail = (kind: Problem) => {
    stopCamera()
    if (history.state?.screen === 'camera') history.back()
    showCamera(false)
    problem = problemCopy(kind, platform)
    landing.showProblem(problem)
    landing.setBusy(false)
    landing.button.focus({ preventScroll: true })
  }

  async function start() {
    const mine = ++attempt
    landing.setBusy(true)
    shell.setHint(STARTING_HINT)
    shell.showMessage(false)
    showCamera(true)
    history.pushState({ screen: 'camera' }, '')
    shell.close.focus({ preventScroll: true })
    let opened: MediaStream
    try {
      opened = await openCamera(shell.video)
    } catch (err) {
      if (mine === attempt) fail(err instanceof CameraError ? err.problem : 'failed')
      return
    }
    if (mine !== attempt) return dropStream(opened)
    stream = opened
    let mod: typeof import('./app/treeRun.ts')
    try {
      mod = await loadTree()
    } catch {
      if (mine === attempt) fail('load-failed')
      return
    }
    if (mine !== attempt) return
    run ??= new mod.TreeRun(shell, seed)
    try {
      await run.start()
    } catch (err) {
      if (mine === attempt) fail(err instanceof mod.No3DError ? 'no-3d' : 'failed')
      return
    }
    if (mine !== attempt) return
    problem = null
    landing.showProblem(null)
    landing.setBusy(false)
    void keepAwake()
  }

  function closeCamera() {
    if (shell.el.hidden) return
    stopCamera()
    showCamera(false)
    landing.setBusy(false)
    landing.button.focus({ preventScroll: true })
  }

  // Once it's here, build the scene and compile its shaders while the greeting is being read, so
  // Start doesn't wait for it and the growth doesn't stutter. (After the greeting's own entrance,
  // which the compile would otherwise interrupt.) A browser that can't do 3D is told so right away.
  loadTree()
    .then(async (mod) => {
      const wait = WARM_UP_AFTER_MS - (performance.now() - shownAt)
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      run ??= new mod.TreeRun(shell, seed)
      await run.warmUp()
      performance.mark('tree-ready')
    })
    .catch((err: Error) => {
      if (err.name !== 'No3DError' || !shell.el.hidden) return
      problem = problemCopy('no-3d', platform)
      landing.showProblem(problem)
    })

  landing.button.addEventListener('click', async () => {
    if (landing.action !== 'copy-link' || !problem) return void start()
    const shown = problem
    try {
      await navigator.clipboard.writeText(location.href)
      landing.button.textContent = 'Link copied'
      setTimeout(() => problem === shown && landing.showProblem(shown), 2000)
    } catch {
      // No clipboard: show the link so it can be copied by hand.
      landing.showProblem({ ...shown, body: `${shown.body} The link: ${location.href}` })
    }
  })

  // Closing goes through history, so the phone's back button closes the camera too.
  shell.close.addEventListener('click', (e) => {
    e.stopPropagation()
    if (history.state?.screen === 'camera') history.back()
    else closeCamera()
  })
  window.addEventListener('popstate', closeCamera)

  // Tap anywhere on the grown tree (or the message's button) to grow it again.
  shell.el.addEventListener('click', () => run?.regrow())

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !stream || shell.el.hidden) return
    // Phones may stop the camera while the page is in the background: reopen it if so.
    const mine = attempt
    if (stream.getVideoTracks().every((t) => t.readyState === 'ended')) {
      try {
        const next = await openCamera(shell.video)
        if (mine !== attempt) return dropStream(next)
        stream = next
        await run?.start()
      } catch (err) {
        if (mine === attempt) fail(err instanceof CameraError ? err.problem : 'failed')
        return
      }
    } else if (shell.video.paused) {
      await shell.video.play().catch(() => {})
    }
    if (!wakeLock || wakeLock.released) void keepAwake()
  })

  window.addEventListener('pagehide', () => stopCamera())
}

void main()
