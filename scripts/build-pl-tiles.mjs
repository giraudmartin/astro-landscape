import { mkdir, writeFile, access, rename } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { fromFile } from 'geotiff'
import { PNG } from 'pngjs'
import { createServer } from 'vite'

const file = process.env.PL_COG_FILE || 'public/light-pollution/viirs-vnl-2024-500m.cog.tif'
const [west, south, east, north] = (process.env.PL_BBOX || '-5.5,41,10,51.5').split(',').map(Number)
const max = Number(process.env.PL_MAX_ZOOM || 9)
if (!(west >= -180 && west < east && east <= 180 && south >= -85 && south < north && north <= 85 &&
      Number.isInteger(max) && max >= 7 && max <= 11)) throw Error('Invalid PL_BBOX or PL_MAX_ZOOM')

const hash = createHash('sha256')
for (const path of [file, ...['plMapRender', 'plMapOverlayGlow', 'bortleMapColors', 'sampleFromCog']
  .map(name => 'src/lightPollution/' + name + '.ts')]) {
  for await (const chunk of createReadStream(path)) hash.update(chunk)
}
const version = hash.digest('hex').slice(0, 16)
const root = 'public/pl-tiles'
const levels = {}
const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, watch: null } })
try {
  const { plTileBounds, renderPlPixels } = await vite.ssrLoadModule('/src/lightPollution/plMapRender.ts')
  const { readNativeWindow } = await vite.ssrLoadModule('/src/lightPollution/sampleFromCog.ts')
  const tiff = await fromFile(file)
  const image = await tiff.getImage()
  const [w, s, e, n] = image.getBoundingBox()
  const cog = { image, west:w, south:s, east:e, north:n, width:image.getWidth(), height:image.getHeight() }
  for (let z = 7; z <= max; z++) {
    const size = 2 ** z
    const tx = lon => Math.min(size - 1, Math.floor((lon + 180) * size / 360))
    const ty = lat => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * size / 2)
    const [left, top, right, bottom] = levels[z] = [tx(west), ty(north), tx(east), ty(south)]
    console.log('Zoom', z, (right-left+1)*(bottom-top+1), 'tiles')
    for (let x = left; x <= right; x++) {
      const dir = `${root}/${version}/${z}/${x}`
      await mkdir(dir, { recursive: true })
      for (let y = top; y <= bottom; y++) {
        const path = dir + '/' + y + '.png'
        if (await access(path).then(() => true, () => false)) continue
        const win = await readNativeWindow(cog, plTileBounds(z,x,y), { maxDim: Infinity })
        if (!win) throw Error('Cannot read ' + path)
        const data = Buffer.from(renderPlPixels(z,x,y,win))
        await writeFile(path + ".tmp", PNG.sync.write({width:256, height:256, data}, {deflateLevel: 3}))
        await rename(path + ".tmp", path)
      }
    }
  }
  await tiff.close()
  await writeFile(root + '/index.json', JSON.stringify({ version, levels }))
} finally {
  await vite.close()
}
