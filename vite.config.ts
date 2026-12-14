import { readFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import basicSsl from '@vitejs/plugin-basic-ssl'
import * as prettier from 'prettier'
import QRCode from 'qrcode'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { basePath, parseCardsFile, type CardEntry } from './src/cards.ts'
import { CARD_ID_SOURCE } from './src/route.ts'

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

/**
 * Publishes each card's greeting as `<base>cards/<id>.json` (name and message only): emitted into
 * the build, served from cards.json in dev. The page fetches only its own card, so one card's link
 * doesn't carry every other name and message in its JavaScript.
 */
function cardsData(): Plugin {
  const file = resolve(import.meta.dirname, 'cards.json')
  const load = async () => parseCardsFile(JSON.parse(await readFile(file, 'utf8')))
  const greeting = (card: CardEntry) =>
    JSON.stringify({ name: card.name, ...(card.message ? { message: card.message } : {}) })
  const path = new RegExp(`^/(${CARD_ID_SOURCE})\\.json$`)
  return {
    name: 'cards-data',
    configureServer(server) {
      // Mounted under the base: this runs before Vite's own middleware strips it from the URL.
      server.middlewares.use(`${server.config.base}cards`, async (req, res, next) => {
        const id = path.exec(req.url?.split('?')[0] ?? '')?.[1]
        if (!id) return next()
        try {
          const card = (await load()).cards.find((c) => c.id === id)
          res.statusCode = card ? 200 : 404
          res.setHeader('content-type', 'application/json')
          res.setHeader('cache-control', 'no-store')
          res.end(card ? greeting(card) : '{}')
        } catch (err) {
          next(err)
        }
      })
    },
    async generateBundle() {
      for (const card of (await load()).cards)
        this.emitFile({ type: 'asset', fileName: `cards/${card.id}.json`, source: greeting(card) })
    },
  }
}

/**
 * Prints a QR code of the first card's page on the network URL, so a phone on the same Wi-Fi can
 * open it the way a printed card would, plus the debug page's address.
 */
function phoneQr(): Plugin {
  return {
    name: 'phone-qr',
    apply: 'serve',
    configureServer(server) {
      server.httpServer?.once('listening', () => {
        setTimeout(async () => {
          const base = server.resolvedUrls?.network[0]
          if (!base) return
          const cards = parseCardsFile(
            JSON.parse(await readFile(resolve(import.meta.dirname, 'cards.json'), 'utf8')),
          )
          const url = `${base}c/${cards.cards[0].id}`
          const qr = await QRCode.toString(url, { type: 'terminal', small: true })
          server.config.logger.info(
            `\n  Open ${url} on your phone (same Wi-Fi), then accept the certificate warning:\n${qr}` +
              `  Debug page: ${base}debug.html\n`,
          )
        }, 50)
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  // Served from the path in cards.json's baseUrl (`/merry-x-mas/` for https://didierchifan.com/merry-x-mas),
  // so the links on the printed cards and the built app's URLs always agree. vercel.json repeats it.
  base: basePath(
    parseCardsFile(JSON.parse(readFileSync(resolve(import.meta.dirname, 'cards.json'), 'utf8'))).baseUrl,
  ),
  // `npm run dev:phone`: https on the local network (cameras need a secure page) + a QR code to open it.
  plugins:
    mode === 'phone' ? [basicSsl(), phoneQr(), treeLabSave(), cardsData()] : [treeLabSave(), cardsData()],
  server: mode === 'phone' ? { host: true } : {},
  build: {
    // three.js is one ~850 KB (240 KB gzipped) chunk on purpose: it loads in the background once
    // the greeting is on screen. scripts/size-check.ts holds the budgets that matter.
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        debug: resolve(import.meta.dirname, 'debug.html'),
      },
      // Its own chunk, so it stays cached when the app code changes.
      output: { codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }] } },
    },
  },
  worker: { format: 'es' as const },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
}))
