import * as THREE from 'three'

export type SunDiscHandle = {
  root: THREE.Group
  /** Photosphere + aureole warm with falling altitude (day → sunset). */
  setAltitudeDeg: (altitudeDeg: number) => void
  setSolarLight: (light: number) => void
  faceCamera: (camera: THREE.Camera) => void
  dispose: () => void
}

/**
 * Clean procedural sun: billboard disc + soft aureole.
 * No granulation / Worley — at viewfinder scale those read as jagged “potato” shards.
 */
export function createSunDisc(): SunDiscHandle {
  const root = new THREE.Group()
  // Keep at/under veg/building draw order so depth-tested canopy can occlude us.
  root.renderOrder = 1
  const billboard = new THREE.Group()
  root.add(billboard)

  const glowUniforms = {
    uWarmth: { value: 0 },
    uStrength: { value: 1.0 },
  }
  // Plane covers 3× disc radius; shader r in disc-radius units (|p|=1 = limb).
  const glowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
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
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv * 2.0 - 1.0) * 1.5;
        float r = length(p);

        float tight = exp(-r * r * 3.2) * mix(0.22, 0.12, uWarmth);
        float wide = exp(-r * r * 1.6) * mix(0.04, 0.18, uWarmth);
        float a = (tight + wide) * uStrength;
        a *= smoothstep(1.48, 1.15, r);
        if (a < 0.002) discard;

        vec3 dayCol = vec3(1.0, 0.82, 0.38);
        vec3 setCol = vec3(1.0, 0.42, 0.1);
        vec3 col = mix(dayCol, setCol, uWarmth);
        gl_FragColor = vec4(col * a, a);
      }
    `,
  })
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), glowMat)
  glow.renderOrder = 0
  billboard.add(glow)

  const corona=new THREE.Mesh(new THREE.PlaneGeometry(10,10),new THREE.ShaderMaterial({
    transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,
    uniforms:{gain:{value:0}},
    vertexShader:`
      varying vec2 p;
      void main(){
        p=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform float gain;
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
        float pixel=min(.20,length(fwidth(p))*.7071);
        if(h < .19+pixel){
          float strands=prominence(vec2(.8,.6),.072,.106,-.33,pixel)
            +.78*prominence(vec2(.6,.8),.042,.061,.14,pixel)
            +prominence(vec2(-.96,-.28),.086,.084,.41,pixel)
            +.85*prominence(vec2(.28,-.96),.047,.096,-.18,pixel)
            +.62*prominence(vec2(-.6,.8),.036,.057,-.22,pixel);
          float fringe=pow(max(0.,f-1.42),2.)*exp(-h*25.);
          float strength=1.-exp(-1.9*strands-.65*fringe);
          rgb=mix(rgb,vec3(.93,.025,.32)+vec3(.07,.12,.22)*min(strands,1.),strength);
        }
        gl_FragColor=vec4(rgb,gain*(1.-smoothstep(3.,4.9,r)));
      }`
  }))
  corona.renderOrder=0
  corona.visible = false
  billboard.add(corona)

  const discUniforms = {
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
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float aa = fwidth(r) * 1.5;
        float cover = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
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

        gl_FragColor = vec4(clamp(base, 0.0, 1.0), cover);
      }
    `,
  })
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), discMat)
  disc.renderOrder = 1
  billboard.add(disc)

  /**
   * Map solar altitude → warmth 0 (high day) … 1 (deep sunset / limb).
   * Continuous so scrubbing the day timeline feels photographic.
   */
  const setWarmthFromAltitude = (altitudeDeg: number): void => {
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
    setSolarLight: (light) => {
      disc.visible = light > 0
      // The opaque lunar surface draws last. Avoid depth quantization speckles
      // between the two distant shells during partial coverage.
      discMat.depthWrite = light === 1
      glowUniforms.uStrength.value = Math.sqrt(light) * Math.min(1, light * 9)
      corona.visible = light < 0.012
      corona.material.uniforms.gain.value = 1 - THREE.MathUtils.smoothstep(light, 0, 0.012)
    },
    faceCamera: (camera) => {
      billboard.lookAt(camera.position)
    },
    dispose: () => {
      corona.geometry.dispose()
      corona.material.dispose()
      glow.geometry.dispose()
      glowMat.dispose()
      disc.geometry.dispose()
      discMat.dispose()
    },
  }
}
