import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { localScans } from './vite/localScans.ts'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { mapterhornProxyPlugin } from './vite/mapterhornProxyPlugin.ts'

const rootDir = dirname(fileURLToPath(import.meta.url))
const rootPkg = JSON.parse(
  readFileSync(resolve(rootDir, 'package.json'), 'utf8'),
) as { version: string }
const tzfPkg = JSON.parse(
  readFileSync(resolve(rootDir, 'node_modules/tzf-wasm/package.json'), 'utf8'),
) as { version: string }

const plIndex = resolve(rootDir, 'public/pl-tiles/index.json')

// Photo Sightline uses 5173–5175 (web) and 3000 (api) — keep clear of those.
export default defineConfig({
  define: {
    __PL_TILE_INDEX__: existsSync(plIndex) ? readFileSync(plIndex, 'utf8') : 'null',
    __APP_VERSION__: JSON.stringify(rootPkg.version),
    __TZF_WASM_VERSION__: JSON.stringify(tzfPkg.version),
  },
  resolve: {
    alias: {
      '#tzf-wasm-bytes': resolve(rootDir, 'src/tzfWasmBytes.ts'),
    },
  },
  // Serve GeoTIFF’s lazy codecs at stable module paths across dev cache rebuilds.
  optimizeDeps: {
    exclude: ['geotiff'],
    include: ['geotiff > xml-utils/get-attribute', 'geotiff > xml-utils/find-tags-by-name'],
  },
  plugins: [react(), localScans(), mapterhornProxyPlugin()],
  build: {
    rolldownOptions: { input: { main: resolve(rootDir, 'index.html'), aurores: resolve(rootDir, 'aurores.html') } },
  },
  server: {
    port: 5180,
    strictPort: true,
  },
  preview: {
    port: 4180,
    strictPort: true,
  },
})
