import type {LocalId} from './foreground'

export type LocalModel={
  id:LocalId
  name:string
  height:number
  thumbnail:string
  luminous:boolean
}

export const limits={mb:32,triangles:250000,side:4096,pixels:24,parts:128}
export function objectPrompt(description:string,dimensions:string){
  const {mb,triangles,side,pixels,parts}=limits
  return [
    'Create one photorealistic 3D asset for a landscape photography planner.',
    'Subject: '+description.trim(),
    'Real-world dimensions: '+(dimensions.trim()||'use realistic proportions and scale')+'. Use metres, Y up. Centre the pivot at ground level, with the base at Y = 0.',
    'Model the subject from all sides. Use realistic PBR materials, UVs and subtle surface imperfections. Separate emissive parts such as windows if relevant. No ground plane, background, camera, lights, baked shadows or text.',
    'Export one self-contained static glTF 2.0 binary (.glb), under '+mb+' MiB. No external files, animation, rig, morph targets, instancing, Draco or mesh compression.',
    'Optimise for mobile WebGL. Aim for 50,000 triangles or fewer, maximum '+triangles+' triangles and '+parts+' mesh primitives. Embed JPEG or PNG textures, preferably 1024 px, maximum '+side+' px per side and '+pixels+' megapixels total.',
  ].join('\n\n')
}

// Keep the catalogue lightweight: opening the picker never reads the GLB blobs.
function open(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('astro-landscape.local-models',1)
    req.onupgradeneeded=()=>{
      req.result.createObjectStore('meta')
      req.result.createObjectStore('files')
    }
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result)
  })
}
async function transaction<R>(mode:IDBTransactionMode,run:(tx:IDBTransaction)=>IDBRequest<R>){
  const db=await open()
  try{
    return await new Promise<R>((resolve,reject)=>{
      const tx=db.transaction(['meta','files'],mode)
      tx.onabort=()=>reject(tx.error)
      try{
        const result=run(tx)
        tx.oncomplete=()=>resolve(result.result)
      }catch(error){tx.abort();reject(error)}
    })
  }finally{db.close()}
}
export function listModels():Promise<LocalModel[]>{
  return transaction('readonly',tx=>tx.objectStore('meta').getAll())
}
export function saveModel(meta:LocalModel,file:Blob){
  return transaction('readwrite',tx=>{
    tx.objectStore('files').add(file,meta.id)
    return tx.objectStore('meta').add(meta,meta.id)
  })
}
export function deleteModel(id:LocalId){
  return transaction('readwrite',tx=>{
    tx.objectStore('files').delete(id)
    return tx.objectStore('meta').delete(id)
  })
}
export async function readModel(id:LocalId){
  let meta:IDBRequest<LocalModel|undefined>
  const file=await transaction<Blob|undefined>('readonly',tx=>{
    meta=tx.objectStore('meta').get(id)
    return tx.objectStore('files').get(id)
  })
  if(!file||!meta!.result)throw Error('Missing local model')
  return {file,height:meta!.result.height}
}
