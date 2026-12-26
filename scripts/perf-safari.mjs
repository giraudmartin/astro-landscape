/** Run from repo root with node scripts/perf-safari.mjs, then open the printed URL in Safari. */
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { build, preview } from 'vite'

const outDir = 'artifacts/safari-local'
process.env.VITE_QA_HOOKS = '1'
await mkdir(outDir, { recursive: true })
await build({ build: { outDir, emptyOutDir: false, copyPublicDir: true } })
const index = outDir + '/index.html'
// --composition runs the nine canvas/GPU controls on this checkout.
const flag = process.argv.includes('--composition')
  ? 'document.documentElement.setAttribute("data-composition-test", "");\n' : ''
const bench = flag + await readFile(new URL('./perf-safari-client.js', import.meta.url), 'utf8')
await writeFile(index, (await readFile(index, 'utf8')).replace('</head>', '<script>' + bench + '</script></head>'))
const server = await preview({
  build: { outDir },
  preview: { host: '127.0.0.1', port: 4299, strictPort: true },
})
server.printUrls()
