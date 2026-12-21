import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { PNG } from 'pngjs'

await mkdir('artifacts/pl', { recursive: true })
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-swiftshader'] })
const server = await createServer({ plugins: [{
  name: 'pl-qa',
  resolveId(id) { if (id === '/pl-qa.js') return id },
  load(id) { if (id === '/pl-qa.js') return "export {createElement} from 'react'; export {createRoot} from 'react-dom/client'; export * from 'maplibre-gl'; export {default as url} from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'" }
}], server: { host: '127.0.0.1', port: 25196, strictPort:false, hmr: false } })
try {
  await server.listen()
  for (const mobile of [false, true]) {
    const name = mobile ? 'mobile' : 'desktop'
    const page = await browser.newPage({ isMobile: mobile, hasTouch: mobile,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1100, height: 720 } })
    const errors = []
    let png = 0, workers = 0, cog = 0
    page.on('pageerror', e => errors.push(e.message))
    page.on('worker', w => { if (w.url().includes('plMap.worker')) workers++ })
    page.on('request', r => { if (r.url().includes('.cog.tif')) cog++ })
    await page.route('**/pl-tiles/**/*.png', route => {
      png++
      return mobile && png === 1 ? route.fulfill({ status:404 }) : route.continue()
    })
    await page.route('**/check', r => r.fulfill({ contentType:'text/html', body:
      '<meta name="viewport" content="width=device-width"><body style="margin:0"><div id="map" style="height:100vh"></div>' }))
    await page.goto(server.resolvedUrls.local[0] + 'check')
    const result = await page.evaluate(async () => {
      await import('/@vite/client')
      const protocol = await import('/src/lightPollution/plMapOverlayProtocol.ts')
      const overlay = await import('/src/lightPollution/plMapOverlay.ts')
      const lib = await import('/pl-qa.js')
      lib.setWorkerUrl(lib.url)
      protocol.ensurePlMapOverlayProtocol()
      if (!protocol.bakedTilePath(8,129,88)) throw Error('Run npm run build:pl-tiles first')
      const map = new lib.Map({container:'map', center:[2.35,48.85], zoom:7, attributionControl:false,
        style:{version:8,projection:{type:'globe'},sources:{plMapOverlay:{
          type:'raster',tileSize:256,tiles:[overlay.PL_MAP_OVERLAY_TILE_URL],maxzoom:11}},
          layers:[{id:'base',type:'background',paint:{'background-color':'#121212'}},
            {id:'plMapOverlay',type:'raster',source:'plMapOverlay',layout:{visibility:'none'},paint:{'raster-opacity-transition':{duration:0,delay:0}}}]}})
      const failures = []
      map.on('error', e => failures.push(e.error.message))
      await map.once('load')
      const start = performance.now()
      overlay.applyPlMapOverlay(map,{ enabled:true, opacity:0.82 })
      await Promise.race([map.once('idle'),new Promise((_,reject)=>setTimeout(()=>reject(Error(failures.join() || 'timeout')),15000))])
      const elapsed = Math.round(performance.now()-start)
      await import('/src/App.css')
      const { LocaleProvider } = await import('/src/i18n/LocaleContext.tsx')
      const { PlHeatmapControl } = await import('/src/PlHeatmapControl.tsx')
      const controls = document.body.appendChild(document.createElement('div'))
      controls.style.cssText = 'position:fixed;top:20px;right:20px;--map-control-size:44px'
      const h = lib.createElement
      lib.createRoot(controls).render(h(LocaleProvider, { initialLocale:'fr' },
        h(PlHeatmapControl, { enabled:true, opacity:0.82,
          onOpacityChange: value => overlay.setPlMapOverlayOpacity(map, value) })))
      return {elapsed, failures}
    })
    const shot = PNG.sync.read(await page.screenshot({path:'artifacts/pl/'+name+'.png'}))
    const colors = new Set(new Uint32Array(shot.data.buffer,shot.data.byteOffset,shot.width*shot.height)).size
    console.log({ name, png, workers, cog, colors, errors, result })
    assert.deepEqual(errors.concat(result.failures), [])
    assert(png && colors > 100 && (mobile ? workers && cog : !cog))
    if (mobile) {
      await page.waitForFunction(async () => (await (await caches.open('pl-rendered')).keys()).length > 0)
    }
    const track = page.locator('.pl-heatmap-control__track')
    await track.waitFor()
    const {x,y,width,height} = await track.boundingBox()
    const sample = async () => {
      const frame = PNG.sync.read(await page.screenshot({clip:{x:120,y:220,width:150,height:150}}))
      return frame.data.reduce((sum,c,i) => sum + (i%4 === 3 ? 0 : c), 0)
    }
    const before = await sample()
    if (mobile) await page.touchscreen.tap(x+width/2, y+height-5)
    else {
      await page.mouse.move(x+width/2, y+9)
      await page.mouse.down()
      await page.mouse.move(x+width/2, y+height-5, {steps:10})
      await page.mouse.up()
    }
    assert.equal(await track.getAttribute('aria-valuenow'), '0')
    const after = await sample()
    await track.press('Home')
    const restored = await sample()
    console.log({before,after,restored})
    assert(after < before * 0.75 && restored > before)
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
