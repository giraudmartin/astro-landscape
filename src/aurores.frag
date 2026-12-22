varying vec2 v;
uniform float time, aspect, light, clarity, water;
uniform vec2 pan;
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

// Camera ray in local east, up, magnetic north coordinates.
vec3 sight(){
  vec2 q=(v-.5)*vec2(aspect,1.)*1.52;
  vec3 r=vec3(q,1.-.25*dot(q,q))/(1.+.25*dot(q,q));
  r.yz=mat2(cos(pan.y),-sin(pan.y),sin(pan.y),cos(pan.y))*r.yz;
  r.xz=mat2(cos(pan.x),-sin(pan.x),sin(pan.x),cos(pan.x))*r.xz;
  return r;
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
  #ifdef METEOR
    sky=night(ray)+meteor(ray)*clarity;
  #else
    sky+=curtains(ray)*clarity;
  #endif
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
