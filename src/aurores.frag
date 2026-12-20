varying vec2 v;
uniform float time, phase, aspect, kp, light, clarity, water;
uniform vec2 pan;
uniform vec3 edge, core, top;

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
float fbm(vec2 p){
  float n=0., a=.5;
  for(int i=0;i<7;i++){
    n+=a*noise(p);
    p=mat2(1.7,1.15,-1.15,1.7)*p+13.;
    a*=.52;
  }
  return n;
}
float stars(vec2 p,float scale){
  vec2 q=p*scale;
  float s=hash(floor(q));
  vec2 d=fract(q)-.2-.6*vec2(hash(floor(q)+7.),hash(floor(q)-19.));
  return smoothstep(.83,1.,s)*exp(-dot(d,d)*160.);
}

uniform vec4 oval;
uniform float latitude, mlt, tilt;
uniform sampler2D field;
uniform bool forecast;

// Camera ray in local east, up, magnetic north coordinates.
vec3 sight(){
  vec2 q=(v-.5)*vec2(aspect,1.)*1.52;
  vec3 r=vec3(q,1.-.25*dot(q,q))/(1.+.25*dot(q,q));
  r.yz=mat2(cos(pan.y),-sin(pan.y),sin(pan.y),cos(pan.y))*r.yz;
  r.xz=mat2(cos(pan.x),-sin(pan.x),sin(pan.x),cos(pan.x))*r.xz;
  return r;
}
vec3 curtains(vec3 ray){
  const float R=6371.;
  float t=phase, k=kp/9.;
  vec3 sum=vec3(0);
  float start=R*ray.y;
  mat2 rotateMLT=mat2(cos(mlt),-sin(mlt),sin(mlt),cos(mlt));
  float jitter=.35+.3*hash(gl_FragCoord.xy);
  // Intersect shells from 90 to 330 km. Project each hit onto the
  // same pole-centred equidistant map as the observer marker.
  for(int i=0;i<60;i++){
    float h=90.+4.*(float(i)+jitter);
    float path=sqrt(start*start+h*(2.*R+h))-start;
    vec2 xy=vec2(path*ray.x,(R+path*ray.y)*cos(latitude)-path*ray.z*sin(latitude));
    float l=max(length(xy),.001);
    // Trace centred dipole r = L sin²(colatitude) back to 110 km.
    float theta=asin(l/(R+h)*mix(1.,sqrt((R+110.)/(R+h)),tilt));
    vec2 local=xy*degrees(theta)/l;
    xy=rotateMLT*local;
    float flux=forecast ? texture2D(field,xy*(400./401./110.)+.5).r : 0.;
    if(forecast && flux<.001) continue;
    float activity=forecast ? clamp(sqrt(flux*3.),0.,1.) : k;
    float night=.5+.5*xy.y/max(length(xy),.01);
    xy.y-=oval.w;
    xy.x/=1.-oval.z;
    float d=forecast ? length(local) : oval.x-length(xy);
    if(!forecast && (d<-.5 || d>oval.y+.5)) continue;
    // Quiet arcs split into folded, intermittent curtains during activity.
    float burst=smoothstep(.22,.96,activity)*(.55+.45*night);
    float x=local.x+.24*t;
    float u=x+burst*(.34*sin(2.5*x+t)+.11*sin(6.*x-t));
    float fold=(.14+1.12*burst)*(sin(u+t*.31)+burst*(.62*sin(3.*u-t)+.3*sin(6.*u+t)));
    float s=d-fold;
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
    float power=mix(.59,(.18+rays*rays)*(.12+1.36*noise(vec2(u,t*.6+d*.21))),.24+.76*burst);
    float z=max(h-109.,0.);
    vec3 color=core*1.35*exp(-z/43.)*smoothstep(97.,113.,h);
    color+=edge*(.1+.36*activity)*exp(-abs(h-101.)/5.);
    color+=top*(.23+.27*activity)*smoothstep(130.,216.,h)*smoothstep(0.,120.,330.-h);
    sum+=color*sheet*power;
  }
  return sum*(forecast ? .19 : .12+.09*k)*smoothstep(0.,.085,ray.y)/(.64+.92*ray.y);
}
void main(){
  vec3 ray=sight();
  float depth=max(0.,-ray.y);
  float az=atan(ray.x,ray.z);
  float ripple=noise(vec2(az*45.,depth*490.+time*.8))-.5;
  if(depth>0.){
    ray.y=max(.001,depth+ripple*(.01+depth*.35));
    ray=normalize(ray);
  }
  vec2 p=vec2(az,ray.y);
  vec3 sky=mix(vec3(.018,.035,.092),vec3(.16,.24,.34),exp(-p.y*9.));
  sky+=curtains(ray)*clarity;
  vec2 starUV=ray.xz/(1.+ray.y);
  sky+=(stars(starUV,155.)*.56+stars(starUV,86.)*.85)*clarity*smoothstep(.04,.25,p.y);
  sky=mix(sky,vec3(.22,.26,.34), (1.-clarity)*smoothstep(.25,.68,fbm(starUV*8.+time*.009)));
  if(p.y<.34) for(int i=0;i<3;i++){
    float j=float(i);
    vec2 x=vec2(sin(az),cos(az))+17.*j;
    float ridge=(.025+.31*abs(fbm(x*3.+4.)-.37)+.09*fbm(x*15.+9.)-.037*j)*(.42+.5*abs(sin(az)));
    if(ridge>p.y){
      float n=fbm(x*52.+p.y*vec2(23.,10.));
      float snow=smoothstep(.42,.65,n-(ridge-p.y)*5.)*smoothstep(.012,.065,p.y);
      sky=(vec3(.052,.093,.15)+vec3(.23,.32,.41)*snow)*exp(-j*.83);
    }
  }
  if(depth>0.) sky=sky*water*(.8+ripple*.5)+vec3(.008,.015,.029);
  sky=1.-exp(-sky*light);
  gl_FragColor=vec4(sky+(hash(gl_FragCoord.xy)-.5)*.012,1.);
}
