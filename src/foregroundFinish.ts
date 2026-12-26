import {RepeatWrapping,SRGBColorSpace,TextureLoader,type MeshStandardMaterial,type Texture} from 'three'
import panoramaUrl from '../prototypes/objets/environment.jpg'

// One small photographic reflection map per view, loaded on first use.
export function createSurfaceFinish(){
  let panorama:Texture|null=null
  function texture(){
    if(!panorama){
      panorama=new TextureLoader().load(panoramaUrl)
      panorama.colorSpace=SRGBColorSpace
      panorama.wrapS=RepeatWrapping
    }
    return panorama
  }
  return {
    apply:(m:MeshStandardMaterial)=>finishSurface(m,texture),
    dispose(){panorama?.dispose();panorama=null},
  }
}

function finishSurface(m:MeshStandardMaterial,texture:()=>Texture){
  const glass=m.name==='window'
  const metal=m.metalness>.35
  const paint=m.name==='enamel'
  if(!glass&&!metal&&!paint)return
  const strength=glass ? .84 : metal ? .55 : .18
  const map=texture()
  const previous=m.onBeforeCompile
  const cacheKey=m.customProgramCacheKey.bind(m)
  m.customProgramCacheKey=()=>cacheKey()+'-sky-reflection-'+strength
  m.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer)
    shader.uniforms.uForegroundPanorama={value:map}
    shader.fragmentShader='uniform sampler2D uForegroundPanorama;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 eyeRay = normalize(vViewPosition);
      vec3 reflection = inverseTransformDirection(reflect(-eyeRay,normal),viewMatrix);
      float facing = clamp(dot(eyeRay,normal),0.,1.);
      float fresnel = .29 + .71 * pow(1.-facing,3.);
      vec2 panoramaUV=vec2(atan(reflection.z,reflection.x)*.15915494+.5,
                           asin(clamp(reflection.y,-1.,1.))*.31830989+.5);
      vec3 env=texture2D(uForegroundPanorama,panoramaUV,roughnessFactor*3.).rgb;
      vec3 illumination = ambientLightColor;
      #if NUM_HEMI_LIGHTS > 0
        illumination += hemisphereLights[0].skyColor*.43;
      #endif
      #if NUM_DIR_LIGHTS > 0
        float glint = max(0.,dot(reflect(-eyeRay,normal),directionalLights[0].direction));
        env += directionalLights[0].color*pow(glint,96.)*.94;
      #endif
      outgoingLight += env * illumination * fresnel * ${strength};
      #include <opaque_fragment>`)
  }
}
