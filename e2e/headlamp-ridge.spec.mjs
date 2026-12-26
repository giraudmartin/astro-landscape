import {test,expect} from './fixtures.mjs'

test('la frontale traverse la silhouette du relief lointain, sans traverser un obstacle proche',async({page,isMobile})=>{
  await page.route('**/beam-test',route=>route.fulfill({contentType:'text/html',body:'<body></body>'}))
  await page.goto('/beam-test')
  const result=await page.evaluate(async compact=>{
    const {headlamps}=await import('/src/humans/headlamps.ts')
    const {stelModeUniform}=await import('/src/stelProjector.ts')
    const T=await import('/node_modules/three/build/three.module.js')
    stelModeUniform.value=2
    const renderer=new T.WebGLRenderer({logarithmicDepthBuffer:true})
    renderer.setSize(256,128)
    const scene=new T.Scene(),group=new T.Group()
    const camera=new T.PerspectiveCamera(45,2,.01,1000)
    camera.position.z=5
    const source=new T.Object3D()
    source.position.x=-2
    source.rotation.y=Math.PI/2
    group.add(source)
    const plane=new T.PlaneGeometry(500,500)
    const ridge=new T.Mesh(plane,new T.MeshBasicMaterial({color:0}))
    const veil=new T.Mesh(plane,new T.MeshBasicMaterial({color:0,transparent:true,opacity:.72,depthWrite:false}))
    veil.position.z=-200
    veil.renderOrder=19
    scene.add(group,ridge,veil)
    const lights=headlamps(renderer,scene,compact)
    lights.update([{source,power:.6,angle:24,red:false}],group,[],camera,.45,null)
    const gl=renderer.getContext()
    const sample=z=>{
      ridge.visible=z!==null
      ridge.position.z=z??0
      renderer.render(scene,camera)
      const data=new Uint8Array(32*8*4)
      gl.readPixels(112,60,32,8,gl.RGBA,gl.UNSIGNED_BYTE,data)
      return data.filter((_,i)=>i%4===0).reduce((a,b)=>a+b,0)/256
    }
    const sky=sample(null),mountain=sample(-100),obstacle=sample(3)
    lights.dispose()
    renderer.dispose()
    return {sky,mountain,obstacle}
  },isMobile)
  expect(result.mountain).toBeGreaterThan(15)
  expect(result.obstacle).toBeLessThan(1)
  expect(Math.abs(result.sky-result.mountain),JSON.stringify(result)).toBeLessThan(2)
})
