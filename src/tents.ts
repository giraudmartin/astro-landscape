import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {fetchScan} from './scanSession'

export async function loadTent(model:'bivouac'|'ringstind'){
  const packet=await fetchScan(model==='bivouac'?'rondane':model)
  if(!packet)throw Error('Tent unavailable')
  const stream=new Blob([packet]).stream().pipeThrough(new DecompressionStream('gzip'))
  new Uint8Array(packet).fill(0)
  const data=await new Response(stream).arrayBuffer()
  try{
    return (await new GLTFLoader().parseAsync(data,'')).scene
  }finally{new Uint8Array(data).fill(0)}
}

// Preserve seams, yellow inner panels and fittings. Use local coordinates so
// the lamp stays inside the tent when its placement is scaled or rotated.
export function tentFabric(mat:T.MeshStandardMaterial,model:'bivouac'|'ringstind'){
  const dye={value:new T.Color()}
  const enabled={value:false}
  // Lamp positions are in metres, relative to each model's sleeping compartment.
  const lamp=model==='bivouac'?new T.Vector3(-.08,.48,.12):new T.Vector3(.29,.41,.09)
  mat.customProgramCacheKey=()=> 'tent-fabric-v5'
  mat.onBeforeCompile=shader=>{
    shader.uniforms.uLamp={value:lamp}
    shader.uniforms.uDye=dye
    shader.uniforms.uDyed=enabled
    shader.vertexShader='uniform vec3 uLamp; varying vec3 vLampDirection; varying vec3 vFabric;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nvFabric=position-uLamp; vLampDirection=normalMatrix*vFabric;')
    shader.fragmentShader='uniform vec3 uLamp; varying vec3 vLampDirection; varying vec3 vFabric; uniform vec3 uDye; uniform bool uDyed;\n'+shader.fragmentShader.replace(
      '#include <map_fragment>',`
      #include <map_fragment>
      vec3 cloth=diffuseColor.rgb;
      float blue=smoothstep(.02,.23,(cloth.b-cloth.r)/max(.02,cloth.b));
      if(uDyed) diffuseColor.rgb=mix(cloth,uDye*clamp(dot(cloth,vec3(.2126,.7152,.0722))*10.,.15,1.5),blue);
      `).replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      // Light reaches the inner liner directly. The outer fly transmits a
      // smaller, tinted fraction. Dark stitches and bindings stay opaque.
      float weave=dot(cloth,vec3(.2126,.7152,.0722));
      float liner=smoothstep(.04,.32,cloth.g-cloth.b);
      float fabricMask=smoothstep(.006,.085,weave);
      float hem=smoothstep(.018,.19,vFabric.y+uLamp.y);
      // A diffuse source behind two layers of nylon. Blend the direct
      // light with a wider bounce so folds remain visible at grazing angles.
      vec3 delta=vFabric*vec3(.90,1.08,1.);
      float d2=dot(delta,delta);
      float facing=abs(dot(normal,normalize(vLampDirection)));
      float direct=(.14+.86*facing*facing)*exp(-.95*d2)/(.20+d2);
      float bounce=.21*exp(-1.25*d2);
      float flux=(direct+bounce)*mix(.42,1.48,liner);
      // Compress the peak before tinting to preserve the lamp's hue at
      // high power instead of clipping the red and green channels separately.
      float peak=max(max(emissive.r,emissive.g),emissive.b);
      float energy=flux*peak*1.75;
      float exposure=1.75*flux*inversesqrt(1.+1.12*energy*energy);
      // The blue fly filters indirect light most strongly near the edges.
      vec3 nylon=mix(vec3(.13,.41,2.4),vec3(.96,.91,.82),smoothstep(.055,.60,flux));
      vec3 fly=mix(nylon,vec3(.18)+.82*uDye,float(uDyed));
      vec3 lining=mix(vec3(1.,.67,.29),vec3(1.,1.24,1.06),smoothstep(.52,3.8,energy));
      vec3 tint=mix(fly,lining,liner);
      float detail=mix(.60,1.02,smoothstep(.015,.16,weave));
      totalEmissiveRadiance*=tint*exposure*detail*fabricMask*mix(.24,1.,hem);
      `)
  }
  return (color?:string)=>{
    enabled.value=!!color
    if(color)dye.value.set(color)
  }
}
