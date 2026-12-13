import { resolve } from 'node:path'
import basicSsl from '@vitejs/plugin-basic-ssl'
import QRCode from 'qrcode'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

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
  plugins: mode === 'phone' ? [basicSsl(), phoneQr()] : [],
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
