import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {attachStelProjector} from '../stelProjector'

export type Lamp={source:T.Mesh;power:number;angle:number;red:boolean}
const slots=4
const beamLength=18
function uniforms(){
  return {
    uLampCount:{value:0},uLampDepth:{value:null as T.DepthTexture|null},
    uLampMatrix:{value:Array.from({length:slots},()=>new T.Matrix4())},
    uLampTint:{value:Array.from({length:slots},()=>new T.Vector3())},
  }
}
type Lighting=ReturnType<typeof uniforms>
// Perspective shadow cameras use the renderer's logarithmic depth, far = 31 m.
// Clip.w is axial distance. A 2x2 atlas keeps sampler pressure independent of lamp count.
const visibility=`
uniform sampler2D uLampDepth;
uniform int uLampCount;
uniform mat4 uLampMatrix[4];
uniform vec3 uLampTint[4];
float lampVisibility(int i,vec4 clip){
  if(clip.w<.015||clip.w>=31.)return 0.;
  vec2 q=clip.xy/clip.w;
  if(dot(q,q)>=1.)return 0.;
  vec2 cell=vec2(float(i%2),float(i/2));
  float d=texture2D(uLampDepth,(cell+q*.5+.5)*.5).r;
  return step(clip.w-.012-.006*clip.w,exp2(d*5.)-1.);
}
`
const receivers=new WeakMap<T.Material,Lighting>()
function receive(mat:T.Material,values:Lighting){
  const current=receivers.get(mat)
  if(current){
    // Terrain materials can outlive a view.
    if(current.uLampCount!==values.uLampCount){
      Object.assign(current,values)
      mat.needsUpdate=true
    }
    return
  }
  const state={...values}
  receivers.set(mat,state)
  const previous=mat.onBeforeCompile,key=mat.customProgramCacheKey.bind(mat)
  mat.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer)
    Object.assign(shader.uniforms,state)
    shader.vertexShader='varying vec3 vLampWorld;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      vLampWorld=(modelMatrix*vec4(transformed,1.)).xyz;
      #include <project_vertex>`)
    shader.fragmentShader='varying vec3 vLampWorld;\n'+visibility+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 lampSurface=vLampWorld;
      ${mat.userData.isFlatTerrain?`
        vec3 lampRay=vLampWorld-cameraPosition;
        lampSurface=cameraPosition+lampRay*cameraPosition.y/max(-lampRay.y,.001);
      `:''}
      vec3 lampNormal=normalize(cross(dFdx(lampSurface),dFdy(lampSurface)));
      for(int i=0;i<4;i++){
        if(i>=uLampCount)break;
        vec4 c=uLampMatrix[i]*vec4(lampSurface,1.);
        if(c.w>.015&&c.w<31.){
          float r=length(c.xy)/c.w;
          if(r<1.){
            float attenuation=exp(-3.2*r*r)*(1.-smoothstep(.72,1.,r))/
              (1.+.135*c.w*c.w)*(1.-smoothstep(20.,31.,c.w));
            vec3 forward=vec3(uLampMatrix[i][0].w,uLampMatrix[i][1].w,uLampMatrix[i][2].w);
            float incidence=.12+.88*abs(dot(lampNormal,forward));
            outgoingLight+=uLampTint[i]*lampVisibility(i,c)*attenuation*incidence*
              (.18+1.6*sqrt(max(diffuseColor.rgb,vec3(0.))));
          }
        }
      }
      #include <opaque_fragment>`)
  }
  mat.customProgramCacheKey=()=>key()+':headlamp-v2-'+!!mat.userData.isFlatTerrain
  mat.needsUpdate=true
}

