import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {limits,readModel} from './localModels'
import type {LocalId} from './foreground'

type Problem='format'|'external'|'unsupported'|'weight'|'geometry'|'texture'|'storage'
export class ImportError extends Error {
  code:Problem
  constructor(code:Problem){super(code);this.code=code}
}
function invalid(code:Problem='format'):never{throw new ImportError(code)}

type Document={
  asset:{version:string}
  buffers:{uri?:string;byteLength:number}[]
  bufferViews:{byteOffset?:number;byteLength:number;buffer:number}[]
  images?:{uri?:string;bufferView:number;mimeType:string}[]
  accessors:{count:number;bufferView:number;sparse?:unknown}[]
  nodes:{mesh?:number;children?:number[];camera?:number}[]
  scenes:{nodes:number[]}[]
  meshes:{primitives:{attributes:{POSITION:number};indices?:number;mode?:number;targets?:unknown}[]}[]
  skins?:unknown[];animations?:unknown[];extensionsUsed?:string[];extensionsRequired?:string[]
}

// Read image headers before the browser allocates decoded pixels.
function dimensions(v:DataView,mime:string){
  if(mime==='image/png'&&v.getUint32(0)===0x89504e47&&v.getUint32(12)===0x49484452)
    return [v.getUint32(16),v.getUint32(20)]
  if(mime==='image/jpeg'&&v.getUint16(0)===0xffd8){
    let pos=2
    while(pos+9<v.byteLength&&v.getUint8(pos)===255){
      if(v.getUint8(pos+1)===255){pos++;continue}
      const marker=v.getUint8(pos+1)
      if([192,193,194].includes(marker))return [v.getUint16(pos+7),v.getUint16(pos+5)]
      if(marker===218)break
      pos+=2+v.getUint16(pos+2)
    }
  }
  return invalid('texture')
}
export function checkGlb(data:ArrayBuffer){
  if(data.byteLength>limits.mb*1024**2)invalid('weight')
  const view=new DataView(data)
  const u=(i:number)=>view.getUint32(i,true)
  if(data.byteLength<28||u(0)!==0x46546c67||u(4)!==2||u(8)!==data.byteLength||u(16)!==0x4e4f534a)invalid()
  const bin=28+u(12)
  if(bin>data.byteLength||u(bin-4)!==0x004e4942||bin+u(bin-8)!==data.byteLength)invalid()
  const doc:Document=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,u(12))), (key,value)=>{
    if(key==='uri')invalid('external')
    if(key==='extras'||key==='__proto__')return undefined
    if(key==='extensions'&&Object.keys(value).some(k=>!['KHR_materials_emissive_strength','KHR_texture_transform','KHR_mesh_quantization','KHR_materials_unlit','KHR_materials_ior','KHR_materials_specular'].includes(k)))invalid('unsupported')
    return value
  })
  if(doc.asset.version!=='2.0'||doc.buffers.length!==1||doc.buffers[0].byteLength>data.byteLength-bin)invalid()
  if(doc.skins?.length||doc.animations?.length||doc.scenes.length!==1)invalid('unsupported')
  for(const v of doc.bufferViews){
    if(v.buffer!==0||!Number.isSafeInteger(v.byteLength)||v.byteLength<=0||
      !Number.isSafeInteger(v.byteOffset??0)||(v.byteOffset??0)<0||(v.byteOffset??0)+v.byteLength>data.byteLength-bin)invalid()
  }
  let pixels=0,resize=false
  for(const im of doc.images??[]){
    const v=doc.bufferViews[im.bufferView]
    const [w,h]=dimensions(new DataView(data,bin+(v.byteOffset??0),v.byteLength),im.mimeType)
    pixels+=w*h
    if(!w||!h||Math.max(w,h)>limits.side||pixels>limits.pixels*1e6)invalid('texture')
    if(Math.max(w,h)>2048)resize=true
  }
  const count=(i:number)=>{
    const a=doc.accessors[i]
    if(!a||!Number.isSafeInteger(a.count)||a.count<=0||!doc.bufferViews[a.bufferView]||a.sparse)invalid()
    return a.count
  }
  let triangles=0,parts=0,vertices=0
  const visited=new Set<number>()
  function visit(index:number,depth:number){
    const node=doc.nodes[index]
    if(!node||visited.has(index)||depth>64||visited.size>=512)invalid('geometry')
    visited.add(index)
    if(node.mesh!==undefined){
      for(const p of doc.meshes[node.mesh].primitives){
        if(p.targets||(p.mode??4)!==4)invalid('unsupported')
        const positions=count(p.attributes.POSITION)
        vertices+=positions
        const n=p.indices===undefined?positions:count(p.indices)
        if(n%3)invalid()
        triangles+=n/3
        if(++parts>limits.parts||triangles>limits.triangles||vertices>3*limits.triangles)invalid('geometry')
      }
    }
    for(const child of node.children??[])visit(child,depth+1)
  }
  for(const node of doc.scenes[0].nodes)visit(node,0)
  if(!triangles)invalid()
  return {triangles,resize}
}

