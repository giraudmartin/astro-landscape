import type {SunShadow} from './foregroundShadow'
import {Matrix4,type DepthTexture,Vector3,Vector4,type Color,type Material} from 'three'
import type {Placement} from './foreground'

// Keep the uniforms with the material. Some terrain meshes are parked and
// reused when the observer returns to the same site.
const limit=24
function uniforms(){
  const vectors=()=>({value:Array.from({length:limit},()=>new Vector4())})
  return {
    uPropDepth:{value:null as DepthTexture|null},uPropMatrix:{value:new Matrix4()},uPropStrength:{value:0},
    uObjectCount:{value:0},uObjectBase:vectors(),uObjectSpill:vectors(),
    uObjectColor:vectors(),uObjectSun:{value:new Vector3()},
  }
}
const attached=new WeakMap<Material,ReturnType<typeof uniforms>>()
function attach(material:Material){
  const existing=attached.get(material)
  if(existing)return existing
  const values=uniforms()
  attached.set(material,values)
  const flat=!!material.userData.isFlatTerrain
  const previous=material.onBeforeCompile
  const key=material.customProgramCacheKey.bind(material)
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer)
    Object.assign(shader.uniforms,values)
    shader.vertexShader='varying vec3 vObjectGround;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvObjectGround=(modelMatrix*vec4(position,1.)).xyz;')
    shader.fragmentShader=`
      varying vec3 vObjectGround;
      uniform sampler2D uPropDepth;
      uniform mat4 uPropMatrix;
      uniform float uPropStrength;
      uniform int uObjectCount;
      uniform vec3 uObjectSun;
      uniform vec4 uObjectBase[${limit}];
      uniform vec4 uObjectSpill[${limit}];
      uniform vec4 uObjectColor[${limit}];
    `+shader.fragmentShader.replace('#include <opaque_fragment>',`
      if(uPropStrength>0.){
        vec3 q=(uPropMatrix*vec4(vObjectGround,1.)).xyz*.5+.5;
        if(all(greaterThan(q,vec3(0.))) && all(lessThan(q,vec3(1.)))){
          float occlusion=0.;
          vec2 texel=1./vec2(textureSize(uPropDepth,0));
          for(int x=-1;x<=1;x++){
            for(int y=-1;y<=1;y++){
              float z=texture2D(uPropDepth,q.xy+vec2(float(x),float(y))*texel).r;
              occlusion+=step(z+.00065,q.z);
            }
          }
          outgoingLight*=1.-uPropStrength*occlusion/9.;
        }
      }
      vec2 groundXZ=vObjectGround.xz;
      ${flat?`
        // The flat sky preview uses a distant hemisphere. Intersect the
        // viewing ray with the zero-height plane used by object placement.
        vec3 groundRay=vObjectGround-cameraPosition;
        groundXZ=cameraPosition.xz+groundRay.xz*cameraPosition.y/max(-groundRay.y,.001);
      `:''}
      for(int i=0;i<${limit};i++){
        if(i>=uObjectCount) break;
        vec4 base=uObjectBase[i];
        vec4 spill=uObjectSpill[i];
        vec4 light=uObjectColor[i];
        vec2 delta=groundXZ-base.xy;
        // A soft contact shadow extends away from the sun at low altitude.
        vec2 tail=-uObjectSun.xz*base.w*(uPropStrength>0. ? .08 : 1.);
        float along=clamp(dot(delta,tail)/max(dot(tail,tail),.0001),0.,1.);
        float shade=1.-smoothstep(0.,base.z,length(delta-tail*along));
        outgoingLight*=1.-shade*(.55-.28*along)*light.a;
        if(spill.w>0. && dot(delta,delta)<4.*base.z*base.z){
          // Rotate ground samples into the tent's metre-scale footprint.
          vec2 local=mat2(spill.x,spill.y,-spill.y,spill.x)*delta;
          bool tunnel=spill.z<0.;
          vec2 door=local-(tunnel?vec2(-.95,.49):vec2(.15,.55));
          float width=(tunnel?.43:.68)+.25*max(door.y,0.);
          float lateral=door.x/width;
          float beam=exp(-1.34*lateral*lateral-.88*door.y*door.y)
                    *smoothstep(-.83,-.18,door.y);
          vec2 skirt=local*vec2(.72,1.02);
          float scattered=exp(-dot(skirt,skirt));
          float albedo=${flat?'0.65':'clamp(.45+3.*sqrt(max(0.,dot(diffuseColor.rgb,vec3(.21,.72,.07)))),.45,1.25)'};
          outgoingLight+=light.rgb*spill.w*albedo*(.34*beam+.041*scattered);
        }
      }
      #include <opaque_fragment>`)
  }
  material.customProgramCacheKey=()=>key()+':foreground-lighting-v4-'+flat
  material.needsUpdate=true
  return values
}

export function groundLighting(){
  let targets:ReturnType<typeof uniforms>[]=[]
  function clear(){
    for(const target of targets){
      target.uObjectCount.value=0
      target.uPropDepth.value=null
      target.uPropStrength.value=0
    }
    targets=[]
  }
  return {
    clear,
    shadow(data:SunShadow){
      for(const target of targets){
        target.uPropDepth.value=data.texture
        target.uPropMatrix.value.copy(data.transform)
        target.uPropStrength.value=data.strength
      }
    },
    begin(materials:Material[],active:boolean,sun:Vector3){
      clear()
      if(!active)return
      for(const mat of materials){
        const values=attach(mat)
        if(targets.includes(values))continue
        values.uObjectSun.value.copy(sun)
        targets.push(values)
      }
    },
    add(item:Placement,position:Vector3,radius:number,height:number,level:number,color:Color){
      const strength=Math.exp(-Math.abs(item.lift)/radius)
      const yaw=item.yaw*Math.PI/180
      const x=Math.cos(yaw)/item.scale,z=Math.sin(yaw)/item.scale
      for(const target of targets){
        const i=target.uObjectCount.value
        if(i>=limit)continue
        const sun=target.uObjectSun.value.y
        const tail=sun>0?Math.min(radius*2,height*.32/Math.max(.15,sun)):0
        target.uObjectBase.value[i].set(position.x,position.z,radius,tail)
        target.uObjectSpill.value[i].set(x,z,item.model==='bivouac'?-1:1,level*strength)
        target.uObjectColor.value[i].set(color.r,color.g,color.b,strength)
        target.uObjectCount.value++
      }
    },
  }
}
