import { chromium } from 'playwright'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const source = readFileSync(new URL('./models/observateur.glb',import.meta.url),'base64')
const bundle = await build({
  stdin:{resolveDir:fileURLToPath(new URL('.',import.meta.url)),contents:`
    import * as T from 'three'
    import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
    const renderer=new T.WebGLRenderer({antialias:true})
    renderer.setSize(960,380)
    document.body.append(renderer.domElement)
    const scene=new T.Scene()
    scene.background=new T.Color(0x263344)
    const sun=new T.DirectionalLight(0xffefd7,2.4)
    sun.position.set(1,2,2)
    scene.add(sun,new T.HemisphereLight(0xfafaff,0xcca47d,1.9))
    const camera=new T.OrthographicCamera(-.136,.136,.1615,-.1615,.01,10)
    new GLTFLoader().parse(Uint8Array.from(atob(MODEL),c=>c.charCodeAt(0)).buffer,'',({scene:root})=>{
      scene.add(root)
      const target=new T.Vector3(-.72,1.913,.036)
      renderer.setScissorTest(true)
      const renderAngles=(angles)=>angles.forEach((a,i)=>{
        renderer.setViewport(i*320,0,320,380)
        renderer.setScissor(i*320,0,320,380)
        camera.position.copy(target).add(new T.Vector3(Math.sin(a),.05,Math.cos(a)))
        camera.lookAt(target)
        sun.position.copy(camera.position).sub(target).addScalar(.45)
        renderer.render(scene,camera)
      })
      renderAngles([.1,1.67,3.21])
      window.showHead=()=>{
        target.set(-.025,1.588,0)
        renderAngles([-2.03,-.83,-3.29])
      }
      window.showPose=()=>{
        renderer.setScissorTest(false)
        renderer.setSize(760,740)
        const view=new T.OrthographicCamera(-.705,.705,.687,-.687,.01,10)
        const center=new T.Vector3(-.31,1.63,.036)
        view.position.copy(center).add(new T.Vector3(-.48,.46,-2))
        view.lookAt(center)
        sun.position.set(-1,2,-2)
        renderer.render(scene,view)
      }
      document.title='ready'
    })
  `},define:{MODEL:JSON.stringify(source)},bundle:true,write:false
})
const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:960,height:380}})
  await page.setContent('<body style="margin:0">')
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  await page.waitForFunction(()=>document.title==='ready')
  await page.screenshot({path:'artifacts/objets/main.png'})
  await page.evaluate(()=>window.showHead())
  await page.screenshot({path:'artifacts/objets/portrait.png'})
  await page.setViewportSize({width:760,height:740})
  await page.evaluate(()=>window.showPose())
  await page.screenshot({path:'artifacts/objets/geste.png'})
}finally{
  await browser.close()
}
