import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const rootDir = fileURLToPath(new URL('.', import.meta.url))
const tzfVersion = (
  JSON.parse(readFileSync(new URL('./node_modules/tzf-wasm/package.json', import.meta.url), 'utf8')) as { version: string }
).version

export default defineConfig({
  define: {
    __TZF_WASM_VERSION__: JSON.stringify(tzfVersion),
  },
  resolve: {
    alias: {
      '#tzf-wasm-bytes': fileURLToPath(new URL('./src/tzfWasmBytes.node.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    root: rootDir,
  },
})
