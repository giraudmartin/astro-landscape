uniform float age, span, pixel;
uniform sampler2D galaxy;

vec3 night(vec3 r){
  float lon=atan(r.x,r.z);
  vec2 uv=vec2(fract(.245+lon/6.2831853),.69-asin(r.y)/3.14159265);
  vec3 mw=texture2D(galaxy,uv).rgb;
  return vec3(.022,.028,.052)+mw*.58+vec3(.21,.125,.089)*exp(-r.y*8.);
}

vec3 meteor(vec3 ray){
  if(age<0. || age>1.8 || ray.z<=0.) return vec3(0.);
  // Straight track in the tangent plane, projected back onto the sky.
  vec2 start=vec2(-span,.94);
  vec2 path=vec2(2.*span,-.69);
  vec2 delta=ray.xy/ray.z-start;
  float u=clamp(dot(delta,path)/dot(path,path),0.,min(age,1.));
  float d=length(delta-u*path);
  float lag=age-u;
  float flash=exp(-pow(abs(u-.74)*12.,2.));
  float power=smoothstep(0.,.24,u)*(1.-smoothstep(.77,1.,u))*(1.+1.8*flash);
  float w=max(.00065,pixel*.53);
  float streak=exp(-d*d/(w*w))*exp(-lag*11.);
  float glow=exp(-d*165.-lag*16.);
  float head=length(delta-age*path);
  vec3 tint=mix(vec3(.28,.92,.43),vec3(.94,.91,1.),smoothstep(.18,.58,u));
  tint=mix(tint,vec3(1.,.51,.34),smoothstep(.77,.94,u));
  return power*(tint*(2.5*streak+.22*glow)
    +vec3(1.,.92,.76)*(5.*exp(-head*510.)+.19*exp(-head*83.)));
}
