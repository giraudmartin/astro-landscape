import {openScan} from './sadr3d.ts'

// One non-exportable private key per open page. Every response has a fresh
// 256-byte RSA-OAEP envelope followed by the encrypted SADR3D payload.
let visitor:Promise<CryptoKeyPair>|undefined
export async function fetchScan(id:string){
  const {subtle}=crypto
  visitor??=subtle.generateKey({name:'RSA-OAEP',modulusLength:2048,
    publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},false,['unwrapKey','wrapKey'])
  const pair=await visitor
  const body=await subtle.exportKey('spki',pair.publicKey)
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),15000)
  try{
    const res=await fetch('/api/scans/'+id,{method:'POST',mode:'same-origin',redirect:'error',
      headers:{'Content-Type':'application/octet-stream'},body,signal:controller.signal})
    if(res.status!==200||res.headers.get('content-type')!=='application/octet-stream')return null
    const packet=await res.arrayBuffer()
    const key=await subtle.unwrapKey('raw',packet.slice(0,256),pair.privateKey,'RSA-OAEP','AES-GCM',false,['decrypt'])
    return openScan(id,packet.slice(256),key)
  }finally{clearTimeout(timer)}
}
