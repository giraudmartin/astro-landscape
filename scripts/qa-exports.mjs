import { PNG } from 'pngjs'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { Input, BufferSource, MP4 } from 'mediabunny'

function checkBranding(png) {
  const {width:w,height:h,data}=PNG.sync.read(png)
  let green=0, white=0
  for(let y=Math.floor(h*.8);y<h;y++)
    for(let x=Math.floor(w*.03);x<w*.08;x++){
      const i=4*(y*w+x)
      if(data[i+1]>175 && data[i+1]-data[i]>50) green++
    }
  for(let y=Math.floor(h*.32);y<h*.68;y++)
    for(let x=Math.floor(w*.95);x<w*.98;x++)
      if(data[4*(y*w+x)+1]>175) white++
  assert(green>30 && white>50, 'Missing logo or vertical label: '+green+' / '+white)
}

// Optional real terrain test (requires network access to landscape tiles).
const landscape=process.argv.includes('--landscape')
function checkLandscape(frame) {
  const {width,height,data}=PNG.sync.read(frame)
  // Sample the mountains and compare the Milky Way to adjacent sky at equal altitude.
  function medianGreen(x,y,w,h) {
    const values=[]
    for(let j=Math.round(y*height);j<Math.round((y+h)*height);j++)
      for(let i=Math.round(x*width);i<Math.round((x+w)*width);i++)
        values.push(data[4*(j*width+i)+1])
    return values.sort((a,b)=>a-b)[Math.floor(values.length/2)]
  }
  assert(medianGreen(.75,.565,.14,.05)>12,'Terrain shadows crushed')
  assert(medianGreen(.86,.04,.09,.19)-medianGreen(.60,.04,.09,.19)>24,'Milky Way too faint')
}
const dir=landscape?'artifacts/exports-landscape':'artifacts/exports'
await mkdir(dir,{recursive:true})
const server=await createServer({logLevel:'silent',server:{hmr:false,host:'127.0.0.1',port:5195,strictPort:true}})
const browser=await chromium.launch({channel:'chromium',args:['--enable-unsafe-swiftshader']})
try {
  await server.listen()
  for (const mobile of landscape?[false]:[false,true]) {
    const name=mobile?'mobile':'desktop'
    const page=await browser.newPage({locale:'fr',isMobile:mobile,hasTouch:mobile,viewport:mobile?{width:390,height:844}:{width:1000,height:650}})
    const errors=[]
    page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
    page.on('console',m=>{if(/Shader Error|GL_INVALID|Uncaught|export failed|context lost/i.test(m.text())) {errors.push(m.text());console.log(m.text().slice(0,1200))}})
    await page.addInitScript(()=>{
      const seed=(key,value)=>localStorage.setItem('astro-landscape.'+key,JSON.stringify(value))
      for(const key of ['onboarding-intro-seen-v1','onboarding-tour-seen-v1','onboarding-immersive-tour-seen-v2','onboarding-seeded-v1','phone-terrain-low-v1']) seed(key,1)
      seed('settings.v1',{locale:'fr',immersive:{focalMm:20,terrainQualityChosen:true,terrainQuality:'low'}})
    })
    await page.goto('http://127.0.0.1:5195/',{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>window.__astroQaApp)
    await page.evaluate(site=>window.__astroQaApp.enterImmersive(site),landscape
      ? {lat:45.893,lon:6.158,heightM:447,bearingDeg:180,pitchDeg:9,date:'2026-07-14',localHour:1,flatTerrain:false}
      : {lat:45,lon:6,heightM:100,bearingDeg:180,pitchDeg:30,date:'2026-10-10',localHour:23,flatTerrain:true})
    await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady(),null,{timeout:90000})
    if(landscape) await page.waitForTimeout(5000)
    const modes=page.locator('.vf-capture-capsule__mode')
    if(!await modes.count()) await page.locator('[data-tour-anchor="vf-lens"]').first().click()
    await modes.nth(1).click()
    await page.keyboard.press('Escape')
    await page.locator('.photo-shutter').click()
    await page.locator('.tl-photo canvas').waitFor()
    const [photo]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Exporter PNG'}).click()])
    const png=await readFile(await photo.path())
    assert(png.includes(Buffer.from('SPHERE | SIMULATION')))
    checkBranding(png)
    await writeFile(dir+'/'+name+'.png',png)
    await page.keyboard.press('Escape')
    await page.evaluate(()=>window.__astroQaImmersive.startTimelapsePreview({support:'fixed',poseS:90,intervalS:600,durationMin:60,playbackFps:2}))
    await page.locator('.tl-open-full').click()
    await page.waitForFunction(()=>document.querySelector('.tl-screen canvas')?.getContext('2d').getImageData(10,10,1,1).data[3])
    await page.locator('.tl-screen button').last().click()
    await page.locator('.tl-open-export').click()
    const origin=await page.evaluate(()=>window.__astroQaImmersive.getTimelapseStatus().shotIndex)
    await page.locator('.tl-save').click()
    await page.locator('.tl-export progress').waitFor()
    await page.locator('.tl-export footer button').first().click()
    await page.locator('.tl-save').waitFor()
    assert.equal(await page.evaluate(()=>window.__astroQaImmersive.getTimelapseStatus().shotIndex),origin)
    await page.locator('.tl-sizes button').first().click()
    await page.screenshot({path:dir+'/'+name+'-panel.png'})
    console.log(name,'export')
    const [download]=await Promise.all([page.waitForEvent('download',{timeout:90000}),page.locator('.tl-save').click()])
    const bytes=await readFile(await download.path())
    await writeFile(dir+'/'+name+'.mp4',bytes)
    const input=new Input({source:new BufferSource(bytes),formats:[MP4]})
    const track=await input.getPrimaryVideoTrack()
    const tags=await input.getMetadataTags()
    console.log(name,bytes.length,tags.title,await track.getCodec(),await input.computeDuration())
    assert.equal(tags.title,'SPHERE | SIMULATION')
    assert.equal(await input.computeDuration(),3)
    const results=await page.evaluate(async data=>{
      const v=document.createElement('video')
      v.src='data:video/mp4;base64,'+data
      await new Promise((ok,fail)=>{v.onloadeddata=ok;v.onerror=fail})
      const c=document.createElement('canvas')
      c.width=v.videoWidth;c.height=v.videoHeight
      const ctx=c.getContext('2d')
      const frames=[]
      for(let i=0;i<6;i++){
        await new Promise(ok=>{v.onseeked=ok;v.currentTime=(i+.25)/2})
        ctx.drawImage(v,0,0)
        frames.push(c.toDataURL().split(',')[1])
      }
      return frames
    },bytes.toString('base64'))
    for(const frame of results) checkBranding(Buffer.from(frame,'base64'))
    assert.equal(new Set(results).size,6)
    await writeFile(dir+'/'+name+'-frame.png',Buffer.from(results[0],'base64'))
    assert.equal(await page.evaluate(()=>window.__astroQaImmersive.getTimelapseStatus().shotIndex),origin)
    if(landscape) checkLandscape(Buffer.from(results[0],'base64'))
    if(!mobile && !landscape) {
      for(const h of [1080,2160]) {
        await page.locator('.tl-open-export').click()
        await page.locator('.tl-sizes button').filter({hasText:String(h)}).click()
        const [file]=await Promise.all([page.waitForEvent('download',{timeout:90000}),page.locator('.tl-save').click()])
        const video=new Input({source:new BufferSource(await readFile(await file.path())),formats:[MP4]})
        assert.equal(await (await video.getPrimaryVideoTrack()).getDisplayHeight(),h)
        assert.equal((await video.getMetadataTags()).title,'SPHERE | SIMULATION')
        console.log('Verified',h)
      }
    }
    assert.deepEqual(errors,[])
    await page.close()
  }
} finally {await browser.close(); await server.close()}
