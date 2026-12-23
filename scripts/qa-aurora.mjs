// npm run dev -- --host 127.0.0.1 --port 5196
// node scripts/qa-aurora.mjs [--bench] [--globe] [--immersive] [--heap] [--soak] [--hd]
// QA_URL may also target a production preview for --globe. NOAA feeds are simulated.
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const base = process.env.QA_URL || 'http://127.0.0.1:5196'
const dir = process.env.QA_OUTPUT || 'artifacts/aurora-qa'
await mkdir(dir,{recursive:true})
const browser = await chromium.launch({channel:process.env.QA_BROWSER || 'msedge'})
const page = await browser.newPage({viewport:{width:1440,height:900},locale:'fr-FR'})
const errors = []
page.on('pageerror', e=>errors.push(e.message))
page.on('console', m=>{
  if (/GL_INVALID|WebGL:|context lost|Shader Error/i.test(m.text())) errors.push(m.text().slice(0,300))
})
const cdp = await page.context().newCDPSession(page)
async function memory() {
  await cdp.send('HeapProfiler.collectGarbage')
  const {usedSize,backingStorageSize} = await cdp.send('Runtime.getHeapUsage')
  const {nodes,jsEventListeners} = await cdp.send('Memory.getDOMCounters')
  return {heap:usedSize,buffers:backingStorageSize,nodes,jsEventListeners}
}
const report = {errors}
async function heapTypes(){
  const chunks=[]
  const receive=({chunk})=>chunks.push(chunk)
  cdp.on('HeapProfiler.addHeapSnapshotChunk',receive)
  await cdp.send('HeapProfiler.takeHeapSnapshot')
  cdp.off('HeapProfiler.addHeapSnapshotChunk',receive)
  const {nodes,strings,snapshot}=JSON.parse(chunks.join(''))
  const fields=snapshot.meta.node_fields
  const counts=new Map()
  for(let i=0;i<nodes.length;i+=fields.length){
    const type=snapshot.meta.node_types[0][nodes[i]]
    if(!['object','closure','native'].includes(type)) continue
    const name=type+':'+strings[nodes[i+1]].slice(0,55)
    counts.set(name,(counts.get(name)||0)+1)
  }
  return counts
}
async function bench() {
  await page.route('**/qa-blank',r=>r.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}))
  await page.goto(base+'/qa-blank')
  report.render = await page.evaluate(async hd=>{
    await import('/@react-refresh').then(({default:refresh})=>refresh.injectIntoGlobalHook(window))
    window.$RefreshReg$=()=>{}
    window.$RefreshSig$=()=>type=>type
    window.__vite_plugin_react_preamble_installed__=true
    const {createAurora} = await import('/src/immersiveAurora.ts')
    const {createAstroSkyDome} = await import('/src/skyDome.ts')
    const {projectForecast} = await import('/src/ovation.ts')
    const src = await (await fetch('/src/skyDome.ts')).text()
    const T = await import(src.match(/from "([^"]*\/three\.js[^"]*)"/)[1])
    const r = new T.WebGLRenderer({preserveDrawingBuffer:true})
    document.body.append(r.domElement)
    const width=hd?1920:960, height=hd?1080:540
    r.setSize(width,height)
    const gl = r.getContext()
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const gpu = ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
    const sky = createAstroSkyDome()
    sky.mesh.visible = true
    const scene = new T.Scene(), camera = new T.PerspectiveCamera(70,16/9,1,1e6)
    camera.rotation.x = .18
    const site = {lat:65,lon:18}
    const utc = Date.UTC(2026,11,11,0,28)
    const coords = Array.from({length:360*181},(_,i)=>[Math.floor(i/181),i%181-90,Math.abs(i%181-90-66)<6?35:0])
    const field = {...projectForecast({'Forecast Time':new Date(utc).toISOString(),coordinates:coords}),south:false}
    const sync = new Uint8Array(4)
    function draw(a,mode,time) {
      a.update({peaks:true,enabled:mode!=='off',kp:9,gain:81,forecast:mode==='forecast'},field,site,utc,-25,time,false)
      r.render(scene,camera)
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,sync)
    }
    const a = createAurora(sky)
    scene.add(a.mesh)
    const results = {}
    for(const projection of (hd?[0,1,2]:[0])) for(const mode of ['off','manual','forecast']) {
      a.mesh.material.uniforms.uStelMode.value=projection
      const key=projection ? mode+projection : mode
      const ms = []
      for(let i=0;i<34;i++) {
        const start = performance.now()
        draw(a,mode,i*20)
        if(i>=4) ms.push(performance.now()-start)
      }
      ms.sort((a,b)=>a-b)
      const pixels = new Uint8Array(width*height*4)
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      let lit=0
      for(let i=0;i<pixels.length;i+=4) if(pixels[i]+pixels[i+1]+pixels[i+2]>10) lit++
      results[key]={median:ms[15],p95:ms[28],triangles:r.info.render.triangles,lit}
      if(mode!=='off'){
        const geometry=a.mesh.geometry
        a.mesh.geometry=sky.geometry
        draw(a,mode,33*20)
        const ref=new Uint8Array(pixels.length)
        gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,ref)
        let diff=0,energy=0
        for(let i=0;i<ref.length;i++) if(i%4!==3){
          diff+=Math.abs(pixels[i]-ref[i])
          energy+=ref[i]
        }
        results[key].relativeError=diff/energy
        a.mesh.geometry=geometry
        // Same instant and camera, toggling only the shared sky adaptation.
        sky.material.uniforms.uEyeAdaptation.value=1
        draw(a,mode,33*20)
        const eye=new Uint8Array(pixels.length)
        gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,eye)
        sky.material.uniforms.uEyeAdaptation.value=0
        function measure(rgb){
          let total=0, spread=0
          for(let i=0;i<rgb.length;i+=4){
            const r=rgb[i],g=rgb[i+1],b=rgb[i+2]
            total+=r+g+b
            spread+=Math.max(r,g,b)-Math.min(r,g,b)
          }
          return {total,saturation:spread/total}
        }
        const photo=measure(pixels), visual=measure(eye)
        results[key].eyeBrightness=visual.total/photo.total
        results[key].eyeChroma=visual.saturation/photo.saturation
      }
    }
    const {substormAt}=await import('/src/auroraSubstorm.ts')
    a.mesh.material.uniforms.uStelMode.value=0
    const peak=substormAt(utc,4).next
    const capture=(offset)=>{
      a.update({peaks:true,enabled:true,kp:4,gain:81,forecast:false},
        undefined,{lat:69.65,lon:18.96},peak+offset*60000,-25,performance.now(),true)
      r.render(scene,camera)
      const pixels=new Uint8Array(width*height*4)
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      return pixels
    }
    const energy=pixels=>pixels.reduce((s,v,i)=>i%4===3?s:s+v,0)
    const quiet=energy(capture(-25))
    const first=capture(0)
    const recovery=energy(capture(24))
    const repeat=capture(0)
    const substorm={quiet,peak:energy(first),recovery,repeat:first.every((v,i)=>v===repeat[i])}
    scene.remove(a.mesh)
    a.dispose()
    r.setSize(96,54)
    const counts=()=>({...r.info.memory,programs:r.info.programs.length})
    window.cleanupSky=()=>{
      sky.lightPollutionProfile.dispose()
      sky.geometry.dispose()
      return counts()
    }
    window.cycle=()=>{
      for(let i=0;i<20;i++){
        const next=createAurora(sky)
        scene.add(next.mesh)
        draw(next,'forecast',0)
        draw(next,'manual',20)
        draw(next,'off',40)
        scene.remove(next.mesh)
        next.dispose()
      }
      r.render(scene,camera)
      return counts()
    }
    return {gpu,width,height,results,substorm}
  },process.argv.includes('--hd'))
  console.log(report.render)
  assert.ok(report.render.substorm.repeat)
  assert.ok(report.render.substorm.peak>report.render.substorm.quiet)
  report.cycles=[]
  for(let i=0;i<5;i++){
    const counts=await page.evaluate(()=>window.cycle())
    report.cycles.push({...counts,...await memory()})
  }
  console.log(report.cycles)
  report.afterSky=await page.evaluate(()=>window.cleanupSky())
  assert.deepEqual(report.afterSky,{textures:0,geometries:0,programs:0})
  for(const [name,result] of Object.entries(report.render.results)){
    if(name.startsWith('off')) assert.equal(result.lit,0)
    else {
      assert.ok(result.lit>100 && result.relativeError<.02,name)
      assert.ok(result.eyeBrightness>0 && result.eyeBrightness<1,name+' eye brightness')
      assert.ok(result.eyeChroma>0 && result.eyeChroma<1,name+' eye chroma')
    }
  }
  for(const s of report.cycles) {
    assert.equal(s.textures,1) // shared light pollution profile
    assert.equal(s.programs,0)
    assert.equal(s.geometries,report.cycles[0].geometries)
  }
}
async function globe() {
  const button=page.locator('.aurora-control > button')
  const card=page.locator('.aurora-legend')
  const pl=page.locator('[data-pl-heatmap-toggle]')
  const fixture=JSON.stringify({'Forecast Time':'2026-12-20T19:20:00Z',
    coordinates:Array.from({length:360*181},(_,i)=>[Math.floor(i/181),i%181-90,Math.abs(Math.abs(i%181-90)-66)<6?25:0])})
  let calls=0
  await page.route('**/ovation_aurora_latest.json',async route=>{
    calls++
    if(calls===1) return route.fulfill({status:503,body:'offline'})
    if(calls===2) await new Promise(resolve=>setTimeout(resolve,900))
    await route.fulfill({contentType:'application/json',body:fixture})
  })
  await page.addInitScript(()=>{
    for(const k of ['intro-seen-v1','tour-seen-v1','immersive-tour-seen-v2','seeded-v1','phone-terrain-low-v1'])
      localStorage.setItem('astro-landscape.onboarding-'+k,'1')
    window.lost=0
    document.addEventListener('webglcontextlost',()=>window.lost++,true)
  })
  await page.goto(base,{waitUntil:'domcontentloaded'})
  await button.waitFor({timeout:15000})
  await button.click()
  await page.waitForTimeout(600)
  assert.equal(await card.locator('time').count(),0)
  assert.ok(await card.locator('[role=status]').isVisible())
  await button.click()
  await button.click()
  await page.waitForTimeout(150)
  await button.click()
  await page.waitForTimeout(1050)
  assert.equal(await card.count(),0)
  await button.click()
  await card.locator('time').waitFor({timeout:6000})
  assert.equal(calls,3)
  const prompt = page.getByRole('dialog').filter({hasText:'NOAA'})
  await prompt.waitFor({timeout:4000})
  const before = await prompt.innerText()
  await prompt.locator('.spot-save-card__cancel').click()
  await card.waitFor({state:'detached'})
  await button.click()
  assert.equal(await prompt.innerText(),before)
  await page.screenshot({path:dir+'/forecast-confirm.png'})
  await prompt.locator('.control-panel__primary').click()
  await prompt.waitFor({state:'detached'})
  // The dev map exposes the actual day/night raster. Its cache rounds to 2 minutes.
  if(await page.evaluate(()=>!!window.__astroMap)){
    const utc=Date.parse(await card.locator('time').getAttribute('datetime'))
    await page.waitForFunction(t=>window.__astroMap.getSource('astro-night-shade')
      ?.tiles[0].endsWith('?t='+t),Math.floor(utc/120000)*120000,{timeout:5000})
  }
  await card.locator('button').first().click()
  await page.waitForTimeout(1300)
  await page.screenshot({path:dir+'/north.png'})
  assert.equal(await card.locator('button').first().getAttribute('aria-pressed'),'true')
  await card.locator('button').last().click()
  await page.waitForTimeout(1300)
  assert.equal(await card.locator('button').last().getAttribute('aria-pressed'),'true')
  await pl.click()
  await page.waitForTimeout(1250)
  assert.equal(await button.getAttribute('aria-pressed'),'false')
  await pl.click()
  await page.waitForTimeout(350)
  assert.ok(await button.isVisible(),'closing PL at zoom 7 must keep Aurora accessible')
  await pl.click()
  await page.locator('.pl-heatmap-control__info').click({timeout:5000})
  await button.click()
  await page.waitForTimeout(1400)
  assert.equal(await prompt.count(),0)
  assert.equal(await pl.getAttribute('aria-pressed'),'false')
  assert.equal(await page.locator('.pl-map-legend.is-open').count(),1)
  await button.click()
  report.globe=[]
  let start
  const batches=process.argv.includes('--soak')?24:6
  for(let batch=0;batch<batches;batch++){
    await button.evaluate(async btn=>{
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
      for(let i=0;i<10;i++){
        btn.click()
        await wait(180)
        if(!document.querySelector('.aurora-legend time')) throw Error('missing time')
        btn.click()
        await wait(100)
        if(document.querySelector('.aurora-legend')) throw Error('stale legend')
      }
    })
    await page.waitForTimeout(700)
    const sample=await memory()
    report.globe.push(sample)
    if(batch%5===0 || batch===batches-1) console.log('globe',batch,sample)
    if(batch===0 && process.argv.includes('--heap')) start=await heapTypes()
  }
  if(start){
    await page.waitForTimeout(16000)
    report.settled=await memory()
    console.log('settled',report.settled)
    const end=await heapTypes()
    report.growth=[...end].map(([key,v])=>[key,v-(start.get(key)||0)]).sort((a,b)=>b[1]-a[1]).slice(0,25)
    console.log(report.growth)
  }
  assert.equal(calls,3)
  assert.equal(await page.evaluate(()=>window.lost),0)
  assert.equal(await page.locator('.is-legend-covered').count(),0)
  await button.click()
  for(const [width,height] of [[1440,900],[390,844],[320,568],[844,390]]){
    await page.setViewportSize({width,height})
    await page.waitForTimeout(650)
    const rect=await card.boundingBox()
    assert.ok(rect && rect.x>=0 && rect.x+rect.width<=width+1 && rect.y+rect.height<=height)
    await page.screenshot({path:dir+'/legend-'+width+'.png'})
    for(const b of await card.locator('button').all()) assert.ok(await b.evaluate(el=>el.scrollWidth<=el.clientWidth))
  }
}
async function immersive(){
  const coords=Array.from({length:360*181},(_,i)=>[Math.floor(i/181),i%181-90,Math.abs(i%181-90-60)<6?35:0])
  const body=JSON.stringify({'Forecast Time':'2026-12-10T23:28:00Z',coordinates:coords})
  let requests=0
  await page.route('**/ovation_aurora_latest.json',r=>{
    requests++
    return r.fulfill({contentType:'application/json',body})
  })
  await page.route('**/noaa-planetary-k-index-forecast.json',r=>r.fulfill({status:503,body:'offline'}))
  await page.addInitScript(()=>{
    for(const k of ['intro-seen-v1','tour-seen-v1','immersive-tour-seen-v2','seeded-v1'])
      localStorage.setItem('astro-landscape.onboarding-'+k,'1')
    localStorage.setItem('astro-landscape.settings.v1',JSON.stringify({locale:'fr',immersive:{terrainQuality:'low',terrainQualityChosen:true},immersiveMap:{desktopMode:'hidden',phoneOpen:false}}))
    window.losses=0
    document.addEventListener('webglcontextlost',()=>window.losses++,true)
  })
  await page.setViewportSize({width:980,height:640})
  await page.goto(base+'/?at=51,1.95&az=4&pitch=7&fov=90&t=2026-12-10T23:28Z&aurora=9,81&lens=14',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady(),null,{timeout:75000})
  await page.locator('[data-tour-anchor="vf-scene"]:visible').first().click()
  await page.getByRole('menuitem').filter({hasText:/Aurora|Aurores/}).first().click()
  const toggle=page.locator('input[name=aurora-enabled]')
  const forecast=page.locator('input[name=aurora-forecast]')
  await forecast.check()
  await page.locator('.aurora-report__stats').waitFor({timeout:8000})
  await page.screenshot({path:dir+'/forecast.png'})
  await forecast.uncheck()
  report.immersive=[]
  for(let batch=0;batch<4;batch++){
    await toggle.evaluate(async btn=>{
      for(let i=0;i<20;i++){
        btn.click()
        await new Promise(resolve=>setTimeout(resolve,130))
      }
    })
    await forecast.check()
    await page.locator('.aurora-report__stats').waitFor({timeout:8000})
    await forecast.uncheck()
    await page.waitForTimeout(500)
    const s=await memory()
    console.log('immersive',batch,s)
    report.immersive.push(s)
  }
  assert.equal(await page.evaluate(()=>window.losses),0)
  report.forecastRequests=requests
  assert.equal(requests,1)
  await page.keyboard.press('Escape')
  await page.locator('.immersive__exit:visible').first().click({timeout:6000})
  const exitDialog = page.locator('.spot-save-card[role="dialog"]')
  await exitDialog.locator('.spot-save-card__cancel').click()
  await page.locator('.immersive__exit:visible').first().click()
  await exitDialog.locator('.control-panel__primary').click()
  await page.waitForTimeout(1500)
  assert.equal(await page.locator('.immersive__exit:visible').count(),0)
  report.closed=await memory()
  console.log('closed',report.closed)
}
try {
  const all=!['--bench','--globe','--immersive'].some(flag=>process.argv.includes(flag))
  if(all || process.argv.includes('--bench')) await bench()
  if(all || process.argv.includes('--globe')) await globe()
  if(all || process.argv.includes('--immersive')) await immersive()
  assert.deepEqual(errors,[])
} finally {
  await writeFile(dir+'/results.json',JSON.stringify(report,null,2))
  await browser.close()
}
