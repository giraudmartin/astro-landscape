import {describe,expect,it} from 'vitest'
import {checkGlb,ImportError} from '../glbImport'
import {limits,objectPrompt} from '../localModels'
import {normalizeForeground,placement} from '../foreground'

function sample(patch:Record<string,unknown>={},side=1024){
  const scene={asset:{version:'2.0'},buffers:[{byteLength:64}],bufferViews:[{byteLength:64,buffer:0}],
    images:[{bufferView:0,mimeType:'image/png'}],accessors:[{bufferView:0,count:3}],
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],nodes:[{mesh:0}],scenes:[{nodes:[0]}],...patch}
  const text=JSON.stringify(scene)
  const json=new TextEncoder().encode(text.padEnd(Math.ceil(text.length/4)*4))
  const bytes=new ArrayBuffer(28+json.length+64)
  const v=new DataView(bytes)
  ;[0x46546c67,2,bytes.byteLength,json.length,0x4e4f534a].forEach((n,i)=>v.setUint32(i*4,n,true))
  new Uint8Array(bytes,20,json.length).set(json)
  const base=20+json.length
  v.setUint32(base,64,true)
  v.setUint32(base+4,0x004e4942,true)
  v.setUint32(base+8,0x89504e47)
  v.setUint32(base+20,0x49484452)
  v.setUint32(base+24,side)
  v.setUint32(base+28,side)
  return bytes
}

describe('personal GLB library',()=>{
  it('uses the same constraints for validation and prompts',()=>{
    const prompt=objectPrompt('pierre','2 × 1 m')
    for(const n of Object.values(limits))expect(prompt).toContain(String(n))
    expect(prompt).toContain('pierre')
    expect(prompt).toContain('2 × 1 m')
    expect(checkGlb(sample({},4096))).toEqual({triangles:1,resize:true})
  })
  it('rejects external files, excessive complexity, animations and cyclic graphs',()=>{
    for(const bad of [
      {images:[{uri:'https://example.invalid/texture.png'}]},
      {buffers:[{uri:'file.bin'}]},
      {animations:[{}]},
      {nodes:[{children:[0]}]},
      {accessors:[{bufferView:0,count:limits.triangles*3+3}]},
      {meshes:[{primitives:Array(limits.parts+1).fill({attributes:{POSITION:0}})}]},
    ])expect(()=>checkGlb(sample(bad))).toThrow(ImportError)
    expect(()=>checkGlb(sample({},limits.side+1))).toThrow('texture')
    expect(()=>checkGlb(new ArrayBuffer(limits.mb*1024**2+1))).toThrow('weight')
  })
  it('stores only a reference in the framing and drops invalid ids',()=>{
    const item=placement('local:2f039ea8-68d7-4791-902f-20e86f13c239',{lat:0,lon:0})
    expect(normalizeForeground([{...item,model:'local:invalid'},{...item,file:'anything'}])).toEqual([item])
  })
})