// Concentric translucent shells approximate integration through the cone. Each
// fragment is depth tested both against the viewer and against the lamp.
function volumeGeometry(layers:number){
  const shells=[]
  for(let i=0;i<layers;i++){
    const r=(i+.5)/layers
    const g=new T.CylinderGeometry(r,.001,1,24,12,true).translate(0,.5,0).rotateX(Math.PI/2)
    shells.push(g)
  }
  return mergeGeometries(shells)
}
function effect(g:T.BufferGeometry,values:Lighting,halo:boolean,layers:number){
  const index={value:0},tint={value:new T.Vector3()}
  const mat=new T.MeshBasicMaterial({transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    side:T.DoubleSide,forceSinglePass:true,toneMapped:false})
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,values,{uSlot:index,uGlow:tint})
    const varyings='varying vec3 vBeam; varying vec3 vEye; varying vec3 vShellNormal;\n'
    shader.vertexShader=varyings+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vShellNormal=normalMatrix*normal;
      vEye=(modelViewMatrix*vec4(position,1.)).xyz;
      vBeam=position;`)
    if(halo)shader.vertexShader=shader.vertexShader.replace('vBeam=position;',
      'vBeam=position; transformed=(vec4(position,0.)*modelViewMatrix).xyz;')
    shader.fragmentShader=varyings+'uniform int uSlot; uniform vec3 uGlow;\n'+visibility+
      shader.fragmentShader.replace('#include <opaque_fragment>',halo?`
        float r=length(vBeam.xy);
        float glow=(1.05*exp(-r*31.)+.19*exp(-r*11.))*(1.-smoothstep(.13,.23,r));
        gl_FragColor=vec4(uGlow,glow);`:`
        float z=vBeam.z*${beamLength}.;
        float r=length(vBeam.xy)/max(vBeam.z,.001);
        vec4 clip=vec4(vec2(-vBeam.x,vBeam.y)*${beamLength}.,0.,z);
        float haze=exp(-z*.29)*smoothstep(0.,.07,z)*(1.-smoothstep(10.,${beamLength}.,z));
        // Smooth per-vertex normals keep the tangent of each shell invisible.
        float weight=abs(dot(normalize(vShellNormal),normalize(vEye)));
        float radial=3.6*r*exp(-3.9*r*r)*(1.-smoothstep(.75,1.,r))*smoothstep(0.,.65,weight);
        gl_FragColor=vec4(uGlow,lampVisibility(uSlot,clip)*haze*radial*${1.05/layers});`)
  }
  mat.customProgramCacheKey=()=>halo?'lamp-halo':'lamp-beam-'+layers
  attachStelProjector(mat,{terrainSafe:true})
  const mesh=new T.Mesh(g,mat)
  mesh.frustumCulled=false
  return {mesh,index,tint}
}

export function headlamps(renderer:T.WebGLRenderer,scene:T.Scene,compact:boolean){
  const max=compact?2:4,size=compact?256:512,layers=compact?7:13
  const values=uniforms(),effects=new T.Group(),casters=new T.Scene()
  // Composite local scatter after the night sky (veil 19, zodiacal light 27).
  // Otherwise the veil dims only the part above the skyline. Opaque depth
  // still clips the beam and halo against nearby terrain and foreground props.
  effects.renderOrder=30
  const cone=volumeGeometry(layers),quad=new T.PlaneGeometry(.46,.46)
  const beams=Array.from({length:max},()=>effect(cone,values,false,layers))
  const halos:ReturnType<typeof effect>[]=[]
  for(const beam of beams)effects.add(beam.mesh)
  scene.add(effects)
  const depth=new T.MeshDepthMaterial({side:T.DoubleSide,colorWrite:false})
  // The flat preview is a distant black dome. Its physical ground is y=0.
  const floor=new T.Mesh(new T.PlaneGeometry(20000,20000).rotateX(-Math.PI/2),depth)
  casters.add(floor)
  const cam=new T.PerspectiveCamera(45,1,.015,31)
  const proxies=new Map<T.Mesh,T.Mesh>()
  const flip=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI)
  const direction=new T.Vector3(),eye=new T.Vector3()
  let target:T.WebGLRenderTarget|undefined
  const matrices=values.uLampMatrix.value
  const matrix=new T.Matrix4()
  function update(lamps:Lamp[],group:T.Group,terrain:T.Material[],camera:T.Camera,haze:number,
    landscape:{mesh:T.Mesh;farMesh:T.Group|null}|null,buildings?:T.Group){
    values.uLampCount.value=Math.min(max,lamps.length)
    effects.visible=lamps.length>0
    if(!lamps.length)return
    let dirty=!target
    if(!target){
      target=new T.WebGLRenderTarget(size*2,size*2,{depthTexture:new T.DepthTexture(size*2,size*2),format:T.RedFormat})
      target.scissorTest=true
      values.uLampDepth.value=target.depthTexture
    }
    const flat=terrain.some(m=>m.userData.isFlatTerrain)
    if(flat!==floor.visible){floor.visible=flat;dirty=true}
    const seen=new Set<T.Mesh>()
    function track(o:T.Object3D){
      if(!(o instanceof T.Mesh))return
      if(o.material instanceof T.MeshStandardMaterial||terrain.includes(o.material))receive(o.material,values)
      seen.add(o)
      let proxy=proxies.get(o)
      if(!proxy){
        proxy=new T.Mesh(o.geometry,depth)
        proxy.matrixAutoUpdate=false
        proxies.set(o,proxy)
        casters.add(proxy)
        dirty=true
      }
      const version=o.geometry.attributes.position.version
      if(proxy.geometry!==o.geometry||!proxy.matrix.equals(o.matrixWorld)||proxy.userData.version!==version){
        proxy.userData.version=version
        proxy.geometry=o.geometry
        proxy.matrix.copy(o.matrixWorld)
        proxy.matrixWorldNeedsUpdate=true
        dirty=true
      }
    }
    group.updateMatrixWorld(true)
    group.traverseVisible(track)
    for(const root of [landscape?.mesh,landscape?.farMesh,buildings]){
      if(!root?.visible)continue
      root.updateWorldMatrix(true,true)
      root.traverseVisible(o=>{
        if(!(o instanceof T.Mesh))return
        if(o.material.userData?.isFlatTerrain){receive(o.material,values);return}
        track(o)
      })
    }
    for(const [object,proxy] of proxies)if(!seen.has(object)){
      casters.remove(proxy)
      proxies.delete(object)
      dirty=true
    }
    lamps.sort((a,b)=>eye.setFromMatrixPosition(a.source.matrixWorld).distanceToSquared(camera.position)-
      eye.setFromMatrixPosition(b.source.matrixWorld).distanceToSquared(camera.position))
    for(const item of [...beams,...halos])item.mesh.visible=false
    const previous=renderer.getRenderTarget(),auto=renderer.autoClear
    try{
      for(const [i,lamp] of lamps.entries()){
        if(!halos[i]){
          const glow=effect(quad,values,true,layers)
          halos.push(glow)
          effects.add(glow.mesh)
        }
        const halo=halos[i]
        lamp.source.getWorldDirection(direction)
        halo.mesh.position.setFromMatrixPosition(lamp.source.matrixWorld).addScaledVector(direction,.012)
        const facing=eye.subVectors(camera.position,halo.mesh.position).normalize().dot(direction)
        halo.mesh.visible=facing>-.08
        const color=halo.tint.value.set(1,lamp.red?.026:.88,lamp.red?.009:.68).multiplyScalar(lamp.power)
        if(i<max){
          const beam=beams[i]
          beam.index.value=i
          beam.mesh.visible=true
          beam.mesh.position.copy(halo.mesh.position)
          const radius=beamLength*Math.tan(lamp.angle*Math.PI/360)
          beam.mesh.scale.set(radius,radius,beamLength)
          beam.tint.value.copy(color).multiplyScalar(.45+1.22*haze)
          values.uLampTint.value[i].copy(color).multiplyScalar(1.65)
          cam.position.copy(beam.mesh.position)
          cam.lookAt(eye.copy(cam.position).add(direction))
          beam.mesh.quaternion.copy(cam.quaternion).multiply(flip)
          cam.fov=lamp.angle
          cam.updateProjectionMatrix()
          cam.updateMatrixWorld()
          matrix.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)
          if(dirty||!matrices[i].equals(matrix)){
            matrices[i].copy(matrix)
            target.viewport.set(i%2*size,Math.floor(i/2)*size,size,size)
            target.scissor.copy(target.viewport)
            renderer.setRenderTarget(target)
            renderer.autoClear=true
            renderer.render(casters,cam)
          }
        }
        color.multiplyScalar(T.MathUtils.smoothstep(facing,-.08,.7))
      }
    }finally{
      renderer.autoClear=auto
      renderer.setRenderTarget(previous)
    }
  }
  return {update,dispose(){
    scene.remove(effects)
    values.uLampCount.value=0
    values.uLampDepth.value=null
    target?.dispose()
    for(const item of [...beams,...halos])item.mesh.material.dispose()
    floor.geometry.dispose()
    cone.dispose();quad.dispose();depth.dispose()
  }}
}
