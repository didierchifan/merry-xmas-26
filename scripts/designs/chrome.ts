/**
 * Just enough of the Chrome DevTools Protocol to render pages and print PDFs with a local Chrome,
 * over Node's built-in WebSocket (no Puppeteer download).
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
]

export function findChrome(): string | undefined {
  const fromEnv = process.env.CHROME_PATH
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : undefined
  return CHROME_PATHS.find((p) => existsSync(p))
}

type Params = Record<string, unknown>
interface Message {
  id?: number
  method?: string
  sessionId?: string
  params?: Params
  result?: Params
  error?: { message: string }
}

export class Page {
  private readonly browser: Browser
  private readonly sessionId: string

  constructor(browser: Browser, sessionId: string) {
    this.browser = browser
    this.sessionId = sessionId
  }

  send<T = Params>(method: string, params: Params = {}): Promise<T> {
    return this.browser.send<T>(method, params, this.sessionId)
  }

  async goto(url: string): Promise<void> {
    const loaded = this.browser.once('Page.loadEventFired', this.sessionId)
    await this.send('Page.navigate', { url })
    await loaded
  }

  /** Evaluates an expression in the page; promises are awaited. */
  async evaluate<T>(expression: string): Promise<T> {
    const r = await this.send<{
      result: { value: T }
      exceptionDetails?: { text: string; exception?: { description?: string } }
    }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }

  /** Reads a stream handle (e.g. printToPDF's) to the end. */
  async readStream(handle: string): Promise<Buffer> {
    const chunks: Buffer[] = []
    for (;;) {
      const r = await this.send<{ data: string; base64Encoded?: boolean; eof: boolean }>('IO.read', {
        handle,
        size: 1 << 20,
      })
      chunks.push(Buffer.from(r.data, r.base64Encoded ? 'base64' : 'utf8'))
      if (r.eof) break
    }
    await this.send('IO.close', { handle })
    return Buffer.concat(chunks)
  }
}

export class Browser {
  private readonly proc: ChildProcess
  private readonly profile: string
  private readonly ws: WebSocket
  private nextId = 1
  private readonly pending = new Map<number, { resolve: (v: Params) => void; reject: (e: Error) => void }>()
  private readonly listeners = new Set<(m: Message) => void>()

  private constructor(proc: ChildProcess, profile: string, ws: WebSocket) {
    this.proc = proc
    this.profile = profile
    this.ws = ws
    ws.addEventListener('message', (e) => {
      const msg = JSON.parse(String(e.data)) as Message
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id)
        if (!p) return
        this.pending.delete(msg.id)
        if (msg.error) p.reject(new Error(msg.error.message))
        else p.resolve(msg.result ?? {})
      } else for (const l of this.listeners) l(msg)
    })
  }

  static async launch(executable: string): Promise<Browser> {
    const profile = mkdtempSync(join(tmpdir(), 'mcar-chrome-'))
    const proc = spawn(
      executable,
      [
        '--headless=new',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--hide-scrollbars',
        '--mute-audio',
        '--allow-file-access-from-files',
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    )
    const url = await new Promise<string>((resolve, reject) => {
      let log = ''
      const timer = setTimeout(() => reject(new Error(`Chrome did not start:\n${log}`)), 30_000)
      proc.stderr?.on('data', (d: Buffer) => {
        log += d.toString()
        const m = log.match(/DevTools listening on (ws:\/\/\S+)/)
        if (m) {
          clearTimeout(timer)
          resolve(m[1])
        }
      })
      proc.on('error', (err) => {
        clearTimeout(timer)
        reject(err)
      })
      proc.on('exit', (code) => {
        clearTimeout(timer)
        reject(new Error(`Chrome exited (${code}):\n${log}`))
      })
    })
    const ws = new WebSocket(url)
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve())
      ws.addEventListener('error', () => reject(new Error(`Could not connect to Chrome at ${url}`)))
    })
    return new Browser(proc, profile, ws)
  }

  send<T = Params>(method: string, params: Params = {}, sessionId?: string): Promise<T> {
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: Params) => void, reject })
      this.ws.send(JSON.stringify({ id, method, params, sessionId }))
    })
  }

  once(method: string, sessionId?: string): Promise<Params> {
    return new Promise((resolve) => {
      const l = (m: Message) => {
        if (m.method === method && m.sessionId === sessionId) {
          this.listeners.delete(l)
          resolve(m.params ?? {})
        }
      }
      this.listeners.add(l)
    })
  }

  async newPage(): Promise<Page> {
    const { targetId } = await this.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await this.send<{ sessionId: string }>('Target.attachToTarget', {
      targetId,
      flatten: true,
    })
    const page = new Page(this, sessionId)
    await page.send('Page.enable')
    return page
  }

  async close(): Promise<void> {
    try {
      await this.send('Browser.close')
    } catch {
      // Already gone.
    }
    this.ws.close()
    if (this.proc.exitCode === null)
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          this.proc.kill('SIGKILL')
          resolve()
        }, 5000)
        this.proc.once('exit', () => {
          clearTimeout(t)
          resolve()
        })
      })
    rmSync(this.profile, { recursive: true, force: true })
  }
}
