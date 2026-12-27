import * as T from 'three'
import {loadHumans,type HumanAssets,type Person} from './humans/model'
import {sockets} from './humans/poses.json'
import {headlamps,type Lamp} from './humans/headlamps'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {isTree,loadTree,placeTree,treeSize} from './namibTrees'
import {selectionOutline} from './selectionOutline'
import {foregroundShadow} from './foregroundShadow'
import {groundLighting} from './foregroundLighting'
import {createSurfaceFinish} from './foregroundFinish'
import {attachStelProjector} from './stelProjector'
import {landscapeOffset,pickLandscape,type GroundPoint} from './landscapeTarget'
import {loadTent,tentFabric} from './tents'
import {loadLocal,releaseModel as release} from './glbImport'
import {capturePlan} from './foregroundPlan'
import {emission,isLocal,isTent,illuminated,type ModelId,type Placement} from './foreground'
import type {ForegroundStore} from './foregroundStore'
import {updateTerrainFocus, type FocusPass} from './terrainFocus'

const models=import.meta.glob<string>('../prototypes/objets/models/{banc,panneau,croix,eolienne,sapin,arbre-mort,cactus,cairn}.glb',{query:'?url',import:'default',eager:true})
type Instance={person?:Person;dyes:ReturnType<typeof tentFabric>[];tree:ReturnType<typeof placeTree>;root:T.Group;model:ModelId;materials:T.MeshStandardMaterial[]}
type Ground=(east:number,north:number)=>number

function temperature(k:number){
  const stops=[[1800,0xff790e],[2700,0xffaa56],[4000,0xffd1a3],[6500,0xfffefa],[9000,0xc9dcff]]
  const i=Math.max(1,stops.findIndex(([v])=>v>=k))
  const [a,c]=stops[i-1], [b,d]=stops[i]
  return new T.Color(c).lerp(new T.Color(d),(k-a)/(b-a))
}
function emissive(model:ModelId,m:T.MeshStandardMaterial){
  if(isLocal(model))return m instanceof T.MeshStandardMaterial&&m.emissive.getHex()!==0
  return illuminated.has(model)&&(isTent(model)?['main','inside','opacity'].includes(m.name):m.name==='red')
}

