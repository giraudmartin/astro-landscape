import {randomBytes,createCipheriv} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {scanKey,openScan} from '../src/sadr3d.ts'
import assert from 'node:assert/strict'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {readFile,writeFile} from 'node:fs/promises'

const raw=await readFile(join(homedir(),'Sadr3D-Private/Namib.sadrkey'))
const key=await scanKey(Uint8Array.from(raw).buffer)
const browser=await chromium.launch({channel:'chromium',args:['--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage()
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!=='http://localhost')return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:
      '<script type="importmap">{"imports":{"three":"/build/three.module.js"}}</script>'})
    if(url.pathname==='/simplify.js')return route.fulfill({contentType:'text/javascript',path:'node_modules/meshoptimizer/meshopt_simplifier.js'})
    if(/^\/(build|examples\/jsm)\/[\w/.-]+\.js$/.test(url.pathname))
      return route.fulfill({contentType:'text/javascript',path:'node_modules/three'+url.pathname})
    return route.abort()
  })
  await page.goto('http://localhost/')
  for(const [id,name] of [['rondane','rondane_superlight_3_camp_tent'],['ringstind','ringstind_superlight_2_tent']]){
    const source=await readFile(join(homedir(),'Downloads',name+'.glb'))
    const result=await page.evaluate(async encoded=>{
      const T=await import('/build/three.module.js')
      const {GLTFLoader}=await import('/examples/jsm/loaders/GLTFLoader.js')
      const {GLTFExporter}=await import('/examples/jsm/exporters/GLTFExporter.js')
      const {MeshoptSimplifier:s}=await import('/simplify.js')
      await s.ready
      const loader=new GLTFLoader()
      const {scene}=await loader.parseAsync(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)).buffer,'')
      let triangles=0
      scene.traverse(m=>{
        if(!m.isMesh)return
        const g=m.geometry,mat=m.material
        const role=mat.name.split('.')[0]
        mat.name=role
        if(role==='ropes'||role==='details'){
          const idx=Uint32Array.from(g.index.array)
          const [indices]=s.simplify(idx,g.attributes.position.array,3,3*Math.floor(idx.length*(role==='ropes'?.12:.5)/3),.001,['Permissive'])
          const [remap,count]=s.compactMesh(indices)
          for(const [key,attr] of Object.entries(g.attributes)){
            const n=attr.itemSize,values=new Float32Array(count*n)
            for(let i=0;i<remap.length;i++)if(remap[i]<count)values.set(attr.array.subarray(i*n,i*n+n),remap[i]*n)
            g.setAttribute(key,new T.BufferAttribute(values,n))
          }
          g.setIndex(Array.from(indices))
        }
        triangles+=g.index.count/3
        for(const tex of Object.values(mat))if(tex?.isTexture){
          if(tex!==mat.map||(!mat.transparent&&!mat.alphaTest))tex.userData.mimeType='image/jpeg'
        }
      })
      const data=await new GLTFExporter().parseAsync(scene,{binary:true,maxTextureSize:1024})
      const {scene:model}=await loader.parseAsync(data,'')
      const world=new T.Scene(),camera=new T.OrthographicCamera(-2,2,2,-2,.01,40)
      camera.position.set(-5,3.8,9)
      camera.lookAt(0,.5,0)
      const sun=new T.DirectionalLight(0xfff3e5,2.4)
      sun.position.set(-4,6,4)
      world.add(model,new T.HemisphereLight(0xffffff,0xddd4c6,2.1),sun)
      const renderer=new T.WebGLRenderer({alpha:true,antialias:true})
      renderer.setSize(256,256)
      renderer.render(world,camera)
      const thumb=renderer.domElement.toDataURL('image/webp',.94)
      renderer.dispose()
      const file=await new Promise(resolve=>{
        const reader=new FileReader()
        reader.onload=()=>resolve(reader.result)
        reader.readAsDataURL(new Blob([data]))
      })
      return {file,thumb,triangles}
    },source.toString('base64'))
    const payload=gzipSync(Buffer.from(result.file.split(',')[1],'base64'))
    const iv=randomBytes(12)
    const cipher=createCipheriv('aes-256-gcm',raw,iv)
    cipher.setAAD(Buffer.from('SADR3D01:'+id))
    const file=Buffer.concat([Buffer.from('SADR3D01'),iv,cipher.update(payload),cipher.final(),cipher.getAuthTag()])
    assert(payload.equals(Buffer.from(await openScan(id,Uint8Array.from(file).buffer,key))))
    await writeFile('src/namib/'+id+'.sadr3d',file)
    await writeFile('prototypes/objets/thumbs/'+id+'.webp',Buffer.from(result.thumb.split(',')[1],'base64'))
    console.log(id,result.triangles,file.length)
  }
}finally{raw.fill(0);await browser.close()}