export function releaseModel(root:T.Group){
  const textures=new Set<T.Texture>()
  const materials=new Set<T.Material>()
  root.traverse(o=>{
    if(!(o instanceof T.Mesh))return
    o.geometry.dispose()
    materials.add(o.material)
  })
  for(const mat of materials){
    for(const value of Object.values(mat))if(value instanceof T.Texture)textures.add(value)
    mat.dispose()
  }
  for(const tex of textures){
    if(tex.image instanceof ImageBitmap)tex.image.close()
    tex.dispose()
  }
}

export async function parseModel(file:Blob,height?:number){
  if(file.size>limits.mb*1024**2)invalid('weight')
  const bytes=await file.arrayBuffer()
  const stats=checkGlb(bytes)
  const manager=new T.LoadingManager()
  let failed=false
  manager.onError=()=>{failed=true}
  manager.setURLModifier(url=>url.startsWith('blob:')?url:invalid('external'))
  const {scene}=await new GLTFLoader(manager).parseAsync(bytes,'')
  const root=new T.Group().add(scene)
  let luminous=false
  try{
    if(failed)invalid('texture')
    const bounds=new T.Box3().setFromObject(scene,true)
    const size=bounds.getSize(new T.Vector3())
    if(!size.toArray().every(Number.isFinite)||size.y<=0)invalid()
    const scale=height?height/size.y:1
    scene.position.set(-(bounds.min.x+bounds.max.x)/2,-bounds.min.y,-(bounds.min.z+bounds.max.z)/2).multiplyScalar(scale)
    scene.scale.setScalar(scale)
    const resized=new Set<T.Texture['source']>()
    scene.traverse(o=>{
      o.userData={}
      if(!(o instanceof T.Mesh))return
      const mat=o.material
      if(!(mat instanceof T.MeshStandardMaterial)&&!(mat instanceof T.MeshBasicMaterial))invalid('unsupported')
      mat.userData={}
      if(mat instanceof T.MeshStandardMaterial&&mat.emissive.getHex()!==0)luminous=true
      if(!o.geometry.attributes.normal)o.geometry.computeVertexNormals()
      for(const tex of Object.values(mat)){
        if(!(tex instanceof T.Texture)||resized.has(tex.source))continue
        const image=tex.image
        const ratio=2048/Math.max(image.width,image.height)
        if(ratio>=1)continue
        const canvas=document.createElement('canvas')
        canvas.width=Math.max(1,Math.round(image.width*ratio))
        canvas.height=Math.max(1,Math.round(image.height*ratio))
        canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height)
        tex.image=canvas
        resized.add(tex.source)
        if(image instanceof ImageBitmap)image.close()
      }
    })
    // Keep an inner transform so the editor can set the outer scale independently.
    return {root,size:size.multiplyScalar(scale),luminous,...stats}
  }catch(error){releaseModel(root);throw error}
}
export async function loadLocal(id:LocalId){
  const {file,height}=await readModel(id)
  return (await parseModel(file,height)).root
}