export function createForegroundScene(store:ForegroundStore,scene:T.Scene,renderer:T.WebGLRenderer,compact:boolean,host:HTMLElement,
  camera:T.PerspectiveCamera,rayAt:(x:number,y:number)=>T.Vector3|null,
  screenAt:(point:T.Vector3)=>{x:number;y:number}|null,
  siteAt:(x:number,z:number)=>GroundPoint,getGround:()=>Ground|null,blocked:()=>boolean){
  const assets=new Map<ModelId,T.Group>()
  const pending=new Set<ModelId>()
  const failed=new Set<ModelId>()
  const instances=new Map<string,Instance>()
  const group=new T.Group()
  group.name='foreground'
  const moon=new T.DirectionalLight(0xbad2ff,0)
  const ray=new T.Raycaster()
  let disposed=false
  let drag:{pointer:number;id:string;dx:number;dy:number}|null=null
  const finish=createSurfaceFinish()
  const lighting=groundLighting()
  const shadow=foregroundShadow(renderer,compact)
  const outline=selectionOutline(renderer,host)
  let humans:HumanAssets|undefined
  let lights:ReturnType<typeof headlamps>|undefined
  const lamps:Lamp[]=[]
  const top=new T.Vector3()
  function releaseAsset(key:ModelId,asset:T.Group){
    if(key==='human'){
      humans?.dispose()
      humans=undefined
      lights?.dispose()
      lights=undefined
    }
    release(asset)
  }

  async function getAsset(model:ModelId){
    if(model==='human'){
      humans=await loadHumans()
      return new T.Group()
    }
    if(isLocal(model))return loadLocal(model)
    if(isTree(model))return loadTree(model)
    if(isTent(model))return loadTent(model)
    return (await new GLTFLoader().loadAsync(models['../prototypes/objets/models/'+model+'.glb'])).scene
  }
  async function load(model:ModelId){
    pending.add(model)
    try{
      const root=await getAsset(model)
      if(disposed||!store.read().items.some(x=>x.model===model)){releaseAsset(model,root);return}
      const size=model==='human'?[.5,1.75,.34]:isTree(model)?treeSize(model):new T.Box3().setFromObject(root,true).getSize(new T.Vector3()).toArray()
      if(isLocal(model)&&size[0]>0&&size[2]>0){
        try{store.plans.set(model,capturePlan(renderer,root,size))}
        catch(error){console.warn('Map preview unavailable',error)}
      }
      root.traverse(o=>{
        if(!(o instanceof T.Mesh))return
        o.frustumCulled=false
        if(!emissive(model,o.material)){
          if(!isLocal(model)&&!o.material.userData.stelProjector)finish.apply(o.material)
          attachStelProjector(o.material,{terrainSafe:true})
        }
      })
      assets.set(model,root)
      store.update({sizes:{...store.read().sizes,[model]:size}})
    }catch{
      if(!disposed){
        failed.add(model)
        if(store.read().items.find(i=>i.id===store.read().selected)?.model===model)store.update({error:'failed'})
      }
    }finally{
      pending.delete(model)
    }
  }

  function instantiate(item:Placement,asset:T.Group){
    const root=asset.clone()
    const person=item.human?humans?.create(root,item.human):undefined
    const tree=isTree(item.model)?placeTree(asset,root,item.model):undefined
    const dyes:ReturnType<typeof tentFabric>[]= []
    const materials:T.MeshStandardMaterial[]=[]
    root.traverse(o=>{
      if(!(o instanceof T.Mesh))return
      o.userData.placement=item.id
      if(emissive(item.model,o.material)){
        const mat:T.MeshStandardMaterial=o.material.clone()
        if(isTent(item.model)){
          mat.metalness=0
          mat.roughness=.95
          dyes.push(tentFabric(mat,item.model))
        }else if(isLocal(item.model)){
          mat.userData.originalLight=mat.emissive.clone().multiplyScalar(mat.emissiveIntensity)
        }else finish.apply(mat)
        attachStelProjector(mat,{terrainSafe:true})
        o.material=mat
        materials.push(mat)
      }
    })
    group.add(root)
    shadow.track(root)
    const instance={person,dyes,tree,root,model:item.model,materials}
    instances.set(item.id,instance)
    return instance
  }
  function remove(id:string,instance:Instance){
    shadow.forget(instance.root)
    instance.tree?.dispose()
    instance.person?.dispose()
    group.remove(instance.root)
    for(const mat of instance.materials)mat.dispose()
    instances.delete(id)
  }
  function update(origin:GroundPoint,ground:Ground|null,alt:number,moonDir:T.Vector3,strength:number,terrain:T.Material[],sun:T.Vector3,brightness:number,
    haze:number,landscape:{mesh:T.Mesh;farMesh:T.Group|null}|null,buildings?:T.Group){
    const {items}=store.read()
    if(items.length&&!group.parent)scene.add(group,moon)
    if(!items.length&&group.parent)scene.remove(group,moon)
    for(const [id,entry] of instances){
      if(!items.some(x=>x.id===id&&x.model===entry.model))remove(id,entry)
    }
    for(const [key,asset] of assets){
      if(!items.some(x=>x.model===key)){releaseAsset(key,asset);assets.delete(key);store.plans.delete(key)}
    }
    for(const key of failed)if(!items.some(x=>x.model===key))failed.delete(key)
    lighting.begin(terrain,items.length>0&&!!ground,sun)
    if(!items.length){finish.dispose();return}
    group.visible=!!ground
    lamps.length=0
    moon.position.copy(moonDir)
    moon.intensity=.33*strength*T.MathUtils.smoothstep(moonDir.y,0,.4)*(1-T.MathUtils.smoothstep(alt,-12,-3))
    for(const item of items){
      const asset=assets.get(item.model)
      if(!asset){
        if(!pending.has(item.model)&&!failed.has(item.model))void load(item.model)
        continue
      }
      const {root,materials,tree,dyes,person}=instances.get(item.id)??instantiate(item,asset)
      if(!ground)continue
      const {east,north}=landscapeOffset(origin,item)
      const y=ground(east,north)
      root.visible=Number.isFinite(y)
      if(!root.visible)continue
      root.position.set(east,y+item.lift,-north)
      const yaw=item.yaw*Math.PI/180
      root.rotation.set(0,yaw,0)
      if(tree?.update(camera.position,yaw))shadow.invalidate()
      root.scale.setScalar(item.scale)
      // Exposure adapts to daylight, reducing the apparent brightness of lamps.
      const level=emission(item,alt)*(1-.94*T.MathUtils.smoothstep(alt,-3,15))
      const dims=item.human?sockets[item.human.pose].size:store.read().sizes[item.model]!
      if(person&&item.human){
        const base=screenAt(root.position)
        top.copy(root.position).y+=1.75*item.scale
        const tip=screenAt(top)
        const pixels=base&&tip?Math.hypot(base.x-tip.x,base.y-tip.y):
          host.clientHeight*item.scale*1.75/Math.max(.01,root.position.distanceTo(camera.position))
        const power=item.power/100*(1-.96*T.MathUtils.smoothstep(alt,-4,12))
        if(person.update(item.human,pixels,power,ground))shadow.invalidate()
        if(item.human.lamp!=='off'&&power>0)lamps.push({source:person.bulb,power,angle:item.human.beam,red:item.human.lamp==='red'})
      }
      const radius=Math.min(7,Math.max(dims[0],dims[2])*.63)*item.scale
      const color=temperature(item.kelvin)
      lighting.add(item,root.position,radius,dims[1]*item.scale,
        isTent(item.model)&&materials.length?level:0,color)
      if(materials.length){
        for(const dye of dyes)dye(item.fabric)
        for(const m of materials){
          m.emissive.copy(color)
          if(isLocal(item.model))m.emissive.multiply(m.userData.originalLight)
          else if(m.name==='red')m.emissive.multiply(new T.Color(0xff3624))
          m.emissiveIntensity=level
        }
      }
    }
    if(lamps.length)lights??=headlamps(renderer,scene,compact)
    lights?.update(lamps,group,terrain,camera,haze,landscape,buildings)
    if(ground&&terrain.some(m=>!m.userData.isFlatTerrain)){
      group.updateMatrixWorld(true)
      lighting.shadow(shadow.render(sun,brightness))
    }
  }

  // Intersect the live DEM height field, including terrain refinements and the flat mode.
  function hit(x:number,y:number){
    const dir=rayAt(x,y),ground=getGround()
    if(!dir||!ground)return null
    ray.set(camera.position,dir)
    return pickLandscape(camera.position,dir,ground,3000)
  }
  function down(e:PointerEvent){
    const state=store.read()
    if(blocked()||!e.isPrimary||e.button!==0||(!state.pending&&!instances.size))return
    const point=hit(e.clientX,e.clientY)
    if(state.pending){
      e.stopImmediatePropagation()
      // The editor can appear under a fingertip before the tap ends.
      // Keep that gesture on the canvas and suppress compatibility mouse events.
      e.preventDefault()
      host.setPointerCapture(e.pointerId)
      if(point)store.add(siteAt(point.x,point.z))
      else store.update({error:'ground'})
      return
    }
    if(!getGround()||!rayAt(e.clientX,e.clientY))return
    ray.far=point?point.distanceTo(camera.position)+.02:3000
    const object=ray.intersectObjects(group.children,true)[0]?.object
    if(!object){
      if(state.selected)store.close()
      return
    }
    const id=object.userData.placement
    const root=instances.get(id)?.root
    if(!root)return
    e.stopImmediatePropagation()
    e.preventDefault()
    host.setPointerCapture(e.pointerId)
    store.select(id)
    const base=root.position.clone()
    base.y=getGround()!(base.x,-base.z)
    const anchor=screenAt(base)
    if(anchor)drag={pointer:e.pointerId,id,dx:anchor.x-e.clientX,dy:anchor.y-e.clientY}
  }
  function move(e:PointerEvent){
    if(drag?.pointer!==e.pointerId||blocked())return
    e.stopImmediatePropagation()
    const p=hit(e.clientX+drag.dx,e.clientY+drag.dy)
    if(p)store.edit(drag.id,siteAt(p.x,p.z))
  }
  function up(e:PointerEvent){
    if(drag?.pointer===e.pointerId)drag=null
  }
  const events={pointerdown:down,pointermove:move,pointerup:up,pointercancel:up,lostpointercapture:up}
  for(const [name,fn] of Object.entries(events))host.addEventListener(name,fn as EventListener,true)
  return {
    update,
    drawSelection(now:number){
      const id=store.read().selected
      return outline.draw(group.visible&&id?instances.get(id)?.root:undefined,camera,now)
    },
    focus(pass:FocusPass|null){
      group.traverse(o=>{if(o instanceof T.Mesh)updateTerrainFocus(o.material,pass)})
    },
    distance(origin:T.Vector3,dir:T.Vector3){
      if(!group.visible||!instances.size)return
      ray.set(origin,dir)
      ray.far=3000
      return ray.intersectObjects(group.children,true)[0]?.point
    },
    dispose(){
      disposed=true
      for(const [name,fn] of Object.entries(events))host.removeEventListener(name,fn as EventListener,true)
      for(const [id,entry] of instances)remove(id,entry)
      scene.remove(group,moon)
      lighting.clear()
      outline.dispose()
      shadow.dispose()
      finish.dispose()
      moon.dispose()
      assets.forEach((asset,key)=>releaseAsset(key,asset))
    }
  }
}
