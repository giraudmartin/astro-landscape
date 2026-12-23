import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

// Fixed pond and weather instead of external elevation, OSM and forecast requests.
// Leave production shaders, camera, mirror, capture and playback paths intact.
const fixture = {
  name:'exposure-pond', enforce:'pre',
  transform(code,id) {
    if (id.endsWith('/ImmersiveView.tsx')) return code
      .replace('updateCelestialLayers(captureUtc)', 'updateCelestialLayers(captureUtc); window.qaExposure = [exposureS, nightSky.vectors.trailArcRad.value]')
      .replace(/if \(flatTerrain\) return false\s+if \(!water/, 'if (!water')
      .replace(/enabled: false,\s+animateClouds: savedImmersive/, 'enabled: true, animateClouds: savedImmersive')
      .replace('?.aurora ?? defaultAurora','?.aurora ?? {...defaultAurora, enabled:true, kp:6}')
    if (id.endsWith('/localTerrainMesh.ts')) {
      const start=code.indexOf('const geometry = new THREE.SphereGeometry(',code.indexOf('export function createFlatLocalTerrainMesh'))
      const end=code.indexOf('material.userData.isFlatTerrain',start)
      assert(start>0 && end>start)
      return code.slice(0,start)+`
        const geometry = new THREE.PlaneGeometry(200,200,100,100).rotateX(-Math.PI/2)
        const material = new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
      `+code.slice(end).replace('groundYAt: () => 0,','groundYAt: () => 0, cachedElevationMslAt: () => input.centerElevationM,')
    }
    if (id.endsWith('/waterSurface.ts')) return code.replace(/  const flow = new T.Vector2[^]*?  const map = new T.CanvasTexture/, `
      const flow=new T.Vector2(1,0), bytes=0, count=1
      ctx.fillStyle='#00ff00'
      ctx.fillRect(0,0,sizePx,sizePx)
      const map = new T.CanvasTexture`)
  }
}
const out='artifacts/exposure'
await mkdir(out,{recursive:true})
const server=await createServer({plugins:[fixture], logLevel:'silent',server:{hmr:false,port:5199,strictPort:true,host:'127.0.0.1'}})
const browser=await chromium.launch({channel:'chromium',args:['--enable-unsafe-swiftshader']})
try {
  await server.listen()
  for (const mobile of [false,true]) {
    const name=mobile?'mobile':'desktop'
    const page=await browser.newPage({locale:'fr',isMobile:mobile,hasTouch:mobile,viewport:mobile?{width:390,height:844}:{width:1000,height:650}})
    const errors=[]
    page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
    page.on('console',m=>{if(/Shader Error|GL_INVALID|Uncaught|capture failed|context lost/i.test(m.text())) {errors.push(m.text());console.log(m.text().slice(0,1200))}})
    page.on('requestfailed',r=>{if(r.url().startsWith('http://127')&&!r.failure()?.errorText.includes('ABORTED')) errors.push(r.url())})
    await page.addInitScript(()=>{
      const seed=(key,value)=>localStorage.setItem('astro-landscape.'+key,JSON.stringify(value))
      for(const key of ['onboarding-intro-seen-v1','onboarding-tour-seen-v1','onboarding-immersive-tour-seen-v2','onboarding-seeded-v1','phone-terrain-low-v1']) seed(key,1)
      seed('settings.v1',{locale:'fr', immersive:{focalMm:20,photoPoseS:90,weatherWind:3,weatherLowClouds:48,weatherMidClouds:25,weatherFollowForecast:false,showConstellations:false,terrainQualityChosen:true,terrainQuality:'low'}})
    })
    await page.goto('http://127.0.0.1:5199/',{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>window.__astroQaApp)
    await page.evaluate(()=>window.__astroQaApp.enterImmersive({lat:65,lon:20,heightM:100,bearingDeg:0,pitchDeg:6,date:'2026-10-10',localHour:0.5,flatTerrain:true}))
    await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady())
    const modes=page.locator('.vf-capture-capsule__mode')
    if(!await modes.count()) await page.locator('[data-tour-anchor="vf-lens"]').first().click()
    await modes.nth(1).click()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1700)
    await page.locator('.photo-shutter').click()
    const canvas=page.locator('.tl-photo canvas')
    await canvas.waitFor()
    const sample=async tag=>{
      await page.waitForTimeout(700)
      const result=await canvas.evaluate(c=>{
        const {width:w,height:h}=c
        const data=c.getContext('2d').getImageData(0,0,w,h).data
        const bands=[0,.75].map(y=>{
          let sum=0,detail=0,diff=0,n=0
          for(let j=Math.floor(h*y);j<Math.floor(h*(y+.24));j+=2)for(let i=1;i<w;i+=2){
            const k=(j*w+i)*4+1
            sum+=data[k];detail+=Math.abs(data[k]-data[k-4]);diff+=Math.abs(data[k]-(window.previous?.[k]??data[k]));n++
          }
          return {mean:sum/n,detail:detail/n,diff:diff/n}
        })
        window.previous=data
        return {bands,png:c.toDataURL().split(',')[1]}
      })
      console.log(name,tag,result.bands)
      await writeFile(out+'/'+name+'-'+tag+'.png',Buffer.from(result.png,'base64'))
      return result.bands
    }
    const toggle=page.locator('.review-trails input')
    assert(await toggle.isChecked())
    const long=await sample('90s')
    await toggle.uncheck()
    const instant=await sample('instant')
    assert(long[0].mean>0 && instant[0].diff>0 && instant[1].diff>0)
    assert(long[1].detail < instant[1].detail, 'Long exposure should soften ripples')
    const photo = page.locator('.tl-photo canvas')
    const brightness = () => photo.evaluate(canvas => {
      const { data } = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
      let sum = 0
      for (let i=1;i<data.length;i+=4) sum += data[i]
      return 4*sum/data.length
    })
    await photo.waitFor()
    await page.waitForTimeout(300)
    const original = await brightness()
    assert(original > 0)
    const review = page.locator('.tl-photo')
    assert.doesNotMatch(await review.innerText(), /ISO [0-9]/)
    await page.screenshot({path:out+'/'+name+'-review.png'})
    await photo.hover()
    await page.mouse.wheel(0,-300)
    await page.waitForFunction(()=>document.querySelector('.tl-photo canvas').style.transform.includes('scale(1.'))
    assert.equal(await brightness(), original)
    await photo.dblclick()
    await page.waitForFunction(()=>document.querySelector('.tl-photo canvas').style.transform.includes('scale(1)'))
    await photo.click()
    await review.locator('header').waitFor({state:'hidden',timeout:3000})
    await photo.click()
    const [image] = await Promise.all([
      page.waitForEvent('download'), review.getByRole('button', { name: 'Exporter PNG' }).click(),
    ])
    assert.match(image.suggestedFilename(), /\.png$/)
    await toggle.check()
    const exposed = () => window.qaExposure?.[0]===90 && window.qaExposure[1]>0
    const sharp = () => window.qaExposure?.every(value=>value===0)
    await page.waitForFunction(exposed)
    await page.keyboard.press('Escape')
    await canvas.waitFor({state:'hidden'})
    await page.waitForFunction(sharp)
    await page.evaluate(()=>window.dispatchEvent(new Event('astro-planner:open-timelapse-settings')))
    await page.locator('.vf-tlapse-pop').waitFor()
    await page.waitForTimeout(500)
    assert.deepEqual(await page.evaluate(()=>window.qaExposure),[0,0])
    await page.locator('.vf-tlapse-pop .vf-camera-pop__close').click()
    await page.evaluate(()=>window.__astroQaImmersive.startTimelapsePreview({support:'fixed',poseS:90,intervalS:95,durationMin:120,playbackFps:1}))
    await page.locator('.tlapse-hud').waitFor()
    await page.waitForFunction(()=>window.__astroQaImmersive.getTimelapseStatus().shotIndex>0)
    await page.locator('.tlapse-hud__btn--primary').click()
    await page.waitForFunction(()=>window.__astroQaImmersive.getTimelapseStatus().phase==='paused')
    await page.waitForFunction(exposed)
    assert.equal(await page.locator('.npf-hud, .tl-photo-open, .tl-photo').count(),0)
    await page.screenshot({path:out+'/'+name+'-playback.png'})
    await page.evaluate(()=>window.__astroQaImmersive.exitTimelapsePreview())
    await page.waitForFunction(sharp)
    assert.deepEqual(errors,[])
    await page.close()
  }
} finally { await browser.close(); await server.close() }
