// Illustrative active regions, not a reconstruction of activity on the chosen date.
// The same field drives the stage and the white-light inspector.
export const solarSurface = /* glsl */ `
  uniform float uDetail;
  uniform bool uFiltered;
  uniform float uRotation;
  uniform float uSeeing;
  uniform float uVertical;

  float solarHash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  float solarNoise(vec2 p) {
    vec2 i = floor(p), t = fract(p);
    t = t*t*(3.-2.*t);
    return mix(mix(solarHash(i), solarHash(i+vec2(1,0)), t.x),
               mix(solarHash(i+vec2(0,1)), solarHash(i+vec2(1)), t.x), t.y);
  }

  float spot(vec2 q, float radius, float blur, float edge) {
    float d = length(q) + radius*edge;
    float penumbra = 1.-smoothstep(radius-blur, radius+blur, d);
    float umbra = 1.-smoothstep(.48*radius-blur, .48*radius+blur, d);
    return (.28*penumbra + .52*umbra) * min(1., radius / blur);
  }

  float activeRegion(vec3 surface, float longitude, float latitude, float scale,
                     float pixel, float mu, float grain) {
    float a = longitude + uRotation;
    vec3 centre = vec3(sin(a)*cos(latitude), sin(latitude), cos(a)*cos(latitude));
    vec3 delta = surface - centre;
    if (dot(delta,delta) > .035) return 0.;
    vec3 east = vec3(cos(a),0.,-sin(a));
    vec2 q = vec2(dot(delta,east), dot(delta,cross(centre,east))) / scale;
    float blur = .002 + pixel*.64 / (scale * max(.28,mu));
    float edge = .24*(solarNoise(q*120.)-.5) + .16*grain;
    float dark = spot(q, .023, blur, edge)
      + spot(q-vec2(.030,.009), .010, blur, edge)
      + spot(q-vec2(.071,.014), .014, blur, edge)
      + spot(q-vec2(.058,-.004), .006, blur, edge)
      + spot(q-vec2(.089,.008), .005, blur, edge);
    vec2 belt = (q-vec2(.034,.005))*vec2(13.,24.);
    float faculae = exp(-dot(belt,belt)) * (1.-mu) * (.13 + .36*grain);
    return (faculae - min(.86,dark)) * smoothstep(0.,.16,centre.z);
  }

  vec3 photosphere(vec2 p, float mu, float pixel, float warmth) {
    // Approximate broadband limb darkening with a stronger falloff in blue.
    vec3 intensity = 1. - vec3(.52,.61,.70)*(1.-mu);
    vec3 color = uFiltered ? vec3(.98,.978,.96) : mix(vec3(1.,.945,.755),vec3(1.,.49,.145),warmth);
    vec3 base = color * sqrt(intensity);
    if (!uFiltered) {
      // Scattered light in front of the low Sun reduces the contrast of
      // the limb. The upper limb is seen through a shorter column of air.
      float low = smoothstep(.3,.88,warmth);
      float lift = clamp(.5 + .5*p.y,0.,1.);
      vec3 sunset = vec3(1.,.80+.15*lift,.29+.30*lift);
      base = mix(base, sunset * mix(vec3(1.), intensity, .22), low);
    }
    if (uDetail <= 0.) return base;
    // Suppress unresolved frequencies rather than aliasing them during zoom.
    float grain = (solarNoise(p*165.)-.5) * (1.-smoothstep(.003,.011,pixel))
                + (solarNoise(p*370.)-.5) * (1.-smoothstep(.001,.005,pixel));
    vec3 surface = vec3(p,mu);
    float regions = activeRegion(surface, .2, .22, 1., pixel, mu, grain)
                  + activeRegion(surface, 1.74, -.33, .71, pixel, mu, grain)
                  + activeRegion(surface, 2.93, .31, .55, pixel, mu, grain)
                  + activeRegion(surface, 4.12, -.18, .94, pixel, mu, grain)
                  + activeRegion(surface, 5.34, .41, .5, pixel, mu, grain);
    return base * (1. + uDetail * (regions + grain * (uFiltered ? .095 : .055)));
  }
`
