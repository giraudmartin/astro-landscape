import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import type {IncomingMessage,ServerResponse} from 'node:http'
import {openScan,scanKey} from '../src/sadr3d.ts'

type Settings={root:string;keyFile:string;origin?:string}
const local=['127.0.0.1','::1','::ffff:127.0.0.1']

// The master key never leaves this process. Each reply is re-encrypted for
// one browser key. Origin checks prevent hotlinking, not extraction by a viewer.
export function scanHandler({root,keyFile,origin}:Settings){
  let active=0
  return async(req:IncomingMessage,res:ServerResponse)=>{
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('X-Content-Type-Options','nosniff')
    const stop=(code:number)=>{res.statusCode=code;res.end()}
    const id=/^\/(namib0[1-6]|rondane|ringstind|human)$/.exec(req.url??'')?.[1]
    const host=req.headers.host??''
    const localHost=/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
    if(!id||req.method!=='POST'||!local.includes(req.socket.remoteAddress??'')||
       (!origin&&(!localHost||req.headers.forwarded||req.headers['x-forwarded-for']))||
       req.headers.origin!==(origin??'http://'+host)||
       (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')||
       req.headers['content-type']!=='application/octet-stream')return stop(403)
    if(active>=24)return stop(503)
    if(Number(req.headers['content-length'])>512)return stop(413)
    active++
    try{
      const chunks:Buffer[]=[]
      let size=0
      for await(const chunk of req){
        size+=chunk.length
        if(size>512)return stop(413)
        chunks.push(chunk)
      }
      const {subtle}=crypto
      const recipient=await subtle.importKey('spki',Buffer.concat(chunks),
        {name:'RSA-OAEP',hash:'SHA-256'},true,['wrapKey']).catch(()=>null)
      if(!recipient)return stop(400)
      const algorithm=recipient.algorithm as {name:string;modulusLength:number;publicExponent:Uint8Array}
      if(algorithm.modulusLength!==2048||Buffer.from(algorithm.publicExponent).toString('hex')!=='010001')return stop(400)
      const raw=await readFile(keyFile)
      const bytes=Uint8Array.from(raw).buffer
      raw.fill(0)
      const master=await scanKey(bytes)
      const file=await readFile(join(root,id+'.sadr3d'))
      const session=await subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt'])
      const wrapped=await subtle.wrapKey('raw',session,recipient,'RSA-OAEP')
      const iv=crypto.getRandomValues(new Uint8Array(12))
      const mesh=await openScan(id,Uint8Array.from(file).buffer,master)
      try{
        const ciphertext=await subtle.encrypt({name:'AES-GCM',iv,
          additionalData:new TextEncoder().encode('SADR3D01:'+id)},session,mesh)
        res.setHeader('Content-Type','application/octet-stream')
        res.end(Buffer.concat([Buffer.from(wrapped),Buffer.from('SADR3D01'),iv,Buffer.from(ciphertext)]))
      }finally{new Uint8Array(mesh).fill(0)}
    }catch(error){
      if(!origin&&(error as NodeJS.ErrnoException).code==='ENOENT')return stop(204)
      console.error('Sadr3D scan unavailable:',id)
      stop(503)
    }finally{active--}
  }
}
