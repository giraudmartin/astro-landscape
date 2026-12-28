import { solarSurface } from './solarSurface'
import * as THREE from 'three'
import { coronaVisibility, diamondGain, projectedFocalMm, solarGlare } from './celestialGlare'

export type SunDiscHandle = {
  root: THREE.Group
  /** Photosphere + aureole warm with falling altitude (day → sunset). */
  setAltitudeDeg: (altitudeDeg: number, utcMs?: number, verticalScale?: number) => void
  faceCamera: (camera: THREE.Camera, enabled: boolean, moon: THREE.Vector3,
    light: number, separation: number, radiusRatio: number) => void
  dispose: () => void
}

export function createSunDisc(filtered = false): SunDiscHandle {
  const root = new THREE.Group()
  // Keep at/under veg/building draw order so depth-tested canopy can occlude us.
  root.renderOrder = 1
  const billboard = new THREE.Group()
  root.add(billboard)

  const glare = { value: 0 }
  const arcExposure = { value: 0 }
  const highlight = { value: new THREE.Color() }
  // Shared tangent-plane coordinates in solar radii. The lunar globe fades
  // near contact, so each solar layer must handle occultation itself.
  const occulter = { value: new THREE.Vector3() }
  let altitude = 0
  const glowUniforms = {
    uOcculter: occulter,
    uGlare: glare,
    uHighlight: highlight,
    uExtent: { value: 1.5 },
    uWarmth: { value: 0 },
    uStrength: { value: 1.0 },
  }
  // Only the aureole expands. All distances below are in solar radii.
  const glowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    side: THREE.DoubleSide,
    premultipliedAlpha: true,
    uniforms: glowUniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uWarmth;
      uniform float uStrength;
      uniform vec3 uOcculter;
      uniform float uGlare;
      uniform vec3 uHighlight;
      uniform float uExtent;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv * 2.0 - 1.0) * uExtent;
        float r = length(p);

        float tight = exp(-r * r * 3.2) * mix(0.22, 0.12, uWarmth);
        float wide = exp(-r * r * 1.6) * mix(0.04, 0.18, uWarmth);
        float a = (tight + wide) * uStrength;
        a *= 1.0 - smoothstep(1.15, 1.48, r);

        vec3 dayCol = vec3(1.0, 0.82, 0.38);
        vec3 setCol = vec3(1.0, 0.42, 0.1);
        vec3 col = mix(dayCol, setCol, uWarmth);
        // A narrow optical core and a longer forward-scattering tail.
        // Saturate towards the same white point as the photosphere, so
        // a bright sky cannot clip to white around a darker yellow disc.
        float d = r / uExtent;
        // During an eclipse the remaining photosphere supplies the
        // glare. An annulus has no privileged direction.
        float shift = min(.74, .74 * max(0., 1. + uOcculter.z - length(uOcculter.xy)));
        vec2 centre = -uOcculter.xy * shift / max(.18, length(uOcculter.xy));
        float x = max(0., length(p - centre) - .65) / uExtent;
        float wing = inversesqrt(1. + 78. * d*d);
        float scatter = 5.2 / (1. + 1150. * x*x) + 1.35 * wing*wing*wing;
        float veil = (1. - exp(-uGlare * scatter)) * (1. - smoothstep(.65, 1., d));
        if (uOcculter.z > 0.) {
          float limb = length(p - uOcculter.xy) - uOcculter.z;
          float width = max(.00001, fwidth(limb));
          float exposed = smoothstep(-width, width, limb);
          a *= exposed;
          // Resolve the hollow centre of an annulus as its radius grows.
          // Only the light scattered by the exposed ring reaches the centre.
          float ring = 1. - smoothstep(.05,.45,length(uOcculter.xy));
          float blur = .22 + 3. * width;
          float gap = min(limb, 0.) / blur;
          veil *= mix(1., .07 + .93 * exp(-gap*gap), ring);
        }
        // Premultiplied blending preserves the original additive aureole at zero veil.
        gl_FragColor = vec4(mix(col * a*a, uHighlight, veil), veil);
      }
    `,
  })
  // The wide halo spans many degrees. Nonlinear projections warp vertices
  // only, so a single quad interpolates its centre away from the disc.
  // An even grid anchors the centre UV directly on the solar direction.
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3, 3, 32, 32), glowMat)
  glow.renderOrder = 0
  billboard.add(glow)

  // Optical spill must be drawn over the Moon, while the actual solar
  // surface remains behind it. Keep depth testing against the landscape.
  const spill = new THREE.Group()
  spill.renderOrder = 3
  billboard.add(spill)
  const axis = new THREE.Vector3()
  const inverse = new THREE.Quaternion()
  const diamond = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    // Use the same logarithmic depth as the globe. Without it the
    // foreground reflection is clipped exactly along the lunar limb.
    uniforms: { gain: { value: 0 }, haze: { value: 0 }, tint: highlight, focus: { value: 1 } },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 p;
      void main() {
        p = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec2 p;
      uniform float gain;
      uniform float haze;
      uniform float focus;
      uniform vec3 tint;
      void main() {
        #include <logdepthbuf_fragment>
        float r = length(p);
        float distanceFromArc = r * focus;
        float core = 5. / (1. + 48. * distanceFromArc*distanceFromArc);
        float tail = .72 * exp(-1.45 * distanceFromArc);
        float veil = haze / (1. + 1.6 * r*r);
        float a = (1. - exp(-gain * (core + tail) - veil)) * (1. - smoothstep(3., 4., r));
        gl_FragColor = vec4(mix(tint, vec3(1.), exp(-r)), a);
      }`,
  }))
  spill.add(diamond)

  const corona=new THREE.Mesh(new THREE.PlaneGeometry(10,10),new THREE.ShaderMaterial({
    transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,
    uniforms:{gain:{value:0}, uOcculter:occulter},
    vertexShader:`
      varying vec2 p;
      void main(){
        p=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform float gain;
      uniform vec3 uOcculter;
      float hash(float x){return fract(sin(x*43.91)*1753.21);}
      float coronaNoise(float x){
        float i=floor(x),t=fract(x);
        return mix(hash(i),hash(i+1.),t*t*(3.-2.*t));
      }
      // Arches anchored to the solar limb. Distances are in solar radii.
      // Broaden subpixel strands into a soft violet highlight when zoomed out.
      float prominence(vec2 normal, float span, float height, float lean, float pixel){
        float y=dot(p,normal)-1.;
        float x=dot(p,vec2(-normal.y,normal.x))-lean*y;
        if(y < -pixel || abs(x)>span+3.*pixel+.06) return 0.;
        float u=x/span;
        float arch=height*(1.-u*u);
        float ripple=.004*sin(15.*u)+.002*sin(39.*u);
        float slope=2.*height*u/span;
        float d=abs(y-arch-ripple)*inversesqrt(1.+slope*slope);
        float inner=abs(y-.72*arch+.006*sin(11.*u));
        float width=.006+.48*pixel;
        float core=exp(-pow(d/width,2.))+.65*exp(-pow(inner/width,2.));
        float haze=exp(-d/(.019+.38*pixel));
        return (core+.62*haze)*smoothstep(-pixel,.018+pixel,y);
      }
      void main(){
        float r=length(p), h=max(0.,r-1.);
        float pixel=min(.20,length(fwidth(p))*.7071);
        float edge=min(r-1.,length(p-uOcculter.xy)-uOcculter.z);
        float visible=smoothstep(-.5*pixel,.5*pixel,edge);
        if(visible<=0.) discard;
        float a=atan(p.y,p.x);
        float t=(a+.15*sin(2.*a+.6)*h/(1.+h)+.014*sin(7.*a)*h)/6.2831853;
        float f=0.;
        for(int i=0;i<7;i++){
          float n=16.*exp2(float(i));
          float x=fract(t)*n;
          f+=mix(coronaNoise(x),coronaNoise(x-n),smoothstep(.4,.6,fract(t)))*pow(.75,float(i));
        }
        float wings=pow(abs(cos(a+.24)),6.);
        float stream=.24+.62*wings+.24*pow(abs(sin(a*3.+.4)),8.);
        float brightness=exp(-h*14.)*.65+exp(-h*3.6)*.36+
          exp(-h*1.65/stream)*.31*pow(.23+f*.42,2.4);
        vec3 rgb=vec3(.87,.93,1.)*brightness;
        if(h < .19+pixel){
          float strands=prominence(vec2(.8,.6),.072,.106,-.33,pixel)
            +.78*prominence(vec2(.6,.8),.042,.061,.14,pixel)
            +prominence(vec2(-.96,-.28),.086,.084,.41,pixel)
            +.85*prominence(vec2(.28,-.96),.047,.096,-.18,pixel)
            +.62*prominence(vec2(-.6,.8),.036,.057,-.22,pixel);
          float fringe=pow(max(0.,f-1.42),2.)*exp(-h*25.);
          // Prominences subtend only a fraction of a wide-angle pixel.
          float strength=(1.-exp(-1.9*strands-.65*fringe)) * (.16+.84*(1.-smoothstep(.012,.115,pixel)));
          rgb=mix(rgb,vec3(.93,.025,.32)+vec3(.07,.12,.22)*min(strands,1.),strength);
        }
        gl_FragColor=vec4(rgb,visible*gain*(1.-smoothstep(3.,4.9,r)));
      }`
  }))
  corona.renderOrder=0
  corona.visible = false
  billboard.add(corona)

  let verticalScale = 1
  const discUniforms = {
    uFiltered: { value: filtered },
    uRotation: { value: 0 },
    uDetail: { value: 0 },
    uVertical: { value: 1 },
    uSeeing: { value: 0 },
    uArcExposure: arcExposure,
    uOcculter: occulter,
    uGlare: glare,
    uHighlight: highlight,
    uWarmth: { value: 0 },
  }
  const discMat = new THREE.ShaderMaterial({
    fog: false,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    side: THREE.DoubleSide,
    uniforms: discUniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uWarmth;
      ${solarSurface}
      uniform float uArcExposure;
      uniform float uGlare;
      uniform vec3 uHighlight;
      uniform vec3 uOcculter;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv * 2.0 - 1.0) * 1.32;
        p.y /= uVertical;
        float r = length(p);
        if (uSeeing > 0.) {
          // A frozen short exposure. Keep the centre fixed and disturb the limb only.
          float ripple = solarNoise(p*18.) + .42*solarNoise(p*47.) - .71;
          r += ripple * uSeeing * smoothstep(.92,1.,r);
        }
        float pixel = max(.00001, .5 * (length(dFdx(p)) + length(dFdy(p))));
        float aa = .72 * pixel + .22 * uSeeing;
        float cover = smoothstep(-aa, aa, 1. - r);
        // Only the photosphere is occulted. Foreground atmospheric scatter
        // remains visible both inside the bite and beyond the solar limb.
        if (uOcculter.z > 0.) {
          float limb = length(p - uOcculter.xy) - uOcculter.z;
          // Integrate a thin sliver as one interval across the pixel.
          // Multiplying two smoothed edges invents light at zero width.
          float outside = smoothstep(-aa, aa, limb);
          float parallel = dot(p, p - uOcculter.xy) / max(.0001, r * (limb + uOcculter.z));
          float sliver = max(0., cover + outside - 1.);
          cover = mix(cover * outside, sliver, smoothstep(.5,.95,parallel));
          cover = 1. - pow(1. - cover, 1. + uArcExposure);
        }
        if (cover < 0.004) discard;

        // Soft radial limb darkening only — no noise, no cells.
        float mu = sqrt(max(0.0, 1.0 - r * r));

        vec3 dayCore = vec3(1.0, 0.88, 0.54);
        vec3 dayLimb = vec3(1.0, 0.72, 0.28);
        vec3 setCore = vec3(1.0, 0.78, 0.28);
        vec3 setLimb = vec3(0.95, 0.32, 0.06);
        vec3 coreCol = mix(dayCore, setCore, uWarmth);
        vec3 limbCol = mix(dayLimb, setLimb, uWarmth);

        float limbT = pow(mu, mix(0.55, 0.4, uWarmth));
        vec3 base = mix(limbCol, coreCol, limbT);
        base += coreCol * exp(-r * r * 4.5) * mix(0.08, 0.05, uWarmth);

        if (uDetail > 0.) {
          base = mix(base, photosphere(p, mu, pixel, uWarmth), uDetail);
        }
        float exposure = 1. - exp(-6.5 * uGlare - .32 * uArcExposure);
        vec3 core = mix(uHighlight, vec3(1.), smoothstep(.05, .6, uGlare));
        gl_FragColor = vec4(mix(clamp(base, 0., 1.), core, exposure), cover);
      }
    `,
  })
  // Allow the filter footprint to extend beyond the four cardinal points.
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(2.64, 2.64), discMat)
  disc.renderOrder = 1
  billboard.add(disc)

  /**
   * Map solar altitude → warmth 0 (high day) … 1 (deep sunset / limb).
   * Continuous so scrubbing the day timeline feels photographic.
   */
  const setWarmthFromAltitude = (altitudeDeg: number, utcMs = 0, scale = 1): void => {
    verticalScale = scale
    discUniforms.uRotation.value = ((utcMs / 86400000) % 27.2753) * (2 * Math.PI / 27.2753)
    const alt = Number.isFinite(altitudeDeg) ? altitudeDeg : 0
    altitude = alt
    const warm = 1 - THREE.MathUtils.smoothstep(alt, 0, 15)
    highlight.value.setRGB(1, 1 - .19 * warm ** 3, 1 - .68 * warm ** 2)
    if (!Number.isFinite(altitudeDeg)) {
      glowUniforms.uWarmth.value = 0
      discUniforms.uWarmth.value = 0
      return
    }
    // ≥18°: cool day. 6→2°: golden. ≤0°: deep orange like the reference.
    let w: number
    if (altitudeDeg >= 18) {
      w = 0
    } else if (altitudeDeg >= 6) {
      w = (1 - (altitudeDeg - 6) / 12) * 0.35
    } else if (altitudeDeg >= 1.5) {
      w = 0.35 + (1 - (altitudeDeg - 1.5) / 4.5) * 0.35
    } else if (altitudeDeg >= -1) {
      w = 0.7 + (1 - (altitudeDeg + 1) / 2.5) * 0.25
    } else {
      w = Math.min(1, 0.95 + (-1 - altitudeDeg) * 0.05)
    }
    glowUniforms.uWarmth.value = w
    discUniforms.uWarmth.value = w
  }

  return {
    root,
    setAltitudeDeg: setWarmthFromAltitude,
    faceCamera: (camera, enabled, moon, light, separation, radiusRatio) => {
      disc.visible = light > 0
      // The opaque lunar surface draws last. Avoid depth quantization speckles
      // between the two distant shells during partial coverage.
      discMat.depthWrite = light === 1
      glowUniforms.uStrength.value = Math.sqrt(light) * Math.min(1, light * 9)
      corona.material.uniforms.gain.value = coronaVisibility(light)
      corona.visible = corona.material.uniforms.gain.value > 0
      billboard.lookAt(camera.position)
      const focal = projectedFocalMm(camera)
      const detail = filtered ? 1 : enabled ? THREE.MathUtils.smoothstep(focal, 180, 640) : 0
      discUniforms.uDetail.value = detail
      // Do not distort eclipse contacts or the shared occultation mask.
      const isolated = THREE.MathUtils.smoothstep(separation - radiusRatio, 1, 2)
      const local = filtered || !enabled ? 0 : isolated
      discUniforms.uVertical.value = 1 + local * (verticalScale - 1)
      discUniforms.uSeeing.value = local * detail * (.001 + .009 * (1 - THREE.MathUtils.smoothstep(altitude, 0, 10)))
      glow.visible = !filtered
      corona.visible = !filtered && corona.visible
      glare.value = enabled && !filtered ? solarGlare(focal, altitude, light) : 0
      // Avoid a residual bright spot in the bite when the disc is resolved.
      // Ease in after first contact so the veil never switches abruptly.
      const overlap = THREE.MathUtils.smoothstep(1 - light, 0, .035)
      const thin = 1 - THREE.MathUtils.smoothstep(light, .02, .22)
      const unresolved = 1 - THREE.MathUtils.smoothstep(focal, 24, 155)
      arcExposure.value = enabled ? 5 * thin * unresolved : 0
      glare.value *= 1 - .96 * thin
      glare.value *= 1 - overlap * THREE.MathUtils.smoothstep(focal, 85, 200)
      // The last point of direct sunlight remains bright when resolved.
      // Narrow its optical footprint instead of losing it at telephoto.
      const gain = enabled ? solarGlare(24, altitude, 1) * diamondGain(light, separation, radiusRatio) : 0
      const haze = 2.4 * glare.value ** 2 * THREE.MathUtils.smoothstep(1 - light, 0, .35)
      spill.visible = !filtered && (gain > 0 || haze > 0)
      const mask = occulter.value
      mask.set(0, 0, 0)
      if (light < 1) {
        // Axis points away from the Moon in the solar tangent plane.
        inverse.copy(billboard.quaternion).invert()
        axis.subVectors(root.position, moon).applyQuaternion(inverse)
        axis.z = 0
        axis.normalize()
        mask.set(-axis.x * separation, -axis.y * separation, radiusRatio)
      }
      if (spill.visible) {
        spill.position.z = .15 * root.position.length() / root.scale.x
        spill.scale.setScalar(.85)
        // A centred annulus has no preferred direction. At internal contact
        // in a total eclipse the bright point stays on the solar limb.
        const direction = radiusRatio > 1 ? 1 : THREE.MathUtils.smoothstep(separation, 0, .15)
        diamond.position.copy(axis).multiplyScalar(direction * (1 - light))
        diamond.material.uniforms.gain.value = gain
        diamond.material.uniforms.focus.value = 1 + 2.4 * THREE.MathUtils.smoothstep(focal, 35, 850)
        diamond.material.uniforms.haze.value = haze
      }
      const extent = 1.5 + Math.sqrt(glare.value) * Math.min(54, 1050 / focal)
      glowUniforms.uExtent.value = extent
      glow.scale.setScalar(extent / 1.5)
    },
    dispose: () => {
      diamond.geometry.dispose()
      diamond.material.dispose()
      corona.geometry.dispose()
      corona.material.dispose()
      glow.geometry.dispose()
      glowMat.dispose()
      disc.geometry.dispose()
      discMat.dispose()
    },
  }
}
