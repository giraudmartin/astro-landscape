import { WATER_TYPES, type WaterSettings, type WaterStatus } from './waterSettings'
import * as T from 'three'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import type { LocalTerrainHandle } from './localTerrainMesh'
import { EARTH_RADIUS_M } from './globeConstants'
import { bayExposure } from './bayExposure'
import {
  createLocalHaloPass, type LocalHaloPass, type LocalHaloField,
  type LocalHaloTuning, type LocalHaloTerrainFrame, type LocalHaloCloudFrame,
} from './lightPollution/localHalo/localHaloPass'

// Four adjacent tiles around the closest Mercator grid intersection.
async function hydro(lat: number, lon: number, signal: AbortSignal, sizePx: number) {
  const start = performance.now()
  const rad = lat * Math.PI / 180
  const x = (lon + 180) / 360 * 8192
  const y = (1 - Math.asinh(Math.tan(rad)) / Math.PI) * 4096
  const left = Math.round(x) - 1, top = Math.round(y) - 1
  const metres = 360 * 111320 * Math.cos(rad) / 8192
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = sizePx
  const tileSize=sizePx/2
  const ctx = canvas.getContext('2d')!
  const flow = new T.Vector2(1,0)
  let nearest = Infinity
  let bytes = 0, count = 0
  for (let i = 0; i < 4; i++) {
    const dx = i % 2, dy = Math.floor(i / 2)
    const response = await fetch('https://tiles.versatiles.org/tiles/osm/13/' +
      ((left + dx + 8192) % 8192) + '/' + (top + dy), {signal})
    if (!response.ok) throw Error('OSM ' + response.status)
    const data = await response.arrayBuffer()
    bytes += data.byteLength
    const layers = new VectorTile(new PbfReader(new Uint8Array(data))).layers
    // The line layer supplies orientation only. Never widen a line into a river.
    const lines = layers.water_lines
    for (let j = 0; lines && j < lines.length; j++) {
      const line = lines.feature(j)
      if (!['river','canal'].includes(String(line.properties.kind))) continue
      for (const path of line.loadGeometry()) {
        for (let k=1; k<path.length; k++) {
          const a=path[k-1], b=path[k]
          const vx=b.x-a.x, vy=b.y-a.y
          const lengthSq=vx*vx+vy*vy
          if (!lengthSq) continue
          const px=(x-left-dx)*line.extent-a.x, py=(y-top-dy)*line.extent-a.y
          const t=T.MathUtils.clamp((px*vx+py*vy)/lengthSq,0,1)
          const distance=Math.hypot(px-vx*t,py-vy*t)/line.extent
          if (distance<nearest) {
            nearest=distance
            flow.set(vx,vy).normalize()
          }
        }
      }
    }
    ctx.save()
    ctx.translate(dx * tileSize, dy * tileSize)
    ctx.beginPath()
    ctx.rect(0, 0, tileSize, tileSize)
    ctx.clip()
    for (const key of ['land', 'ocean', 'water_polygons']) {
      const layer = layers[key]
      if (!layer) continue
      for (let j = 0; j < layer.length; j++) {
        const f = layer.feature(j)
        if (key==='land' && f.properties.kind!=='beach') continue
        const s = tileSize / f.extent
        const river = ['river','canal','stream','riverbank'].includes(String(f.properties.kind))
        ctx.fillStyle = key==='land' ? '#000' : key === 'ocean' ? '#f00' : river ? '#00f' : '#0f0'
        ctx.beginPath()
        for (const ring of f.loadGeometry()) {
          ring.forEach((p,k) => k ? ctx.lineTo(p.x*s,p.y*s) : ctx.moveTo(p.x*s,p.y*s))
          ctx.closePath()
        }
        ctx.fill('evenodd')
        count++
      }
    }
    ctx.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.flipY = false
  return {map, ctx, count, bytes, flow, ms: performance.now()-start,
    bounds: new T.Vector3((x-left)/2,(y-top)/2,1/(2*metres))}
}

const shader = `
uniform sampler2D hydroMap, mirrorMap;
uniform vec3 hydroBounds, wSun, wMoon;
uniform vec4 wParams, wFlags;
uniform vec2 wWind, wSize, wFlow, wShutter;
uniform float wBase, wTime, wSeaMesh, wOcean;
uniform float wType, wWet, wShelter, wSatellite;
uniform float wMoonlight, wPlane, wCapture, wAtmosphere;
varying vec3 wPoint;
uniform mat3 wMirrorRotation;
uniform vec2 wMirrorProjection;

// Reproject into the last stereographic mirror during small phone rotations.
vec2 waterMirrorUv(){
  if(wMirrorProjection.x>0.){
    vec3 ray=wMirrorRotation*normalize((wPoint-cameraPosition)*vec3(1.,-1.,1.));
    return .5+wMirrorProjection*ray.xy/max(.001,1.-ray.z);
  }
  vec2 uv=gl_FragCoord.xy/wSize;
  return vec2(uv.x,1.-uv.y);
}

float sandHash(vec2 p) {
  vec3 v=fract(p.xyx*vec3(.1031,.1030,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float sandNoise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return 2.*mix(mix(sandHash(i),sandHash(i+vec2(1.,0.)),f.x),
                mix(sandHash(i+vec2(0.,1.)),sandHash(i+1.),f.x),f.y)-1.;
}
float glint(vec3 ray, vec3 light, float width) {
  vec3 delta = ray-light;
  return smoothstep(0.,0.018,light.y)*exp(-dot(delta,delta)/(width*width));
}
// Box-filter a sinusoidal wave over the shutter interval.
float waveMean(float span) {
  float h=.5*span;
  return h<.001 ? 1. : sin(h)/h;
}
vec3 water(vec3 base) {
  vec2 uv = hydroBounds.xy + wPoint.xz*hydroBounds.z;
  bool outside = any(lessThan(uv,vec2(0.))) || any(greaterThan(uv,vec2(1.)));
  bool offshore = outside && wSeaMesh>.5 && wOcean>.5;
  if (outside && !offshore) return base;
  vec4 mask = offshore ? vec4(1.,0.,0.,1.) : texture2D(hydroMap,uv);
  if(wFlags.y>0.5){
    vec2 d=vec2(1./2048.,0.);
    if(length(texture2D(hydroMap,uv+d)-texture2D(hydroMap,uv-d))
      +length(texture2D(hydroMap,uv+d.yx)-texture2D(hydroMap,uv-d.yx))>.2)
      return vec3(1.,.35,.02);
  }
  if(mask.a<0.5) return base;
  bool sand=max(max(mask.r,mask.g),mask.b)<.3;
  bool marine=mask.r>.5;
  // The untextured ocean disc can intersect low-lying salt lagoons.
  // Only the terrain carries the satellite imagery for inland water.
  if(wSeaMesh>.5 && !marine && !sand) discard;
  bool bay=wType==2. || (wType==0. && marine && wShelter>0.);
  bool sea=wType==3. || (wType==0. && marine && !bay);
  bool river=wType==4. || (wType==0. && mask.b>.5);
  bool lake=!sea&&!river;
  if(wFlags.z>0.5) return sand ? vec3(.94,.58,.13) : mask.b>.5 ? vec3(.1,.8,.28) : mix(vec3(.02,.8,.9),vec3(.2,.3,1.),mask.r);
  float level = wPoint.y + dot(wPoint.xz,wPoint.xz)/${2*EARTH_RADIUS_M}.;
  if(sand){
    if(wWet<=0. || wFlags.w<1.5 || wSeaMesh>.5) return base;
    float height=level+wBase;
    float wet=wWet*(1.-smoothstep(2.5,4.,height))*smoothstep(-.5,0.,height);
    if(wet<.001) return base;
    vec2 p=wPoint.xz;
    float ripple=.7*sandNoise(p*vec2(.57,2.1))+.3*sandNoise(p*vec2(1.3,6.2));
    float grain=sandNoise(p*18.);
    float detail=1.-smoothstep(8.,45.,distance(wPoint,cameraPosition));
    float film=wet*smoothstep(-.74,.44,ripple+wet*.65+.16*grain*detail);
    vec2 st=waterMirrorUv();
    st.y+=ripple*.005+grain*.002*detail;
    vec3 reflected=pow(texture2D(mirrorMap,st).rgb,vec3(2.2));
    float grazing=pow(1.-clamp(normalize(cameraPosition-wPoint).y,0.,1.),3.);
    return mix(base*(1.-.68*wet),reflected,clamp(film*(.04+.63*grazing)*wParams.w,0.,.92));
  }
  // The fallback disc sits 2.5 m below MSL for depth ordering. Bathymetry
  // under the ocean polygon is not an elevated bank either.
  float error = marine ? max(0.,level+wBase) : abs(level-wPlane);
  float weight = mask.b>.5 ? 1. : 1.-smoothstep(.35,1.3,error);
  if(!marine) weight*=smoothstep(0.,.04,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)));
  // Use the actual sightline even over a negative coastal DEM sample.
  vec3 eye = cameraPosition-wPoint;
  float dist = length(eye);
  vec3 v = normalize(eye);
  vec2 axis=river?wFlow:wWind;
  vec2 crosswind = vec2(-axis.y,axis.x);
  vec2 p = vec2(dot(wPoint.xz,axis),dot(wPoint.xz,crosswind));
  float t = river ? wTime*1.35 : wParams.x;
  float span = river ? wShutter.y : wShutter.x;
  float shortWave = waveMean(span*1.63);
  float rough = wParams.y;
  float chop = clamp(wParams.z*16.,0.,1.);
  float phase = .65*sin(p.y*.77+p.x*.13-t*.62)+.48*cos(p.x*.62-p.y*.27-t*.41);
  vec2 slope = axis*(shortWave*sin(p.x*1.7+p.y*.35-t*1.63+phase)+.5*waveMean(span*2.5)*sin(p.x*4.-p.y-t*2.5))
    + crosswind*.48*waveMean(span)*sin(p.y*2.1+p.x*.9-t+phase);
  if(wFlags.x>1.5) slope += .32*waveMean(span*3.5)*vec2(sin(dot(p,vec2(12.,3.))-t*4.),cos(dot(p,vec2(4.,-7.))-t*3.))*(1.-smoothstep(20.,160.,dist));
  slope *= (wParams.z+(river ? .016 : 0.))/(1.+dist*.002);
  if(bay) {
    float exposure=1.-wShelter;
    slope+=axis*exposure*(.004+wParams.z)*waveMean(span*.6)*sin(p.x*.65+p.y*.19-t*.6);
    chop=min(1.,chop*(1.+exposure));
  }
  if(sea) slope += (.018+wParams.z)*(.7*axis*waveMean(span*.63)*sin(.25*p.x+.05*p.y-t*.63)
    +.42*crosswind*waveMean(span*.73)*cos(.18*p.x-.21*p.y-t*.73))/(1.+dist*.0006);
  // Unresolved wave slopes spread reflected light instead of turning
  // a long exposure into a perfect mirror.
  float scatter=sqrt(max(0.,1.-shortWave*shortWave))*
    ((wParams.z+(river?.016:0.))/(1.+dist*.002)+(sea?.018:0.));
  vec3 n=normalize(vec3(slope.x,1.,slope.y));
  vec3 r=reflect(-v,n);
  float f=.02+.98*pow(1.-clamp(dot(n,v),0.,1.),5.);
  float day=smoothstep(-.17,.23,wSun.y);
  vec3 sky=mix(vec3(.001,.002,.006)+wMoonlight*.013,vec3(.31,.53,.78),day);
  sky+=vec3(.52,.19,.05)*exp(-abs(wSun.y)*14.)*pow(max(0.,dot(r,wSun)),5.);
  vec3 light=vec3(0.);
  if(wFlags.x>1.5){
    float width=.006+.056*rough;
    float broadened=sqrt(width*width+4.*scatter*scatter);
    float gain=width*width/(broadened*broadened);
    width=broadened;
    light=vec3(1.,.79,.52)*glint(r,wSun,width)*3.+
          vec3(.6,.76,1.)*glint(r,wMoon,width)*wMoonlight*.52;
    light*=gain;
  }
  bool sceneMirror=wFlags.w>1.5;
  if(wFlags.w>.5 && (!sceneMirror || lake)){
    vec2 st=waterMirrorUv();
    float blur = lake ? rough*chop : .65;
    vec2 offset = vec2(slope.x,-slope.y)*vec2(.24,.65);
    vec2 q=clamp(st+offset,0.,1.);
    vec2 d=vec2(.004,.042)*blur+vec2(.24,.65)*scatter;
    vec3 reflected=.4*texture2D(mirrorMap,q).rgb
      +.22*(texture2D(mirrorMap,q+d).rgb+texture2D(mirrorMap,q-d).rgb)
      +.08*(texture2D(mirrorMap,q+2.7*d).rgb+texture2D(mirrorMap,q-2.7*d).rgb);
    sky=pow(reflected,vec3(2.2));
    if(sceneMirror) light=vec3(0.);
  }
  vec3 body=vec3(.045)*(.018+day+.09*wMoonlight);
  #ifdef USE_MAP
  // Use the lit terrain after its saturation and contrast corrections.
  // Fade brightness first, keeping channel ratios until low influence.
  float luma=dot(base,vec3(.2126,.7152,.0722));
  vec3 dimmed=base*min(1.,body.r/max(luma,.00001));
  body=mix(mix(body,dimmed,smoothstep(0.,.5,wSatellite)),base,wSatellite);
  #endif
  f*=lake ? (1.-.46*chop)*(bay ? .74+.26*wShelter : 1.) : .55;
  // Only remove the fraction of body light actually replaced by reflections.
  vec3 water=body*(1.-f*min(wParams.w,1.))+wParams.w*(f*sky+light);
  // Linear light. Leave nearby ripples and steep downward views clear.
  float mist=wAtmosphere*smoothstep(.17,.31,-wSun.y)
    *smoothstep(25.,220.,dist)*(1.-smoothstep(0.,.10,abs(v.y)));
  water+=vec3(.003,.005,.008)*mist;
  return mix(base,water,weight);
}
`

type Lab = ReturnType<typeof import('./waterLab').waterLab>

export function createWaterSurface(invalidate: () => void, report: (status: WaterStatus) => void,
    mobile: boolean, lab?: Lab) {
  const sizePx=mobile ? 1024 : 2048
  const cells=new Map<number, T.Vector3>()
  const forward=new T.Vector3(), delta=new T.Vector3()
  let controller: AbortController | undefined
  let site='', data: Awaited<ReturnType<typeof hydro>> | undefined
  let terrain: LocalTerrainHandle | undefined
  const hooks = new Map<T.Material,()=>void>()
  const reset=()=>{
    hooks.forEach(undo=>undo())
    hooks.clear()
  }
  const mirror = new T.WebGLRenderTarget(1,1)
  // Match Sphere's display-space additive blending, including the LP overlay.
  mirror.texture.colorSpace=T.SRGBColorSpace
  mirror.texture.internalFormat='RGBA8'
  Object.assign(mirror,{isXRRenderTarget:true})
  let halo: LocalHaloPass | undefined
  let field: LocalHaloField | null=null
  let kind='', lakeDistance=Infinity
  let detected='', shelter=0, beach=false
  let elapsed=0, captureAt=-Infinity, lastMode=0
  const lastRotation=new T.Quaternion(), lastPosition=new T.Vector3()
  const lastView=new T.Matrix4(), lastProjection=new T.Matrix4()
  const u = {
    wMirrorRotation:{value:new T.Matrix3()},wMirrorProjection:{value:new T.Vector2()},
    hydroMap:{value:null as T.Texture|null}, hydroBounds:{value:new T.Vector3()},
    wSun:{value:new T.Vector3()}, wMoon:{value:new T.Vector3()}, wMoonlight:{value:0},
    wParams:{value:new T.Vector4()},wFlags:{value:new T.Vector4()},wAtmosphere:{value:0},
    wWind:{value:new T.Vector2()},wSize:{value:new T.Vector2()},
    wBase:{value:0},wFlow:{value:new T.Vector2()},wTime:{value:0},wShutter:{value:new T.Vector2()},wOcean:{value:0},
    wType:{value:0},wWet:{value:0},wShelter:{value:0},wSatellite:{value:0},
    wPlane:{value:0},wCapture:{value:0},mirrorMap:{value:null as T.Texture|null}
  }
  function patch(mat:T.Material) {
    if(hooks.has(mat)) return
    const compile=mat.onBeforeCompile,key=mat.customProgramCacheKey
    mat.customProgramCacheKey=()=>key.call(mat)+'-hydro'
    mat.onBeforeCompile=(s,r)=>{
      compile.call(mat,s,r)
      s.vertexShader='varying vec3 wPoint;\n'+s.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nwPoint=(modelMatrix*vec4(position,1.)).xyz;')
      s.fragmentShader=shader+s.fragmentShader.replace('#include <opaque_fragment>',`
        if(wCapture>.5){if(wPoint.y<=wPlane+.12) discard;}
        else outgoingLight=water(outgoingLight);
        #include <opaque_fragment>`)
      Object.assign(s.uniforms,u)
      s.uniforms.wSeaMesh={value:mat.userData.isSea?1:0}
    }
    mat.needsUpdate=true
    hooks.set(mat,()=>{mat.onBeforeCompile=compile;mat.customProgramCacheKey=key;mat.needsUpdate=true})
  }
  let phase=0, prev=performance.now()
  return {
    frame(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.PerspectiveCamera,
      origin:{lat:number;lon:number},active:LocalTerrainHandle|null|undefined,
      sun:T.Vector3,moon:T.Vector3,strength:number,direct:boolean,atmosphere:number,
      sky:T.Object3D[],marker:T.Object3D,overlay:(cam:T.PerspectiveCamera)=>void,
      localField:LocalHaloField|null,tuning:LocalHaloTuning,ground:LocalHaloTerrainFrame,
      settings:WaterSettings, clouds:LocalHaloCloudFrame|null, width?:number, height?:number, exposureS=0, shotOffsetS=0) {
      const now=performance.now()
      const controls=lab?.read(now,renderer.info.memory.textures)
      const variant=controls?.variant ?? (settings.enabled ? 4 : 0)
      const {wind:speed,direction,roughness,reflection,wet,quality}=controls??settings
      const typeIndex=controls?.typeIndex??WATER_TYPES.indexOf(settings.type)
      const raw=controls?.raw??false
      if(!variant && !lab){
        reset()
        return false
      }
      const id=origin.lat+','+origin.lon
      if(id!==site){
        site=id;controller?.abort();controller=new AbortController()
        data?.map.dispose();data=undefined;terrain=undefined;reset()
        report('loading')
        if(lab)lab.status.textContent='Contours en cours…'
        const signal=controller.signal
        hydro(origin.lat,origin.lon,signal,sizePx).then(d=>{
          if(signal.aborted){d.map.dispose();return}
          data=d;invalidate()
        }).catch(e=>{if(!signal.aborted){report('unavailable');if(lab)lab.status.textContent=String(e)}})
      }
      if(!data || !active?.ready){reset();terrain=undefined;if(lab)lab.label.textContent='';return false}
      if(terrain!==active){
        reset()
        terrain=active
        u.hydroMap.value=data.map
        const b=u.hydroBounds.value.copy(data.bounds)
        const pixels=data.ctx.getImageData(0,0,sizePx,sizePx).data
        const samples=[]
        cells.clear()
        beach=false
        for(let z=-2400;z<=2400;z+=30)for(let x=-2400;x<=2400;x+=30){
          const i=Math.floor((b.x+x*b.z)*sizePx),j=Math.floor((b.y+z*b.z)*sizePx)
          if(i<0||j<0||i>=sizePx||j>=sizePx)continue
          const k=4*(i+j*sizePx)
          if(pixels[k+3]<240)continue
          if(Math.max(pixels[k],pixels[k+1],pixels[k+2])<100){beach=true;continue}
          const type=pixels[k]>128?'Mer':pixels[k+2]>128?'Rivière':'Lac'
          const h=type==='Mer'?0:active.cachedElevationMslAt?.(x,-z)??NaN
          if(Number.isFinite(h)){
            samples.push({h,d:x*x+z*z,type,x,z})
            const key=Math.floor(x/180)*100+Math.floor(z/180)
            if(!cells.has(key)) cells.set(key,new T.Vector3(x,h-active.baseElevationM,z))
          }
        }
        samples.sort((a,b)=>a.d-b.d)
        const closest=samples[0]
        const source=closest?.type??''
        const coast=source==='Mer' ? bayExposure((east,south)=>{
          const i=Math.floor((b.x+(closest.x+east)*b.z)*sizePx)
          const j=Math.floor((b.y+(closest.z+south)*b.z)*sizePx)
          if(i<0||j<0||i>=sizePx||j>=sizePx)return undefined
          const k=4*(i+j*sizePx)
          return pixels[k]>128 && pixels[k+3]>128
        }) : null
        detected=coast?.bay?'Baie':source
        shelter=coast?.shelter??0
        lakeDistance=closest?Math.sqrt(closest.d):Infinity
        const near=samples.filter(s=>s.type===source).slice(0,81).sort((a,b)=>a.h-b.h)
        const ref=near[Math.floor(near.length/2)]
        u.wBase.value=active.baseElevationM
        u.wOcean.value=Number(source==='Mer')
        u.wFlow.value.copy(data.flow)
        captureAt=-Infinity
        report(detected==='Lac'?'lake':detected==='Baie'?'bay':detected==='Mer'?'sea':detected==='Rivière'?'river':'none')
        if(lab)lab.status.textContent=Math.round(data.bytes/1024)+' Kio · '+Math.round(data.ms)+' ms · '+(ref?
          'Détection '+detected+' · '+ref.h.toFixed(2)+' m '+(coast?'niveau moyen · '+Math.round(shelter*100)+' % abrité':source==='Rivière'?'MNT local':'médiane MNT'):'aucune eau échantillonnée')
        u.wPlane.value=ref?ref.h-active.baseElevationM:NaN
      }
      if(!variant || (!Number.isFinite(u.wPlane.value) && !(raw && data.count))){
        reset();if(lab)lab.label.textContent='';return false
      }
      kind=['', 'Lac','Baie','Mer','Rivière'][typeIndex]||detected
      u.wType.value=typeIndex
      u.wSatellite.value=settings.satellite/100
      u.wShelter.value=kind==='Baie' ? shelter||.65 : 0
      u.wWet.value=beach ? wet/100 : 0
      const landscape=variant>=3 && (((kind==='Lac'||kind==='Baie') &&
        (variant===3 || typeIndex!==0 || lakeDistance<1600)) || u.wWet.value>0)
      const description=raw ? 'Lac cyan · Mer bleue · Rivière verte · Plage ocre'
        : variant===1 ? 'Fresnel' : kind==='Mer' ? 'Houle · ciel diffus'
        : kind==='Rivière' ? 'Courant · ciel diffus'
        : landscape && direct ? 'D · Relief et ciel' : 'C · Ciel'
      const message=(typeIndex?'Forcé · '+kind+' · ':'')+description+
        (wet ? !beach?' · Plage non détectée':!landscape||!direct?' · Sable en Auto ou D':' · Humidité simulée':'')
      if(lab && lab.label.textContent!==message) lab.label.textContent=message
      // Bound the view conservatively by its diagonal. Include the cell
      // diagonal so a partially visible shore cannot disappear at narrow FOV.
      if(!raw && direct && !u.wOcean.value && u.wWet.value===0 && cells.size){
        camera.getWorldDirection(forward)
        const half=(Number(camera.userData.stageVfovDeg)||camera.fov)*Math.PI/360
        const cone=2*Math.atan(Math.tan(half/2)*Math.hypot(1,camera.aspect))
        let visible=false
        for(const point of cells.values()){
          delta.subVectors(point,camera.position)
          const distance=delta.length()
          if(distance<=270 || delta.dot(forward)>=distance*Math.cos(Math.min(Math.PI,cone+Math.asin(270/distance)))){
            visible=true
            break
          }
        }
        if(!visible){reset();return false}
      }
      for(const mat of active.materials) patch(mat)
      const a=direction*Math.PI/180
      const dt=width || exposureS>0 ? 0 : Math.min(.1,(now-prev)/1000)
      elapsed+=dt
      const rate=Math.sqrt(speed+(kind==='Mer' ? .6 : 0))
      u.wTime.value=elapsed+shotOffsetS
      u.wShutter.value.set(exposureS*rate,exposureS*1.35)
      phase+=dt*rate
      prev=now
      u.wWind.value.set(Math.sin(a),-Math.cos(a))
      u.wParams.value.set(phase+shotOffsetS*rate,roughness/100,.001+speed*.003,reflection/100)
      u.wFlags.value.set(variant,Number(controls?.lines??false),+raw,0)
      u.wAtmosphere.value=atmosphere
      u.wSun.value.copy(sun);u.wMoon.value.copy(moon);u.wMoonlight.value=strength
      if(variant>=2&&direct&&!raw){
        const size=width && height ? u.wSize.value.set(width,height) : renderer.getDrawingBufferSize(u.wSize.value)
        const requested=landscape ? quality/100 : .25
        const scale=mobile ? Math.min(requested, .25, 480/Math.max(size.x,size.y)) : requested
        const moving=speed>0 || kind==='Mer' || kind==='Rivière'
        const captureMode=landscape?2:1
        camera.updateMatrixWorld()
        const reuse=mobile && !width
        const angleLimit=.24/Math.max(camera.projectionMatrix.elements[0],camera.projectionMatrix.elements[5])
        const closeView=reuse && lastPosition.equals(camera.position) &&
          lastRotation.angleTo(camera.quaternion)<Math.min(.18,angleLimit)
        if(!width && !exposureS && moving && now-captureAt<(mobile?280:100) && (closeView || lastView.equals(camera.matrixWorld))
          && lastProjection.equals(camera.projectionMatrix) && mirror.width===Math.ceil(size.x*scale)
          && mirror.height===Math.ceil(size.y*scale) && lastMode===captureMode){
          u.wFlags.value.w=captureMode
          return true
        }
        lastView.copy(camera.matrixWorld)
        lastProjection.copy(camera.projectionMatrix)
        lastMode=captureMode
        lastPosition.copy(camera.position)
        lastRotation.copy(camera.quaternion)
        captureAt=width || exposureS ? -Infinity : now
        mirror.setSize(Math.ceil(size.x*scale),Math.ceil(size.y*scale))
        const cam=camera.clone()
        // Partially compensate for upsampling without losing subpixel stars.
        cam.userData.waterStarScale=1-.2*(1-scale)/.75
        cam.position.y=2*u.wPlane.value-camera.position.y
        cam.quaternion.set(-camera.quaternion.x,camera.quaternion.y,-camera.quaternion.z,camera.quaternion.w)
        if(reuse){
          const matrix=cam.projectionMatrix.elements
          matrix[0]/=1.32
          matrix[5]/=1.32
          cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
          cam.updateMatrixWorld()
          u.wMirrorProjection.value.set(matrix[0],matrix[5])
          u.wMirrorRotation.value.setFromMatrix4(cam.matrixWorldInverse)
        }else u.wMirrorProjection.value.set(0,0)
        const saved=renderer.getRenderTarget()
        u.wCapture.value=1;u.mirrorMap.value=null
        const hidden:T.Object3D[]=[]
        scene.traverse(obj=>{
          if(obj.visible && (obj===marker || obj instanceof T.Line ||
            (!landscape && obj.parent===scene && !sky.includes(obj)))) hidden.push(obj)
        })
        try{
          for(const obj of hidden) obj.visible=false
          if(localField || clouds) halo??=createLocalHaloPass()
          if(field!==localField){
            field=localField
            halo?.setField(field)
          }
          const volume=halo?.isActive(tuning,clouds?.weather)
          if(volume) halo!.begin(renderer,mirror.width,mirror.height)
          else renderer.setRenderTarget(mirror)
          renderer.render(scene,cam)
          overlay(cam)
          if(volume) halo!.end(renderer,cam,ground,{...tuning,groundView:false},clouds,false,mirror)
        }finally{
          for(const obj of hidden) obj.visible=true
          renderer.setRenderTarget(saved)
          u.wCapture.value=0;u.mirrorMap.value=mirror.texture;u.wFlags.value.w=captureMode
        }
      }
      return !exposureS && (speed>0 || kind==='Mer' || kind==='Rivière')&&!raw
    },
    detach(handle:LocalTerrainHandle){if(terrain===handle){reset();terrain=undefined}},
    dispose(){controller?.abort();reset();data?.map.dispose();halo?.dispose();mirror.dispose();lab?.dispose()}
  }
}
