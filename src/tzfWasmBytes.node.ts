import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const require = createRequire(`${process.cwd()}/`)

/** Vitest / Node loader. The browser file is the one Vite ships. */
export async function loadTzfWasmBytes(_version: string): Promise<ArrayBuffer> {
  const path = require.resolve('tzf-wasm/tzf_wasm_bg.wasm')
  const buf = await readFile(path)
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
}
