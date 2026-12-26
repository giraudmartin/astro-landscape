import {describe,expect,it} from 'vitest'
import {createCipheriv,randomBytes} from 'node:crypto'
import {openScan,scanKey,scanParts} from '../sadr3d'

describe('Sadr3D v1',()=>{
  it('authenticates the catalogue id, key and payload before decoding',async()=>{
    const raw=randomBytes(32),iv=randomBytes(12)
    const enc=createCipheriv('aes-256-gcm',raw,iv)
    enc.setAAD(Buffer.from('SADR3D01:namib06'))
    const data=Buffer.from('test mesh')
    const file=Uint8Array.from(Buffer.concat([Buffer.from('SADR3D01'),iv,
      enc.update(data),enc.final(),enc.getAuthTag()]))
    const input=Uint8Array.from(raw)
    const key=await scanKey(input.buffer)
    expect(input.every(x=>x===0)).toBe(true)
    expect(key.extractable).toBe(false)
    expect(Buffer.from(await openScan('namib06',file.buffer,key))).toEqual(data)
    await expect(openScan('namib01',file.buffer,key)).rejects.toThrow()
    await expect(openScan('namib06',file.buffer,await scanKey(new ArrayBuffer(32)))).rejects.toThrow()
    file[20]^=1
    await expect(openScan('namib06',file.buffer,key)).rejects.toThrow()
  })
  it('rejects invalid key sizes, incomplete meshes and out-of-range indices',async()=>{
    await expect(scanKey(new ArrayBuffer(16))).rejects.toThrow()
    const bytes=new ArrayBuffer(16+32*3+6+2)
    new Uint32Array(bytes,0,4).set([3,3,1,1])
    expect(scanParts(bytes).position.length).toBe(9)
    expect(()=>scanParts(bytes.slice(0,-1))).toThrow()
    new Uint16Array(bytes,112,3)[2]=3
    expect(()=>scanParts(bytes)).toThrow()
  })
})
