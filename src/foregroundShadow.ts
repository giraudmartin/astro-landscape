import * as T from 'three'

// Orthographic sun depth for nearby props only. No change to Sphere's global
// shadow settings, sky, or terrain draw calls. A stationary rail view reuses it.
export function foregroundShadow(renderer:T.WebGLRenderer,compact:boolean){
  const size=compact?512:1024
  const scene=new T.Scene()
  const camera=new T.OrthographicCamera()
  const transform=new T.Matrix4()
  const opaque=new T.MeshDepthMaterial({side:T.DoubleSide})
  type ProxyMesh=T.Mesh<T.BufferGeometry,T.MeshDepthMaterial>
  const casters=new Map<T.Mesh,{root:T.Group,proxy:ProxyMesh}>()
  const bounds=new T.Box3()
  const center=new T.Vector3()
  const sun=new T.Vector3()
  const result={transform,texture:null as T.DepthTexture|null,strength:0}
  let target:T.WebGLRenderTarget|null=null
  let dirty=true

  function track(root:T.Group){
    root.traverse(obj=>{
      if(!(obj instanceof T.Mesh))return
      const m=obj.material
      const depth=m.alphaTest>0
        ?new T.MeshDepthMaterial({map:m.map,alphaTest:m.alphaTest,side:T.DoubleSide})
        :opaque
      const proxy=new T.Mesh(obj.geometry,depth)
      proxy.matrixAutoUpdate=false
      scene.add(proxy)
      casters.set(obj,{root,proxy})
    })
    dirty=true
  }
  function forget(root:T.Group){
    root.traverse(obj=>{
      if(!(obj instanceof T.Mesh))return
      const proxy=casters.get(obj)?.proxy
      if(!proxy)return
      if(proxy.material!==opaque)proxy.material.dispose()
      scene.remove(proxy)
      casters.delete(obj)
    })
    dirty=true
    if(!casters.size){
      target?.dispose()
      target=null
      result.texture=null
      result.strength=0
    }
  }
  function render(direction:T.Vector3,brightness:number){
    result.strength=0
    if(!casters.size||direction.y<.025||brightness<=0)return result
    for(const [object,{root,proxy}] of casters){
      if(proxy.geometry!==object.geometry){proxy.geometry=object.geometry;dirty=true}
      if(proxy.visible!==(root.visible&&object.visible)){
        proxy.visible=root.visible&&object.visible
        dirty=true
      }
      if(!proxy.visible)continue
      if(!proxy.matrix.equals(object.matrixWorld)){
        proxy.matrix.copy(object.matrixWorld)
        proxy.matrixWorldNeedsUpdate=true
        dirty=true
      }
    }
    result.strength=.6*T.MathUtils.smoothstep(direction.y,.025,.21)*Math.min(1,brightness)
    if(!dirty&&sun.distanceToSquared(direction)<1e-7)return result
    scene.updateMatrixWorld()
    bounds.makeEmpty()
    for(const {proxy} of casters.values())if(proxy.visible)bounds.expandByObject(proxy)
    if(bounds.isEmpty())return {...result,strength:0}
    bounds.getCenter(center)
    const radius=Math.max(.25,bounds.getSize(new T.Vector3()).length()*.53)
    if(radius>160)return {...result,strength:0}
    if(!target){
      target=new T.WebGLRenderTarget(size,size,{depthTexture:new T.DepthTexture(size,size)})
      result.texture=target.depthTexture
    }
    camera.position.copy(center).addScaledVector(direction,radius*2)
    camera.lookAt(center)
    Object.assign(camera,{left:-radius,right:radius,top:radius,bottom:-radius,near:.01,far:radius*4})
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    transform.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    const previous=renderer.getRenderTarget()
    const auto=renderer.autoClear
    try{
      renderer.autoClear=true
      renderer.setRenderTarget(target)
      renderer.render(scene,camera)
      sun.copy(direction)
      dirty=false
    }finally{
      renderer.setRenderTarget(previous)
      renderer.autoClear=auto
    }
    return result
  }
  return {track,forget,render,invalidate(){dirty=true},dispose(){
    target?.dispose()
    opaque.dispose()
  }}
}
export type SunShadow=ReturnType<ReturnType<typeof foregroundShadow>['render']>
