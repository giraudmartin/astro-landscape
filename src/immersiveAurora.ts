import * as T from 'three'
import { STEL_FRAGMENT_GLSL, stelModeUniform } from './stelProjector'
import type { AstroSkyDome } from './skyDome'
import { distantOval, ovalBoundary, magneticSite, size, type projectForecast } from './ovation'
import { effectiveAurora, matchesForecast, type AuroraSettings } from './auroraSettings'
import { forecastTransition, previewClock, sceneMotion } from './auroraMotion'
import { substormAt } from './auroraSubstorm'
import curtains from './aurora.glsl?raw'

export type AuroraField = ReturnType<typeof projectForecast> & {south:boolean}

export function createAurora(sky: AstroSkyDome) {
  const pixels = new Uint8Array(size*size)
  const texture = new T.DataTexture(pixels,size,size,T.RedFormat)
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  const lp = sky.lightPollutionMaterial.uniforms
  const u = {
    distant: {value:0},
    storm: {value:new T.Vector3()},
    uEyeAdaptation:sky.material.uniforms.uEyeAdaptation,
    uLpProfile:lp.uLpProfile, uLpBortle:lp.uLpBortle,
    uLightPollution:lp.uLightPollution, uLpIntensity:lp.uLpIntensity,
    uStelMode: stelModeUniform, field:{value:texture}, forecast:{value:false},
    latitude:{value:0}, mlt:{value:0}, oval:{value:new T.Vector4()}, tilt:{value:1},
    phaseSpan:{value:0}, drift:{value:0}, pulse:{value:0}, phase:{value:0}, kp:{value:0}, gain:{value:0}, axis:{value:new T.Vector3()},
  }
  const material = new T.ShaderMaterial({
    uniforms:u, vertexShader:sky.zodiacalMaterial.vertexShader,
    side:T.BackSide, transparent:true, depthWrite:false, toneMapped:false,
    blending:T.AdditiveBlending,
    fragmentShader: `
      #ifndef CLOUD_LIGHT
      ${STEL_FRAGMENT_GLSL}
      #endif
      ${curtains}
      varying vec3 vDir;
      uniform vec3 axis;
      uniform float gain, uLpBortle, uLightPollution, uLpIntensity, uEyeAdaptation;
      uniform sampler2D uLpProfile;
      #if defined(USE_LOGARITHMIC_DEPTH_BUFFER) && !defined(CLOUD_LIGHT)
        uniform float logDepthBufFC;
        varying float vFragDepth;
        varying float vIsPerspective;
      #endif
      void main(){
        #ifdef CLOUD_LIGHT
        // Equal-area hemisphere. Black outside the horizon keeps mipmaps clean.
        vec2 disk=vDir.xy;
        float y=1.-dot(disk,disk);
        if(y<=0.) { gl_FragColor=vec4(0.); return; }
        vec3 r=vec3(disk.x*sqrt(1.+y),y,disk.y*sqrt(1.+y));
        #else
        stelDiscardBow();
        #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
          gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2(vFragDepth)*logDepthBufFC*.5;
        #endif
        vec3 r=normalize(vDir);
        if(r.y<=0.) discard;
        #endif
        vec3 ray=vec3(dot(r.xz,axis.yx),r.y,axis.z*dot(r.xz,vec2(axis.x,-axis.y)));
        // Use the same directional city-light profile as the sky dome.
        float az=fract(atan(r.x,-r.z)/6.2831853+1.);
        float city=texture2D(uLpProfile,vec2(az,.5)).r;
        float veil=uLightPollution*(uLpBortle+3.*city*uLpIntensity);
        float contrast=1./(1.+veil*(1.-smoothstep(.0,.48,r.y)));
        vec3 emission=gain*contrast*curtains(ray);
        vec3 photo=1.-exp(-emission);
        if(uEyeAdaptation>0.){
          // Artistic night-vision response. Weak arcs look nearly grey.
          // Green becomes visible before red as local emission increases.
          vec3 eye=1.-exp(-emission*vec3(.19,.42,.32));
          float light=dot(eye,vec3(.12,.76,.12));
          float chroma=.06+.64*smoothstep(.03,.46,light);
          vec3 perceived=mix(vec3(light),eye,chroma);
          photo=mix(photo,perceived,uEyeAdaptation);
        }
        #ifdef CLOUD_LIGHT
        // Keep faint arc colours above the 8-bit map's quantisation floor.
        gl_FragColor=vec4(photo,1.);
        #else
        gl_FragColor=vec4(photo,1.);
        #endif
      }`,
  })
  // Only the ray direction is interpolated. The curtains themselves are
  // evaluated per pixel, including in the water reflection pass.
  const geometry = new T.SphereGeometry(sky.geometry.parameters.radius,192,128)
  const mesh = new T.Mesh(geometry,material)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.renderOrder = sky.zodiacalMesh.renderOrder+0.01
  mesh.name = 'auroralCurtains'
  // One small sky map per aurora update, shared by mirror and main view.
  const lightMap = new T.WebGLRenderTarget(128,128,{
    depthBuffer:false, generateMipmaps:true, minFilter:T.LinearMipmapLinearFilter,
  })
  const lightQuad = new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:u, defines:{CLOUD_LIGHT:1}, depthTest:false, depthWrite:false,
    toneMapped:false, fragmentShader:material.fragmentShader,
    vertexShader:'varying vec3 vDir; void main(){vDir=position; gl_Position=vec4(position,1.);}',
  }))
  lightQuad.frustumCulled = false
  const lightCamera = new T.OrthographicCamera()
  let lightDirty = true
  const preview = previewClock()
  let cached: { lat:number; lon:number; utc:number; position:ReturnType<typeof magneticSite> } | undefined
  let previous: AuroraField | undefined
  let transitionStart = 0
  let phaseOrigin = 0
  let clockAnchor = NaN
  let lastUpload = 0
  let uploaded: AuroraField | undefined
  return {
    mesh,
    cloudLight(renderer:T.WebGLRenderer) {
      if (!mesh.visible) return null
      if (lightDirty) {
        const saved = renderer.getRenderTarget()
        try {
          renderer.setRenderTarget(lightMap)
          renderer.render(lightQuad,lightCamera)
          lightDirty = false
        } finally {
          renderer.setRenderTarget(saved)
        }
      }
      return lightMap.texture
    },
    update(settings:AuroraSettings, field:AuroraField | undefined, site:{lat:number;lon:number}, utc:number,
      sun:number, now:number, still:boolean, exposureS = 0) {
      const wasVisible = mesh.visible
      mesh.visible = false
      if (!settings.enabled || !settings.forecast || !field) {
        uploaded = previous = undefined
      }
      if (!settings.enabled || !sky.mesh.visible || sun>=-4) return false
      if (settings.forecast && (!field || !matchesForecast(utc,field.date.getTime()))) return false
      const a = effectiveAurora(settings)
      if (!a.gain) return false
      const siteUtc = a.forecast && field ? field.date.getTime() : utc
      if (!cached || cached.lat!==site.lat || cached.lon!==site.lon || cached.utc!==siteUtc) {
        cached = {...site,utc:siteUtc,position:magneticSite(site.lat,site.lon,siteUtc)}
      }
      const position = cached.position
      const south = position.latitude<0
      const lat = Math.abs(position.latitude)
      if (lat<16 || (a.forecast && field?.south!==south)) return false
      // Even at 330 km the horizon is under 19° away. The manual
      // ellipse never extends farther south than its midnight boundary.
      if (!a.forecast && lat < 66-2*a.kp-20) return false
      const activity = a.forecast ? .5 : a.kp/9
      const hour = position.hour
      const motion = sceneMotion(utc,hour,activity)
      const event = a.forecast || !a.peaks ? undefined : substormAt(utc,a.kp)
      const nightSide = .55+.45*Math.cos(hour*Math.PI/24)**2
      const energy = (event?.energy ?? 0)*nightSide
      const expansion = (event?.expansion ?? 0)*nightSide
      const recovery = (event?.recovery ?? 0)*nightSide
      u.storm.value.set(event ? 1 : 0,expansion,recovery)
      const continuing = a.forecast && !still && wasVisible && uploaded?.south===south &&
        (uploaded === field || forecastTransition(uploaded.date.getTime(),siteUtc,0) === 0)
      // Preserve the live wave offset during a grid fade, instead of
      // replaying the intervening minutes in two seconds.
      if (!continuing) {
        clockAnchor = utc
        phaseOrigin = motion.phase
      }
      if (a.forecast && field) {
        const changed = uploaded!==field
        if (changed) {
          previous = continuing ? uploaded : undefined
          uploaded = field
          transitionStart = now
        }
        // Only blend consecutive updates during live playback. Never
        // interpolate data across hemispheres, seeks or captured frames.
        if (changed || previous) {
          const mix = previous && !still && wasVisible ?
            forecastTransition(previous.date.getTime(),field.date.getTime(),now-transitionStart) : 1
          if (!previous || mix>=1) {
            pixels.set(field.pixels)
            previous = undefined
            texture.needsUpdate = true
          } else if (changed || now-lastUpload>=60) {
            const from = previous.pixels
            for (let i=0;i<pixels.length;i++) pixels[i] = Math.round(from[i]+(field.pixels[i]-from[i])*mix)
            texture.needsUpdate = true
            lastUpload = now
          }
        }
      }
      mesh.visible = true
      mesh.position.copy(sky.mesh.position)
      u.axis.value.set(Math.sin(position.bearing),Math.cos(position.bearing),south ? -1 : 1)
      u.latitude.value = T.MathUtils.degToRad(lat)
      u.mlt.value = hour*Math.PI/12
      u.forecast.value = a.forecast
      u.kp.value = a.kp
      const shift = 2.5+.25*a.kp
      // Widen mainly poleward so remote observers retain the red horizon.
      u.oval.value.set(24+2*a.kp-shift,5+.65*a.kp+2.6*expansion,.12,shift)
      const boundary = ovalBoundary(u.mlt.value,u.oval.value.x,u.oval.value.z,shift)
      u.distant.value = a.forecast ? 0 : distantOval(lat,boundary,a.kp)
      u.gain.value = a.gain/100*(1-T.MathUtils.smoothstep(sun,-14,-4))
      if (event) u.gain.value *= .87+.08*activity+.58*energy
      const seconds = preview(clockAnchor,now,still)
      const speed = a.forecast ? .16 : .08+.11*activity+.12*energy
      u.phaseSpan.value = speed * exposureS
      u.phase.value = phaseOrigin + seconds*speed
      u.drift.value = motion.drift - 1.4*expansion
      u.pulse.value = a.forecast ? motion.pulse : energy
      lightDirty = true
      return !still
    },
    dispose() {
      lightQuad.geometry.dispose(); lightQuad.material.dispose(); lightMap.dispose()
      geometry.dispose(); texture.dispose(); material.dispose()
    },
  }
}
