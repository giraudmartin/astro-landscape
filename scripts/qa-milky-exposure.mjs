// Isolate the actual EXR layer so catalogue stars cannot mask a static Milky Way.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'

const server = await createServer({ logLevel:'silent', server:{ host:'127.0.0.1', port:5199, hmr:false } })
const browser = await chromium.launch({ channel:'chromium', args:['--enable-unsafe-swiftshader'] })
try {
  await server.listen()
  const page = await browser.newPage()
  const errors = []
  page.on('console', m => { if (m.type()==='error') errors.push(m.text()) })
  await page.route('**/qa-mw', route => route.fulfill({ contentType:'text/html', body:'<!doctype html>' }))
  await page.goto(server.resolvedUrls.local[0]+'qa-mw')
  const {results, stars, samples, arcs} = await page.evaluate(async () => {
    const THREE = await import('/node_modules/three/build/three.module.js')
    const {createNightSky} = await import('/src/nightSky.ts')
    const {timelapseStarTrailArcRad} = await import('/src/timelapse.ts')
    const sky = createNightSky()
    const renderer = new THREE.WebGLRenderer({logarithmicDepthBuffer:true})
    let w=800, h=520
    renderer.setSize(w,h)
    const camera = new THREE.PerspectiveCamera(26,w/h,1,450000)
    camera.lookAt(1,0,0)
    const scene = new THREE.Scene()
    scene.add(sky.root)
    const frame = {camera,utcMs:Date.UTC(2026,6,1),lat:45,lon:6,elevationM:100,
      sunAltitudeDeg:-30,drawingHeight:h,projectLabels:false}
    for (let n=0;n<150;n++) {
      sky.update(frame)
      const tiles = sky.root.getObjectByName('nasaSkyTiles:milkyway')
      if (tiles?.children.length>=6) break
      await new Promise(resolve=>setTimeout(resolve,80))
    }
    sky.vectors.root.visible=false
    const gl=renderer.getContext()
    function render(seconds, support='fixed') {
      sky.vectors.setStarTrailArcRad(timelapseStarTrailArcRad(seconds,support),h)
      renderer.render(scene,camera)
      const px=new Uint8Array(w*h*4)
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,px)
      return px
    }
    const base=render(0)
    const results = [render(25),render(300),render(300,'equatorial'),render(0)].map(px=>{
      let changed=0, flux=0, original=0
      for(let i=1;i<px.length;i+=4) {
        if(px[i]!==base[i]) changed++
        flux+=px[i]
        original+=base[i]
      }
      return {changed,ratio:flux/original}
    })
    sky.vectors.root.visible=true
    camera.fov=62
    camera.updateProjectionMatrix()
    const samples = {}
    function starField(photoCapture, seconds=0, starMagDepth=0) {
      sky.update({...frame,showMilkyWay:false,photoCapture,starMagDepth})
      const pixels=render(seconds)
      if (photoCapture || !starMagDepth) samples[photoCapture ? seconds : 'finder'] = renderer.domElement.toDataURL()
      let lit=0, bright=0
      for(let i=1;i<pixels.length;i+=4) {
        if(pixels[i]>4) lit++
        if(pixels[i]>40) bright++
      }
      const limit=sky.vectors.points.material.uniforms.uMagLimit.value
      return {lit,bright,limit}
    }
    const stars=[starField(false),starField(true),starField(true,25),starField(false),starField(false,0,2),starField(true,21600)]
    // Measure trail contrast against a bright sky at portrait photo resolution.
    // Compare each exposure with its own blurred Milky Way, pixel for pixel.
    w=1188
    h=1782
    renderer.setSize(w,h)
    camera.aspect=w/h
    camera.fov=84
    camera.updateProjectionMatrix()
    camera.lookAt(0,.5,1)
    renderer.setClearColor(0x303640)
    const arcs=[]
    for (const seconds of [1800,3600,10800,21600]) {
      sky.update({...frame, drawingHeight:h, photoCapture:true, lightPollutionStarBrightMul:.7,
        lightPollutionMagPenalty:1, starTrailArcRad:timelapseStarTrailArcRad(seconds,'fixed')})
      sky.vectors.root.visible=false
      const background=render(seconds)
      sky.vectors.root.visible=true
      const image=render(seconds)
      let visible=0, clipped=0
      for(let i=1;i<image.length;i+=4) {
        if (image[i]-background[i]>24) visible++
        if (image[i]===255 && background[i]<255) clipped++
      }
      arcs.push({seconds,visible,clipped})
      const preview=document.createElement('canvas')
      preview.width=w/2
      preview.height=h/2
      preview.getContext('2d').drawImage(renderer.domElement,0,0,w/2,h/2)
      samples['portrait-'+seconds]=preview.toDataURL()
    }
    return {results,stars,samples,arcs}
  })
  await mkdir('artifacts/stars',{recursive:true})
  for (const [name,url] of Object.entries(samples)) {
    await writeFile('artifacts/stars/'+name+'.png', Buffer.from(url.split(',')[1],'base64'))
  }
  console.table(results)
  assert.deepEqual(errors,[])
  assert(results[0].changed>0 && results[1].changed>results[0].changed)
  assert(results.every(row=>Math.abs(row.ratio-1)<.05))
  assert.equal(results[2].changed+results[3].changed,0)
  console.table(stars)
  console.table(arcs)
  // Increasing exposure should extend the visible arcs, not wash them out.
  for (const [i,arc] of arcs.entries()) {
    assert(arc.visible > 30000 && arc.clipped < arc.visible * .02)
    if (i) assert(arc.visible > arcs[i-1].visible * 1.4)
  }
  assert(stars[1].lit>stars[0].lit)
  assert.equal(stars[1].limit,stars[2].limit)
  assert.deepEqual(stars[0],stars[3])
  assert(stars[1].bright>stars[4].bright)
  assert(stars[5].lit>stars[1].lit)
} finally {
  await browser.close()
  await server.close()
}
