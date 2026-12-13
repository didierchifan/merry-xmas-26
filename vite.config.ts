import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import basicSsl from '@vitejs/plugin-basic-ssl'
import * as prettier from 'prettier'
import QRCode from 'qrcode'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const TREE_STYLE_FILE = 'src/tree/tree-style.json'

/**
 * Dev only: the tree lab's Save button POSTs `{ seed, style }` here and it is written to
 * TREE_STYLE_FILE, which the app imports. The app clamps every value again when it loads it.
 */
function treeLabSave(): Plugin {
  const file = resolve(import.meta.dirname, TREE_STYLE_FILE)
  return {
    name: 'tree-lab-save',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__lab/tree-style', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.end()
          return
        }
        let body = ''
        req.setEncoding('utf8')
        req.on('data', (chunk: string) => {
          body += chunk
          if (body.length > 64_000) req.destroy()
        })
        req.on('end', async () => {
          try {
            const parsed: unknown = JSON.parse(body)
            const { seed, style } = (parsed ?? {}) as { seed?: unknown; style?: unknown }
            if (typeof seed !== 'string' || !style || typeof style !== 'object' || Array.isArray(style))
              throw new Error('Expected { "seed": string, "style": object }')
            // Written the way Prettier would, so `npm run check` stays clean after a save.
            const options = await prettier.resolveConfig(file)
            await writeFile(
              file,
              await prettier.format(JSON.stringify({ seed, style }), { ...options, filepath: file }),
            )
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ path: TREE_STYLE_FILE }))
          } catch (err) {
            res.statusCode = 400
            res.end((err as Error).message)
          }
        })
      })
    },
    // The lab already shows what it just saved; don't reload the page because the file changed.
    handleHotUpdate(ctx) {
      if (ctx.file === file) return []
    },
  }
}

/** Prints a QR code of the debug page's network URL, so a phone on the same Wi-Fi can open it. */
function phoneQr(): Plugin {
  return {
    name: 'phone-qr',
    apply: 'serve',
    configureServer(server) {
      server.httpServer?.once('listening', () => {
        setTimeout(async () => {
          const base = server.resolvedUrls?.network[0]
          if (!base) return
          const url = `${base}debug.html`
          const qr = await QRCode.toString(url, { type: 'terminal', small: true })
          server.config.logger.info(
            `\n  Open ${url} on your phone (same Wi-Fi), then accept the certificate warning:\n${qr}`,
          )
        }, 50)
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  // `npm run dev:phone`: https on the local network (cameras need a secure page) + a QR code to open it.
  plugins: mode === 'phone' ? [basicSsl(), phoneQr(), treeLabSave()] : [treeLabSave()],
  server: mode === 'phone' ? { host: true } : {},
  build: {
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        debug: resolve(import.meta.dirname, 'debug.html'),
      },
    },
  },
  worker: { format: 'es' as const },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
}))
