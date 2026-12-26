// SADR3D v1. The authenticated context binds each encrypted file to its
// version and catalogue id, including when a single key protects a collection.
const encoder=new TextEncoder()
const magic=encoder.encode('SADR3D01')
const headerSize=magic.length+12

export async function scanKey(raw:ArrayBuffer){
  if(raw.byteLength!==32)throw Error('Invalid Sadr3D key')
  try{
    return await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt'])
  }finally{new Uint8Array(raw).fill(0)}
}

export async function openScan(id:string,file:ArrayBuffer,key:Awaited<ReturnType<typeof scanKey>>){
  const bytes=new Uint8Array(file)
  if(bytes.length<headerSize+16||magic.some((b,i)=>bytes[i]!==b))throw Error('Invalid Sadr3D file')
  return crypto.subtle.decrypt({
    name:'AES-GCM',iv:bytes.subarray(magic.length,headerSize),
    additionalData:encoder.encode('SADR3D01:'+id),tagLength:128,
  },key,bytes.subarray(headerSize))
}

// Four little-endian lengths, planar position, normal, UV, uint16 indices,
// followed by the two JPEG maps. Never deserialize executable scene graphs.
export function scanParts(buffer:ArrayBuffer){
  const [n,count,colorBytes,normalBytes]=new Uint32Array(buffer,0,4)
  const offset=16+32*n+2*count
  if(!n||n>65535||!count||count%3||!colorBytes||!normalBytes||
    offset+colorBytes+normalBytes!==buffer.byteLength)throw Error('Invalid Sadr3D mesh')
  const index=new Uint16Array(buffer,16+32*n,count)
  if(index.some(i=>i>=n))throw Error('Invalid Sadr3D index')
  return {
    position:new Float32Array(buffer,16,3*n),
    normal:new Float32Array(buffer,16+12*n,3*n),
    uv:new Float32Array(buffer,16+24*n,2*n),index,
    color:new Uint8Array(buffer,offset,colorBytes),
    bump:new Uint8Array(buffer,offset+colorBytes,normalBytes),
  }
}
