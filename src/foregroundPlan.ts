import * as T from 'three'

// Capture once per shared GLB, before the immersive projection modifies materials.
// X points east and -Z north. WebGL reads rows starting at the bottom.
export function capturePlan(renderer:T.WebGLRenderer,root:T.Group,size:number[]){
  const [x,y,z]=size
  const density=512/Math.max(x,z)
  const w=Math.max(1,Math.round(x*density)),h=Math.max(1,Math.round(z*density))
  const target=new T.WebGLRenderTarget(w,h,{colorSpace:T.SRGBColorSpace})
  const scene=new T.Scene()
  const light=new T.DirectionalLight(0xfff4dd,2.1)
  light.position.set(-4,7,-3)
  scene.add(root,light,new T.HemisphereLight(0xffffff,0xddddff,1.65))
  const camera=new T.OrthographicCamera(-x/2,x/2,z/2,-z/2,.01,y+2)
  camera.position.y=y+1
  camera.rotation.x=-Math.PI/2
  const previous=renderer.getRenderTarget()
  const color=renderer.getClearColor(new T.Color())
  const alpha=renderer.getClearAlpha()
  const pixels=new Uint8Array(w*h*4)
  try{
    renderer.setRenderTarget(target)
    renderer.setClearColor(0,0)
    renderer.clear()
    renderer.render(scene,camera)
    renderer.readRenderTargetPixels(target,0,0,w,h,pixels)
  }finally{
    scene.remove(root)
    renderer.setRenderTarget(previous)
    renderer.setClearColor(color,alpha)
    target.dispose()
  }
  const canvas=document.createElement('canvas')
  canvas.width=w
  canvas.height=h
  const ctx=canvas.getContext('2d')!
  const image=ctx.createImageData(w,h)
  for(let row=0;row<h;row++)
    image.data.set(pixels.subarray(row*w*4,(row+1)*w*4),(h-1-row)*w*4)
  ctx.putImageData(image,0,0)
  return canvas.toDataURL()
}
