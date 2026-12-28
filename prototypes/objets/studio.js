import * as T from 'three'
import {createSurfaceFinish} from '../../src/foregroundFinish.ts'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'

const finish=createSurfaceFinish()
const $ = s => document.querySelector(s)
const canvas = $('canvas')
const renderer = new T.WebGLRenderer({canvas,antialias:true,alpha:true})
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
const scene = new T.Scene(), camera = new T.PerspectiveCamera(48,1,.05,1200)
const sun = new T.DirectionalLight(0xffdfb1,2.7)
sun.position.set(-7,6,3)
sun.castShadow = true
sun.shadow.mapSize.set(2048,2048)
Object.assign(sun.shadow.camera,{left:-10,right:10,bottom:-10,top:10,near:.1,far:32})
sun.shadow.normalBias = .008
const sky = new T.HemisphereLight(0xdceaff,0xd7ae87,1.52)
scene.add(sun,sky)
scene.fog = new T.FogExp2(0xffebcc,.018)
const dome = new T.Mesh(new T.SphereGeometry(130,48,32),new T.ShaderMaterial({
  side:T.BackSide, uniforms:{night:{value:0}},
  vertexShader:'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec3 p; uniform float night;
  void main(){
    vec3 n=normalize(p);
    vec3 c=mix(vec3(1.,.79,.52),vec3(.11,.29,.49),smoothstep(-.06,.4,n.y));
    c+=vec3(.5,.31,.14)*exp(-6.*length(n.xy-vec2(-.26,.11)));
    gl_FragColor=vec4(mix(c,vec3(.012,.024,.059)+c*.065,night),1.);
    #include <colorspace_fragment>
  }`
}))
scene.add(dome)
function surface(w,d,n,z,fn,base){
  const g = new T.PlaneGeometry(w,d,n,n).rotateX(-Math.PI/2)
  const pos=g.attributes.position, colors=[]
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i), depth=pos.getZ(i)+z
    pos.setXYZ(i,x,fn(x,depth),depth)
    const k=.86+.08*Math.sin(9*x+depth)+.12*Math.sin(457*x+315*depth)
    colors.push(...new T.Color(base).multiplyScalar(k).toArray())
  }
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.computeVertexNormals()
  const mesh = new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:1}))
  mesh.receiveShadow=true
  scene.add(mesh)
  return mesh
}
const {sin,cos,abs} = Math
const height=(x,z)=>Math.min(1,Math.max(0,Math.hypot(x,z)-2.5))*(.085*sin(x*1.6+z)+.05*cos(z*2))+.003*sin(6*x+4*z)-Math.max(0,-z-4)*.24
const ground=surface(32,32,220,-6,height,0x89764f)
// Extend the demonstration landscape beyond the detailed patch for tall models.
function apron(x,z,w,d){
  const mesh=surface(w,d,100,z,(u,v)=>height(u+x,v)-.015,0x89764f)
  mesh.position.x=x
  return mesh
}
const terrain=[ground,apron(0,255,1000,490),apron(-258,-6,484,32),apron(258,-6,484,32)]
const ridges=[]
for(let i=0;i<3;i++){
  const center=-22-i*21
  ridges.push(surface(145,26,176,center,(x,z)=>{
    const ridge=5+3*i+2*sin(.27*x+i*2)+1.2*cos(.67*x)+.38*sin(x*2+z)+.25*sin(5*x+z*2)
    return ridge-abs(z-center+2*sin(.45*x))*1.65-4
  },0x49555d))
}

const library=[], objects=[], ray=new T.Raycaster()
const glowCanvas=document.createElement('canvas')
glowCanvas.width=glowCanvas.height=128
const ctx=glowCanvas.getContext('2d')
const glow=ctx.createRadialGradient(64,64,5,64,64,77)
glow.addColorStop(0,'#ffffff')
glow.addColorStop(.63,'#acacac')
glow.addColorStop(1,'#292929')
ctx.fillStyle=glow
ctx.fillRect(0,0,128,128)
const glowMap=new T.CanvasTexture(glowCanvas)
// Position of the spill light, range and peak intensity, in model space.
const emitters={
  bivouac:[0,.54,.56,3.8,1.9],
  van:[2.56,.84,0,6,6],
  expedition:[2.62,.92,0,7,8],
  refuge:[0,1.96,4.52,6,5],
  chapelle:[0,4.6,4.76,5,3],
  eolienne:[0,77,-4,4,1]
}
const pool=Array.from({length:3},()=>{
  const lamp=new T.PointLight(0xffffff,0)
  scene.add(lamp)
  return lamp
})
const lights=new Map()
function configure(o,settings){
  const id=library[o.userData.index].id
  if(!emitters[id])return
  const materials=[]
  o.traverse(child=>{
    if(!child.isMesh)return
    const m=child.material
    const tent=id==='bivouac'&&m.map
    if(!tent&&!['lamp','red','window'].includes(m.name))return
    child.material=m.clone()
    finish.apply(child.material)
    if(tent)child.material.emissiveMap=glowMap
    const gain=tent ? (m.color.r>.55 ? .98 : .45) :
      m.name==='window'&&['van','expedition'].includes(id) ? .16 : 1
    materials.push({material:child.material,gain})
  })
  const defaults={mode:'auto',power:100,kelvin:id==='expedition'?4600:id==='eolienne'?1800:2800}
  lights.set(o,{...defaults,...settings,defaults,materials,id,color:new T.Color()})
}
// Interpolate approximate black-body colours in linear RGB.
const temperatures=[ [1800,0xff790e],[2200,0xff942e],[2700,0xffaa56],[3200,0xffbd81],
  [4000,0xffd1a3],[5000,0xffe4ce],[6500,0xfffefa],[7500,0xe6edff],[9000,0xc9dcff] ]
function illuminate(){
  const active=[]
  for(const [object,l] of lights){
    const i=temperatures.findIndex(([k])=>k>=l.kelvin)
    const [a,c]=temperatures[Math.max(0,i-1)], [b,d]=temperatures[i]
    l.color.setHex(c).lerp(new T.Color(d),(l.kelvin-a)/(b-a||1))
    l.level=(l.mode==='on'||(l.mode==='auto'&&night))?l.power/100:0
    for(const {material,gain} of l.materials){
      material.emissive.copy(l.color)
      if(material.name==='red')material.emissive.multiply(new T.Color(0xff3624))
      material.emissiveIntensity=gain*l.level
    }
    if(l.level)active.push(object)
  }
  active.sort((a,b)=>a.position.distanceToSquared(camera.position)-b.position.distanceToSquared(camera.position))
  pool.forEach((lamp,i)=>{
    const o=active[i]
    if(!o){lamp.intensity=0;return}
    const l=lights.get(o)
    const [x,y,z,reach,strength]=emitters[l.id]
    lamp.position.set(x,y,z).multiplyScalar(o.scale.x).applyQuaternion(o.quaternion).add(o.position)
    lamp.color.copy(l.color)
    if(l.id==='eolienne')lamp.color.multiply(new T.Color(0xff3624))
    lamp.distance=reach*o.scale.x
    lamp.intensity=strength*l.level*o.scale.x**2
  })
  const l=lights.get(selected)
  $('#lighting').hidden=!l
  if(!l)return
  for(const id of ['on','off','auto']){
    $('#'+id).classList.toggle('active',l.mode===id)
    $('#'+id).setAttribute('aria-pressed',String(l.mode===id))
  }
  $('#schedule').hidden=l.mode!=='auto'
  $('#status').textContent=l.level?words('Allumée','On'):words('Éteinte','Off')
  for(const id of ['power','kelvin']){
    const input=$('#'+id)
    input.value=l[id]
    input.nextElementSibling.textContent=l[id]+(id==='power'?' %':' K')
  }
}
for(const mode of ['off','on','auto'])$('#'+mode).onclick=()=>{
  lights.get(selected).mode=mode
  render()
}
for(const id of ['power','kelvin'])$('#'+id).oninput=e=>{
  lights.get(selected)[id]=Number(e.target.value)
  render()
}
const studio=new T.Scene(), lens360=new T.PerspectiveCamera(36,1,.01,1500)
studio.background=new T.Color(getComputedStyle(document.body).getPropertyValue('--ui-card-elevated').trim())
studio.add(sun.clone(),sky.clone())
let model=null, idx=0, turn=.52, tilt=.23, radius=1
function inspect(i){
  if(model)studio.remove(model)
  idx=(i+library.length)%library.length
  model=(selected?.userData.index===idx?selected:library[idx].root).clone()
  const box=new T.Box3().setFromObject(model,true)
  model.position.sub(box.getCenter(new T.Vector3()))
  $('#place').textContent=words('Placer','Place')
  radius=box.getBoundingSphere(new T.Sphere()).radius
  studio.add(model)
  $('#name').textContent=title(idx)+' · '+library[idx].dims.y.toFixed(2)+' m'
  $('#viewer').hidden=false
  $('aside').hidden=$('section').hidden=$('nav').hidden=$('footer').hidden=true
  render()
}
$('#inspect').onclick=()=>inspect(selected.userData.index)
$('#place').onclick=()=>{
  $('#back').click()
  selected=null
  pending=idx
  browse=false
  ui()
}
$('#prev').onclick=()=>inspect(idx-1)
$('#next').onclick=()=>inspect(idx+1)
$('#back').onclick=()=>{
  studio.remove(model)
  model=null
  $('#viewer').hidden=true
  $('footer').hidden=false
  ui()
}
let mode='c',en=false,selected=null,pending=-1,browse=true,preview=false,night=false,drag=null
const words=(fr,english)=>en?english:fr
const title=i=>i<0?'':words(library[i].fr,library[i].en)
const ring=new T.Mesh(new T.RingGeometry(.975,1,80),new T.MeshBasicMaterial({
  color:getComputedStyle(document.body).getPropertyValue('--ui-primary').trim(),depthTest:false,transparent:true,opacity:.88
}))
ring.rotation.x=-Math.PI/2
ring.renderOrder=10
scene.add(ring)
function render(){
  if(model){
    lens360.aspect=innerWidth/innerHeight
    lens360.updateProjectionMatrix()
    const dims=library[idx].dims
    const distance=Math.max(radius*4,Math.hypot(dims.x,dims.z)*1.95/lens360.aspect)
    lens360.position.setFromSphericalCoords(distance,Math.PI/2-tilt,turn)
    lens360.lookAt(0,0,0)
    renderer.render(studio,lens360)
    return
  }
  camera.aspect=innerWidth/innerHeight
  let distance=camera.aspect<1?8:5.7, target=.88
  for(const o of objects){
    const dims=library[o.userData.index].dims
    const h=dims.y*o.scale.x
    const extent=Math.max(h,Math.max(dims.x,dims.z)*o.scale.x/Math.min(1,camera.aspect))
    if(extent>4 && o.position.z+extent*1.52>(camera.aspect<1?9:5.7)){
      distance=Math.max(distance,o.position.z+extent*1.52)
      target=Math.max(target,o.position.y+h*.42)
    }
  }
  camera.position.set(+$('#rail').value/100,1.48+Math.max(0,distance-9)*.105,distance)
  camera.rotation.x=Math.atan2(target-camera.position.y,distance)
  dome.position.copy(camera.position)
  dome.scale.setScalar(Math.max(1,distance/60))
  for(const ridge of ridges)ridge.scale.x=Math.max(1,distance*camera.aspect/60)
  scene.fog.density=Math.min(.018,.36/distance)
  illuminate()
  // Keep the selected object above the mobile sheet, including while dragging.
  const shift=selected&&innerWidth<innerHeight?Math.min(innerHeight*.22,$('section').offsetHeight*.53):0
  if(shift)camera.setViewOffset(innerWidth,innerHeight,0,shift,innerWidth,innerHeight)
  else camera.clearViewOffset()
  ring.visible=!!selected&&!preview
  if(selected){
    const {index,lift}=selected.userData
    const dims=library[index].dims.clone().multiplyScalar(selected.scale.x)
    ring.position.copy(selected.position)
    ring.position.y+=.04-lift
    ring.scale.setScalar(Math.max(dims.x,dims.z)*.46)
    $('#dims').textContent=dims.toArray().map(n=>n.toFixed(2)).join(' × ')+' m · X Y Z'
    const values=[Math.round(selected.rotation.y*180/Math.PI),Math.round(selected.scale.x*100),Math.round(lift*100)]
    document.querySelectorAll('section > label input').forEach((input,i)=>{
      input.value=values[i]
      input.nextElementSibling.textContent=values[i]+['°',' %',' cm'][i]
    })
  }
  renderer.render(scene,camera)
}
function resize(){
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.75))
  renderer.setSize(innerWidth,innerHeight,false)
  render()
}
function place(o,x,z){
  o.position.set(x,height(x,z)+o.userData.lift,z)
}
function spawn(index,x,z,angle=0,scale=1,lift=0,settings){
  const o=library[index].root.clone()
  o.userData={index,lift}
  configure(o,settings)
  o.rotation.y=angle
  o.scale.setScalar(scale)
  place(o,x,z)
  scene.add(o)
  objects.push(o)
  return o
}
function edit(o=null){
  selected=o
  pending=-1
  browse=false
  ui()
}
function ui(){
  document.body.className=mode
  document.documentElement.lang=en?'en':'fr'
  $('nav').hidden=preview
  $('aside').hidden=!browse||preview
  $('section').hidden=!selected||preview
  $('#add').hidden=preview
  $('#light').hidden=preview
  $('#time').hidden=preview
  $('#time').setAttribute('aria-label',words('Heure simulée','Simulated time'))
  $('#hint').hidden=preview||pending<0
  $('#hint').textContent=words('Touchez le sol pour placer','Tap the ground to place')+' · '+title(pending)
  $('h2').textContent=words('Premiers plans','Foreground')
  if(selected) $('strong').textContent=title(selected.userData.index)
  const labels=words(['Rotation','Échelle','Hauteur','Intensité','Température'],['Rotation','Scale','Height','Intensity','Temperature'])
  document.querySelectorAll('label span').forEach((s,i)=>s.textContent=labels[i])
  for(const [id,s] of Object.entries({
    a:words('A · Volet','A · Panel'),b:words('B · Ruban','B · Strip'),c:words('C · Galerie','C · Gallery'),
    lang:words('EN','FR'),add:browse||pending>=0?words('Fermer','Close'):words('+ Objet','+ Object'),
    lightTitle:words('Éclairage','Lighting'),off:words('Éteint','Off'),on:words('Allumé','On'),
    schedule:words('Auto · 19 h – 7 h, heure simulée','Auto · 19:00 – 07:00, simulated time'),
    done:words('Valider','Done'),copy:words('Dupliquer','Duplicate'),remove:words('Supprimer','Delete'),
    reset:words('Réinitialiser','Reset'),light:night?words('Jour','Day'):words('Soir','Dusk'),
    view:preview?words('Éditer','Edit'):words('Aperçu','Preview')
  })) $('#'+id).textContent=s
  for(const id of 'abc') $('#'+id).classList.toggle('active',mode===id)
  $('#items').replaceChildren(...library.map(({img,dims},i)=>{
    const btn=document.createElement('button')
    const light=emitters[library[i].id]?' · ☼':''
    btn.innerHTML='<span>'+title(i)+'<br><small>↕ '+dims.y.toFixed(2)+' m'+light+'</small></span>'
    btn.prepend(img)
    btn.onclick=()=>{turn=.52;tilt=.2;inspect(i)}
    return btn
  }))
  render()
}
for(const id of 'abc') $('#'+id).onclick=()=>{mode=id;selected=null;pending=-1;browse=true;ui()}
$('#lang').onclick=()=>{en=!en;ui()}
$('#add').onclick=()=>{browse=!browse&&pending<0;pending=-1;selected=null;ui()}
$('#view').onclick=()=>{preview=!preview;edit()}
function setTime(){
  const minutes=$('#time').valueAsNumber/60000
  if(!Number.isFinite(minutes))return
  night=minutes<420||minutes>=1140
  const darkness=T.MathUtils.smoothstep(Math.abs(minutes-780),300,420)
  dome.material.uniforms.night.value=darkness
  sun.intensity=2.7-2.48*darkness
  sky.intensity=1.52-1.15*darkness
  sky.color.set(0xdceaff).lerp(new T.Color(0x849aff),darkness)
  scene.fog.color.set(0xffebcc).lerp(new T.Color(0x424967),darkness)
  $('#light').textContent=night?words('Jour','Day'):words('Soir','Dusk')
  render()
}
$('#time').oninput=setTime
$('#light').onclick=()=>{
  $('#time').value=night?'14:00':'22:00'
  setTime()
}
$('#done').onclick=()=>edit()
$('#copy').onclick=()=>{
  const {position:p,userData:d,rotation:r,scale:s}=selected
  const l=lights.get(selected)
  const settings=l&&{mode:l.mode,power:l.power,kelvin:l.kelvin}
  edit(spawn(d.index,p.x+(p.x>0?-1:1),p.z,r.y,s.x,d.lift,settings))
}
$('#remove').onclick=()=>{
  for(const {material} of lights.get(selected)?.materials??[])material.dispose()
  lights.delete(selected)
  scene.remove(selected)
  objects.splice(objects.indexOf(selected),1)
  edit()
}
$('#reset').onclick=()=>{
  const l=lights.get(selected)
  if(l)Object.assign(l,l.defaults)
  selected.rotation.y=0
  selected.scale.setScalar(1)
  selected.userData.lift=0
  place(selected,selected.position.x,selected.position.z)
  render()
}
$('#rail').oninput=render
for(const input of document.querySelectorAll('section > label input')) input.oninput=()=>{
  selected.rotation.y=+$('#yaw').value*Math.PI/180
  selected.scale.setScalar(+$('#size').value/100)
  selected.userData.lift=+$('#lift').value/100
  place(selected,selected.position.x,selected.position.z)
  render()
}
function hit(e){
  ray.setFromCamera(new T.Vector2(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2),camera)
  return ray.intersectObjects(terrain)[0]?.point
}
canvas.onpointerdown=e=>{
  if(preview||drag||e.button!==0)return
  if(model){
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,turn,tilt}
    canvas.setPointerCapture(e.pointerId)
    return
  }
  const p=hit(e)
  if(pending>=0){
    if(p)edit(spawn(pending,p.x,p.z))
    return
  }
  let o=ray.intersectObjects(objects,true)[0]?.object
  while(o&&o.parent!==scene)o=o.parent
  edit(o)
  if(o){
    canvas.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,origin:o.position.clone()}
  }
}
canvas.onpointermove=e=>{
  if(drag?.id!==e.pointerId||(!model&&!selected))return
  if(model){
    turn=drag.turn+(drag.x-e.clientX)*.012
    tilt=T.MathUtils.clamp(drag.tilt+(e.clientY-drag.y)*.009,-1.45,1.45)
    render()
    return
  }
  const point=drag.origin.clone().project(camera)
  const p=hit({clientX:(point.x+1)*innerWidth/2+e.clientX-drag.x,clientY:(1-point.y)*innerHeight/2+e.clientY-drag.y})
  if(p)place(selected,p.x,p.z)
  render()
}
canvas.onlostpointercapture=()=>drag=null
window.onblur=()=>drag=null
window.onkeydown=e=>{if(e.key==='Escape'){if(model)return $('#back').click();preview=false;edit()}}
async function start(){
  const loader=new GLTFLoader()
  renderer.setSize(220,220,false)
  const photo=new T.Scene(), lens=new T.OrthographicCamera(-1,1,1,-1,.01,50)
  photo.add(sky.clone(),sun.clone())
  for(const {id,fr,en,data} of MODELS){
    const {scene:root}=await loader.parseAsync(Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer,'')
    const finished=new Set()
    root.traverse(o=>{
      if(!o.isMesh)return
      o.castShadow=true
      o.receiveShadow=true
      if(!finished.has(o.material))finish.apply(o.material)
      finished.add(o.material)
    })
    const box=new T.Box3().setFromObject(root,true), dims=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3())
    lens.position.copy(center).add(new T.Vector3(4,2.4,8).normalize().multiplyScalar(dims.length()*1.5))
    lens.far=dims.length()*3
    lens.lookAt(center)
    lens.zoom=1.78/Math.max(.9*dims.x+.45*dims.z,dims.y+.15*dims.z)
    lens.updateProjectionMatrix()
    photo.add(root)
    renderer.render(photo,lens)
    const img=new Image()
    img.dataset.id=id
    img.src=canvas.toDataURL()
    photo.remove(root)
    library.push({root,dims,img,id,fr,en})
  }
  const compact=innerWidth<innerHeight
  const index=id=>library.findIndex(item=>item.id===id)
  spawn(index('bivouac'),compact?-.46:-.65,0,.39)
  spawn(index('observateur'),compact?1.25:1.64,.18,.15)
  spawn(index('arbre-mort'),compact?-2.2:-4.7,-8.25)
  window.onresize=resize
  resize()
  ui()
}
start().catch(e=>{$('#hint').textContent=e.message;console.error(e)})
