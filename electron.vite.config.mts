import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

const shared = { '@shared': resolve(import.meta.dirname, 'src/shared') }

/**
 * Content Security Policy for the packaged window: only the app's own scripts, styles and
 * fonts, plus images from the managed attachments folder. No remote origins at all.
 * (Not applied in development, where the dev server needs inline scripts for hot reload.)
 */
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' tn-attachment: blob: data:",
  "font-src 'self'",
  "media-src 'self' blob: data: tn-trade-video:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
  "frame-src 'none'"
].join('; ')

/**
 * Which build this is. Two builds can carry the same version, and the app makes its safety copy at
 * the first start of each (src/main/store/upgradeCopy.ts); Settings shows it beside the version.
 */
const { GITHUB_RUN_NUMBER, GITHUB_SHA } = process.env
const BUILD_ID = GITHUB_RUN_NUMBER ? `${GITHUB_RUN_NUMBER}-${(GITHUB_SHA ?? '').slice(0, 7)}` : `local-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}`

const contentSecurityPolicy = (): Plugin => ({
  name: 'trading-notes-csp',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`)
})

/**
 * The code the window may load before it shows anything, in bytes: its own script and all that this
 * imports at once. The build ends when it is more. One import of a ten-line helper once brought the
 * whole trade reader along (225 KB), and nothing said so. What he does not see at the start is
 * loaded with `import()` when it is first used.
 */
const START_LIMIT = 1_280_000

const startSize = (): Plugin => ({
  name: 'trading-notes-start-size',
  apply: 'build',
  generateBundle(_options, bundle) {
    const sizes = new Map<string, number>()
    const add = (file: string): void => {
      const chunk = bundle[file]
      if (chunk?.type !== 'chunk' || sizes.has(file)) return
      sizes.set(file, Buffer.byteLength(chunk.code))
      for (const next of chunk.imports) add(next)
    }
    for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk' && chunk.isEntry && chunk.name === 'index') add(chunk.fileName)
    const total = [...sizes.values()].reduce((sum, size) => sum + size, 0)
    if (total === 0) this.error('The size of the start could not be told: there is no script named "index".')
    if (total <= START_LIMIT) return
    const largest = [...sizes].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([file, size]) => `${file} ${Math.round(size / 1000)} KB`)
    this.error(`The start of the window loads ${Math.round(total / 1000)} KB of code; it may be ${START_LIMIT / 1000} KB. The largest files: ${largest.join(', ')}.`)
  }
})

// Every runtime dependency is bundled, except koffi (user32 access on Windows, see
// src/main/foreground.ts): its prebuilt native module is shipped in node_modules and loaded at
// run time. Nothing needs a native rebuild (SQLite comes from Electron's built-in node:sqlite,
// and koffi uses Node-API, which does not depend on the Electron version).
export default defineConfig(({ command }) => ({
  main: {
    resolve: { alias: shared },
    define: {
      __BUILD_ID__: JSON.stringify(BUILD_ID),
      // The OpenAI path (src/main/qAi.ts) is in the developer's `npm run dev` only. A build has
      // neither its address nor its code, whatever is set on the PC it runs on.
      __Q_CLOUD__: JSON.stringify(command === 'serve')
    },
    build: { externalizeDeps: false, minify: true, rollupOptions: { external: ['koffi'] } }
  },
  preload: {
    resolve: { alias: shared },
    build: {
      externalizeDeps: false,
      minify: true,
      // A sandboxed preload script must be a single CommonJS file.
      rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].js' } }
    }
  },
  renderer: {
    resolve: { alias: shared },
    plugins: [react(), contentSecurityPolicy(), startSize()],
    build: {
      minify: true,
      // Every font stays a file of its own. A font small enough to be written into the style
      // sheet as a data: address is refused by the policy above (fonts come from the app's own
      // files only), and the window tries to load such a font the moment it reads the style
      // sheet: one error in its console at every start, and that font never there.
      assetsInlineLimit: (file) => (/\.woff2?$/i.test(file) ? false : undefined),
      // Two pages: the app itself, and the daily banner's window (src/main/bannerWindow.ts).
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'src/renderer/index.html'),
          banner: resolve(import.meta.dirname, 'src/renderer/banner.html')
        }
      }
    }
  }
}))
