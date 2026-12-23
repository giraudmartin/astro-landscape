uniform float phase, phaseSpan, kp, drift, pulse, distant;
uniform vec3 storm; // enabled, expansion, recovery
const vec3 edge = vec3(255., 87., 87.) / 255.;
const vec3 core = vec3(26., 255., 71.) / 255.;
const vec3 top = vec3(231., 54., 54.) / 255.;

float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
uniform vec4 oval;
uniform float latitude, mlt, tilt;
uniform sampler2D field;
uniform bool forecast;

vec3 curtains(vec3 ray){
  const float R=6371.;
  float k=kp/9.;
  vec3 sum=vec3(0);
  float start=R*ray.y;
  mat2 rotateMLT=mat2(cos(mlt),-sin(mlt),sin(mlt),cos(mlt));
  float jitter=.35+.3*hash(gl_FragCoord.xy);
  // Intersect shells from 90 to 330 km. Project each hit onto the
  // same pole-centred equidistant map as the observer marker.
  for(int i=0;i<60;i++){
    // Stratify the existing altitude samples across the shutter interval.
    // Avoid a second full ray march for every instant of the exposure.
    float t=phase + phaseSpan*(fract((float(i)+.5)*.618034)-.5);
    float h=90.+4.*(float(i)+jitter);
    float path=sqrt(start*start+h*(2.*R+h))-start;
    vec2 xy=vec2(path*ray.x,(R+path*ray.y)*cos(latitude)-path*ray.z*sin(latitude));
    float l=max(length(xy),.001);
    // Trace centred dipole r = L sin²(colatitude) back to 110 km.
    float theta=asin(min(1.,l/(R+h)*mix(1.,sqrt((R+110.)/(R+h)),tilt)));
    vec2 local=xy*degrees(theta)/l;
    xy=rotateMLT*local;
    float flux=forecast && length(xy)<55. ? texture2D(field,xy*(400./401./110.)+.5).r : 0.;
    if(forecast && flux<.001) continue;
    float activity=forecast ? clamp(sqrt(flux*3.),0.,1.) : k;
    float night=.5+.5*xy.y/max(length(xy),.01);
    xy.y-=oval.w;
    xy.x/=1.-oval.z;
    float d=forecast ? length(local) : oval.x-length(xy);
    if(!forecast && (d<-.5 || d>oval.y+.5)) continue;
    // Quiet arcs split into folded, intermittent curtains during activity.
    float burst=smoothstep(.22,.96,activity)*(.55+.45*night);
    burst*=1.+.14*pulse;
    if(storm.x>.5) burst=min(1.12,burst*(.70+.17*k)+.30*pulse+.48*storm.y);
    float x=local.x+.24*t+drift;
    float u=x+burst*(.34*sin(2.5*x+t)+.11*sin(6.*x-t));
    // Shear the folds across the oval during expansion.
    if(storm.y>0.) u+=storm.y*.85*sin(1.3*x+.94*d-.67*t);
    float fold=(.14+1.12*burst)*(sin(u+t*.31)+burst*(.62*sin(3.*u-t)+.3*sin(6.*u+t)));
    float s=d-fold-.17*pulse*burst;
    float a=abs(s-.85);
    float b=abs(s-.51*oval.y+.52*fold);
    float c=abs(s-oval.y+.9-.4*fold);
    float sheet=exp(-19.*a*a)+(.1+burst)*exp(-12.*b*b)+burst*exp(-16.*c*c);
    sheet+=.13*exp(-1.9*min(a,min(b,c)));
    if(forecast){
      float strand=sin(s*1.52);
      sheet=sqrt(flux)*(.12+1.9*exp(-9.*strand*strand));
    }else{
      sheet*=smoothstep(-.5,.4,d)*smoothstep(-.5,.4,oval.y-d)*(.32+.68*night);
    }
    float rays=noise(vec2(12.*u,t))+.55*noise(vec2(47.*u,t*2.));
    float power=mix(.59,(.18+rays*rays)*(.12+1.36*noise(vec2(u,t*.6+d*.21))),.24+.76*min(burst,1.));
    if(storm.z>0.){
      // Disconnected luminous patches replace the thinning sheets.
      float patchiness=noise(vec2(.86*u,.8*d+.13*t));
      float patches=smoothstep(.31,.77,patchiness)*(.72+.28*sin(5.*t+9.*patchiness));
      sheet=mix(sheet,.28*sheet+.24*patches,storm.z);
      power*=1.-storm.z*(1.-patches);
    }
    // Distant activity reads as a diffuse high-altitude band. Fade the
    // equatorward fringe and fine rays before the main red emission.
    float band=(d-.42*oval.y-.38*fold)/1.65;
    float diffuse=.34*exp(-band*band)*(.3+.7*night);
    sheet=mix(sheet,.54*sheet*smoothstep(.08,.52,d/oval.y)+diffuse,distant);
    power=mix(power,.52,distant*.86);
    float z=max(h-109.,0.);
    vec3 color=core*1.35*exp(-z/43.)*smoothstep(97.,113.,h);
    color+=edge*(.1+.36*activity)*exp(-abs(h-101.)/5.);
    color*=1.-.98*distant;
    color+=top*(.23+.27*activity)*smoothstep(130.,216.,h)*smoothstep(0.,120.,330.-h);
    sum+=color*sheet*power*(1.+.08*pulse*burst);
  }
  float airMass=1./(.035+ray.y)-1.;
  float transmission=exp(-.105*max(0.,airMass))/max(1.,.64+.92*ray.y);
  // Retain a little diffuse colour after extinction close to the horizon.
  float limb=mix(.32,1.,smoothstep(0.,.055,ray.y));
  return sum*(forecast ? .19 : .12+.09*k)*limb*transmission;
}
