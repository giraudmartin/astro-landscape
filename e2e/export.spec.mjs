import { readFile } from 'node:fs/promises'
import { PNG } from 'pngjs'
import { test, expect } from './fixtures.mjs'

test('export PNG avec métadonnées et marquage sans modifier la source', async ({ page }) => {
  // Use an empty same-origin document to isolate the browser canvas and download APIs.
  await page.route('**/export-test', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }))
  await page.goto('/export-test')
  const download = page.waitForEvent('download')
  const unchanged = await page.evaluate(async () => {
    const { downloadPhoto } = await import('/src/simulationExport.ts')
    const canvas = document.createElement('canvas')
    canvas.width = 720
    canvas.height = 480
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#123456'
    ctx.fillRect(0, 0, 720, 480)
    const original = canvas.toDataURL()
    downloadPhoto(canvas, 'Sphere.png')
    return original === canvas.toDataURL()
  })
  expect(unchanged).toBe(true)
  const file = await download
  expect(file.suggestedFilename()).toBe('Sphere.png')
  const bytes = await readFile(await file.path())
  expect(bytes.includes(Buffer.from('tEXtDescription\0SPHERE | SIMULATION'))).toBe(true)
  const image = PNG.sync.read(bytes, { checkCRC: true })
  expect([image.width, image.height]).toEqual([720, 480])
  expect([...image.data.subarray(0, 4)]).toEqual([18, 52, 86, 255])
  let marked = 0
  for (let i = 0; i < image.data.length; i += 4) {
    if (image.data[i] !== 18) marked++
  }
  expect(marked).toBeGreaterThan(1000)
})
