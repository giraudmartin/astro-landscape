import {homedir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {mkdir,readFile,writeFile} from 'node:fs/promises'

// Offline WebGL render. No HTTP listener, no access to the Internet.
const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
const out='src/namib'
await mkdir(out,{recursive:true})
const data={}
try{
 const page=await browser.newPage()
 await page.route('**/*',async route=>{
   const url=new URL(route.request().url())
   if(url.origin!=='http://localhost')return route.abort()
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:
    '<script type="importmap">{"imports":{"three":"/build/three.module.js"}}</script>'})
   if(/^\/(build|examples\/jsm)\/[\w/.-]+\.js$/.test(url.pathname))
     return route.fulfill({contentType:'text/javascript',path:'node_modules/three'+url.pathname})
   return route.abort()
 })
 await page.goto('http://localhost/')
 for(const id of ['namib06','namib01','namib02','namib03','namib04','namib05']){
   const payload=(await readFile(join(homedir(),'Sadr3D-Private','Namib',id+'.glb'))).toString('base64')
   const {atlas,thumb,meta}=await page.evaluate(async encoded=>{
     const T=await import('/build/three.module.js')
     const {GLTFLoader}=await import('/examples/jsm/loaders/GLTFLoader.js')
     const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)).buffer,'')
     const box=new T.Box3().setFromObject(scene,true)
     const size=box.getSize(new T.Vector3()).toArray()
     let radius=0
     scene.traverse(m=>{
       if(!m.isMesh)return
       const pos=m.geometry.attributes.position
       const v=new T.Vector3()
       for(let i=0;i<pos.count;i++){
         v.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld)
         radius=Math.max(radius,Math.hypot(v.x,v.z))
       }
     })
     const w=2.04*radius,h=size[1]*1.025,mid=(box.max.y+box.min.y)/2
     const width=Math.min(768,Math.round(640*w/h)),height=Math.round(width*h/w)
     const canvas=document.createElement('canvas'),preview=document.createElement('canvas')
     canvas.width=4*width;canvas.height=6*height
     const ctx=canvas.getContext('2d')
     const renderer=new T.WebGLRenderer({alpha:true,antialias:true})
     renderer.setSize(width*2,height*2)
     const camera=new T.OrthographicCamera(-w/2,w/2,h/2,-h/2,.01,60)
     camera.position.set(0,mid,25)
     const light=new T.DirectionalLight(0xfff3e5,2.1)
     light.position.set(-4,6,4)
     const world=new T.Scene()
     world.add(scene,new T.HemisphereLight(0xffffff,0xddd4c6,1.9),light)
     for(let i=0;i<24;i++){
       scene.rotation.y=i*Math.PI/12
       renderer.render(world,camera)
       ctx.drawImage(renderer.domElement,i%4*width,Math.floor(i/4)*height,width,height)
     }
     preview.width=192;preview.height=192
     const scale=186/Math.max(width,height)
     preview.getContext('2d').drawImage(canvas,0,0,width,height,96-width*scale/2,96-height*scale/2,width*scale,height*scale)
     renderer.dispose();renderer.forceContextLoss()
     return {atlas:canvas.toDataURL('image/webp',.88),thumb:preview.toDataURL('image/webp',.92),meta:{size,w,h,mid}}
   },payload)
   for(const [path,url] of [[out,'atlas'],['prototypes/objets/thumbs','thumb']]){
     const image=url==='atlas'?atlas:thumb
     if(!image.startsWith('data:image/webp'))throw Error(id)
     await writeFile(path+'/'+id+'.webp',Buffer.from(image.split(',')[1],'base64'))
   }
   data[id]=meta
   console.log(id,meta)
 }
 await writeFile(out+'/sizes.json',JSON.stringify(data,(_,v)=>typeof v==='number'?+v.toFixed(5):v,2)+'\n')
}finally{await browser.close()}
