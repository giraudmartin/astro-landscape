import * as T from 'three'
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js'
import {attachStelProjector} from './stelProjector'

// Draw only pixels just outside the silhouette. Reuse the main depth test so
// closer objects and ridges still occlude the outline, even with log depth.
export function selectionOutline(renderer:T.WebGLRenderer,host:HTMLElement){
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
  const size=new T.Vector2()
  const mask=new T.Scene()
  const proxies=new Map<T.Mesh,T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>>()
  let selected:T.Group|undefined
  let target:T.WebGLRenderTarget|undefined
  let start=0
  const uniforms={
    tint:{value:new T.Color(getComputedStyle(host).getPropertyValue('--ui-primary').trim())},
    strength:{value:0},
    depthMap:{value:null as T.DepthTexture|null},
    stepUV:{value:new T.Vector2()},
  }
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms,
    vertexShader:`
      varying vec2 vUV;
      void main(){ vUV=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader:`
      varying vec2 vUV;
      uniform sampler2D depthMap;
      uniform vec2 stepUV;
      uniform vec3 tint;
      uniform float strength;
      void main(){
        if(texture2D(depthMap,vUV).r < 1.) discard;
        float z=1.;
        for(int i=0;i<8;i++){
          float a=float(i)*.78539816;
          vec2 d=vec2(cos(a),sin(a))*stepUV;
          z=min(z,texture2D(depthMap,vUV+d).r);
          z=min(z,texture2D(depthMap,vUV+.5*d).r);
        }
        if(z>=1.) discard;
        gl_FragDepth=z;
        gl_FragColor=vec4(tint,strength);
        #include <colorspace_fragment>
      }`,
  })
  const quad=new FullScreenQuad(material)

  function clear(){
    for(const proxy of proxies.values())proxy.material.dispose()
    proxies.clear()
    mask.clear()
    selected=undefined
  }
  function draw(root:T.Group|undefined,camera:T.Camera,now:number){
    if(root!==selected){
      clear()
      selected=root
      start=now
      root?.traverse(o=>{
        if(!(o instanceof T.Mesh))return
        const m=o.material
        const depth=new T.MeshBasicMaterial({colorWrite:false,side:m.side,
          alphaTest:m.alphaTest,map:m.alphaTest?m.map:null,alphaMap:m.alphaMap})
        attachStelProjector(depth,{terrainSafe:true})
        const proxy=new T.Mesh(o.geometry,depth)
        proxy.matrixAutoUpdate=false
        proxy.frustumCulled=false
        proxies.set(o,proxy)
        mask.add(proxy)
      })
    }
    if(!root?.visible)return false
    const previous=renderer.getRenderTarget()
    if(previous)size.set(previous.width,previous.height)
    else renderer.getDrawingBufferSize(size)
    if(!target){
      target=new T.WebGLRenderTarget(size.x,size.y,{depthTexture:new T.DepthTexture(size.x,size.y),format:T.RedFormat})
      uniforms.depthMap.value=target.depthTexture
    }
    target.setSize(size.x,size.y)
    for(const [object,proxy] of proxies){
      proxy.geometry=object.geometry
      proxy.visible=object.visible
      proxy.matrix.copy(object.matrixWorld)
      proxy.matrixWorldNeedsUpdate=true
    }
    const pulse=reduced.matches ? .55 : .5+.5*Math.cos((now-start)*Math.PI*2/2400)
    uniforms.strength.value=.24+.57*pulse
    uniforms.stepUV.value.set(1.5/renderer.domElement.clientWidth,1.5/renderer.domElement.clientHeight)
    const auto=renderer.autoClear
    try{
      renderer.autoClear=true
      renderer.setRenderTarget(target)
      renderer.render(mask,camera)
      renderer.setRenderTarget(previous)
      renderer.autoClear=false
      quad.render(renderer)
    }finally{
      renderer.setRenderTarget(previous)
      renderer.autoClear=auto
    }
    return !reduced.matches
  }
  return {draw,dispose(){
    clear()
    target?.dispose()
    material.dispose()
    quad.dispose()
  }}
}
