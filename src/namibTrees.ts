import * as T from 'three'
import {scanParts} from './sadr3d'
import {fetchScan} from './scanSession'
import {attachStelProjector} from './stelProjector'
import sizes from './namib/sizes.json'

type Tree=keyof typeof sizes
export function isTree(id:string):id is Tree {return Object.hasOwn(sizes,id)}
const views=import.meta.glob<string>('./namib/*.webp',{query:'?url',import:'default',eager:true})
const sheets=new WeakMap<T.Group,HTMLImageElement>()

async function makeTree(data:ArrayBuffer){
  const parts=scanParts(data)
  const decode=(bytes:Uint8Array<ArrayBuffer>)=>createImageBitmap(new Blob([bytes],{type:'image/jpeg'}),
    {imageOrientation:'none',colorSpaceConversion:'none'})
  const [color,normal]=await Promise.allSettled([decode(parts.color),decode(parts.bump)])
  if(color.status!=='fulfilled'||normal.status!=='fulfilled'){
    if(color.status==='fulfilled')color.value.close()
    if(normal.status==='fulfilled')normal.value.close()
    throw Error('Invalid scan texture')
  }
  parts.color.fill(0)
  parts.bump.fill(0)
  const map=new T.Texture(color.value),normalMap=new T.Texture(normal.value)
  map.colorSpace=T.SRGBColorSpace
  map.flipY=normalMap.flipY=false
  map.needsUpdate=normalMap.needsUpdate=true
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(parts.position,3))
  geometry.setAttribute('normal',new T.BufferAttribute(parts.normal,3))
  geometry.setAttribute('uv',new T.BufferAttribute(parts.uv,2))
  geometry.setIndex(new T.BufferAttribute(parts.index,1))
  geometry.addEventListener('dispose',()=>new Uint8Array(data).fill(0))
  const material=new T.MeshStandardMaterial({map,normalMap,normalScale:new T.Vector2(.65,.65),
    metalness:0,roughness:.92,side:T.DoubleSide})
  return new T.Group().add(new T.Mesh(geometry,material))
}

export async function loadTree(id:Tree){
  if(globalThis.crypto?.subtle&&!import.meta.env.VITE_RENDER_ONLY){
    try{
      const data=await fetchScan(id)
      if(data)return await makeTree(data)
    }catch{
      // Keep placements usable when offline or when a packet fails validation.
    }
  }
  const root=new T.Group()
  sheets.set(root,await new T.ImageLoader().loadAsync(views['./namib/'+id+'.webp']))
  return root
}

export function treeSize(id:Tree){return sizes[id].size}

// Without access to the private mesh, use rendered views. Share the sheet, upload one cropped
// frame per placement and keep independent rotation for duplicates.
export function placeTree(asset:T.Group,root:T.Group,id:Tree){
  const sheet=sheets.get(asset)
  if(!sheet)return
  const {w,h,mid}=sizes[id]
  const canvas=document.createElement('canvas')
  const width=canvas.width=sheet.width/4,height=canvas.height=sheet.height/6
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  const mat=new T.MeshStandardMaterial({map,alphaTest:.32,roughness:1,side:T.DoubleSide})
  attachStelProjector(mat,{terrainSafe:true})
  const mesh=new T.Mesh(new T.PlaneGeometry(w,h,16,16),mat)
  mesh.position.y=mid
  root.add(mesh)
  // Transparent gaps between branches must not intercept picking or focus.
  mesh.raycast=function(ray,hits){
    const candidates:T.Intersection[]=[]
    T.Mesh.prototype.raycast.call(this,ray,candidates)
    for(const hit of candidates){
      const uv=hit.uv
      if(uv && ctx.getImageData(uv.x*width,(1-uv.y)*height,1,1).data[3]>=82)hits.push(hit)
    }
  }
  let frame=-1
  return {
    update(camera:T.Vector3,yaw:number){
      const view=Math.atan2(camera.x-root.position.x,camera.z-root.position.z)
      root.rotation.y=view
      const next=T.MathUtils.euclideanModulo(Math.round((yaw-view)*12/Math.PI),24)
      if(frame===next)return false
      frame=next
      ctx.clearRect(0,0,width,height)
      ctx.drawImage(sheet,frame%4*width,Math.floor(frame/4)*height,width,height,0,0,width,height)
      map.needsUpdate=true
      return true
    },
    dispose(){mesh.geometry.dispose();mat.dispose();map.dispose()},
  }
}
