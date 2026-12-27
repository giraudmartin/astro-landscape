import { usePanelCoach } from './onboarding/coach/useCoachTrigger'
import {lazy,Suspense,useState,useEffect,useRef,useSyncExternalStore,type CSSProperties} from 'react'
import {ConfirmCard} from './ConfirmCard'
import {createPortal} from 'react-dom'
import {useLocale} from './i18n'
import {ChevronLeftIcon,CompactCloseIcon,ShareLinkIcon} from './psIcons'
import {sockets} from './humans/poses.json'
import namibSizes from './namib/sizes.json'
import {humanPoses,type Human,modelGroups,isLocal,isTent,illuminated,minLiftM,type BuiltInId,type ModelId,type Placement} from './foreground'
import {listModels,deleteModel,type LocalModel} from './localModels'
import type {ForegroundStore} from './foregroundStore'
import './foreground.css'
import {ForegroundMapObject} from './ForegroundMapObject'
import {focusPlacement,getForegroundMap,subscribeForegroundMap} from './foregroundMap'
const ModelImport=lazy(()=>import('./ModelImport'))

const thumbs=import.meta.glob<string>('../prototypes/objets/thumbs/{rondane,ringstind,banc,panneau,croix,eolienne,sapin,arbre-mort,cactus,cairn,namib0[1-6]}.webp',{query:'?url',import:'default',eager:true})
const portraits=import.meta.glob<string>('./humans/*.png',{query:'?url',import:'default',eager:true})
const portrait=(pose:Human['pose'])=>portraits['./humans/'+pose+'.png']
const colors=['#c4c5c6','#e5e3de','#34373c','#15171a','#af3935','#d67c35','#395c80']
const thumbnail=(id:ModelId)=>id==='human'?portrait('standing'):thumbs['../prototypes/objets/thumbs/'+(id==='bivouac'?'rondane':id)+'.webp']
const fabrics=['#df6525','#e7b642','#81936b','#467ba6','#b94a48']
const paths={
  move:'M12 2v20M2 12h20M9 5l3-3 3 3M5 9l-3 3 3 3M19 9l3 3-3 3M9 19l3 3 3-3',
  lamp:'M9 18h6M10 21h4M9 15c0-3-4-3-4-7a7 7 0 0 1 14 0c0 4-4 4-4 7Z',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3',
  delete:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  done:'M4 12l5 5L20 6',
  reset:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
}
function EditIcon({name}:{name:keyof typeof paths}){
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>
}
// Full-height bounds in metres, available before loading any mesh.
const heights:Record<Exclude<BuiltInId,keyof typeof namibSizes>,number>={
  human:1.75,bivouac:1.11,ringstind:1.08,sapin:6.71,'arbre-mort':6.81,
  cactus:5.62,cairn:1.36,croix:3.30,panneau:2.47,banc:.93,eolienne:113,
}
function heightOf(id:BuiltInId){
  return id in namibSizes?namibSizes[id as keyof typeof namibSizes].size[1]:heights[id as keyof typeof heights]
}
const fold=(text:string)=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replaceAll('×','x')

function ModelLibrary({store,items,limit,models,remove}:{store:ForegroundStore;items:Placement[];limit:boolean;models:LocalModel[];remove:(model:LocalModel)=>void}){
  const {t,locale}=useLocale()
  const [query,setQuery]=useState('')
  const list=useRef<HTMLDivElement>(null)
  const term=fold(query.trim())
  const format=new Intl.NumberFormat(locale,{minimumFractionDigits:2,maximumFractionDigits:2})
  const personal=(id:ModelId)=>models.find(m=>m.id===id)
  const measure=(item:Placement)=>{
    const height=isLocal(item.model)?personal(item.model)?.height:heightOf(item.model)
    return height?format.format(height*item.scale)+' m':'—'
  }
  const titleOf=(id:ModelId)=>isLocal(id)?personal(id)?.name??t('imports.missing'):t(`objects.${id}`)
  const matches=(id:ModelId,section:string)=>fold(titleOf(id)+' '+section).includes(term)
  const mine=models.filter(m=>matches(m.id,t('imports.mine')))
  const groups=modelGroups.map(group=>{
    const title=t(`objects.${group.name}`)
    return {title,models:group.models.filter(id=>matches(id,title))}
  }).filter(group=>group.models.length)
  const placed=items.map((item,index)=>({item,index})).filter(({item})=>matches(item.model,t('objects.placed')))
  return <>
    <div className="fg-search">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>
      </svg>
      <input type="search" aria-label={t('objects.search')} placeholder={t('objects.search')}
        value={query} onChange={e=>{setQuery(e.target.value);list.current?.scrollTo(0,0)}}/>
    </div>
    {limit&&<small>{t('objects.limit')}</small>}
    <div className="fg-results" ref={list}>
      {placed.length>0&&<section className="fg-placed">
        <h3>{t('objects.placed')}</h3>
        {placed.map(({item,index})=><button key={item.id} onClick={()=>store.select(item.id)}>
          <span className="fg-index">{String(index+1).padStart(2,'0')}</span>
          <span>{titleOf(item.model)}</span>
          <span className="fg-measure">{measure(item)}</span>
          <span aria-hidden="true">›</span>
        </button>)}
      </section>}
      {mine.length>0&&<section className="fg-mine">
        <h3>{t('imports.mine')}</h3>
        {mine.map(model=><div key={model.id}>
          <button disabled={limit} data-object={model.id}
            onClick={()=>store.update({panel:null,pending:model.id,selected:null,error:null})}>
            <img src={model.thumbnail} alt=""/><span>{model.name}</span>
            <span className="fg-measure">{format.format(model.height)} m</span>
          </button>
          <button className="fg-remove" onClick={()=>remove(model)} aria-label={t('imports.remove',{name:model.name})}><EditIcon name="delete"/></button>
        </div>)}
      </section>}
      <div className="fg-grid">
        {groups.map(({title,models},index)=><section key={title}>
          <h3>{title}{index===0&&<span>{t('objects.height')}</span>}</h3>
          {models.map(id=><button key={id} disabled={limit} data-object={id}
            onClick={()=>store.update({panel:null,pending:id,selected:null,error:null})}>
            <img src={thumbnail(id)} alt=""/>
            <span>{t(`objects.${id}`)}</span>
            <span className="fg-measure">{format.format(heightOf(id))} m</span>
            <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><path d="M7 1v12M1 7h12"/></svg>
          </button>)}
        </section>)}
      </div>
      {!placed.length&&!groups.length&&!mine.length&&<small role="status">{t('objects.noResults')}</small>}
    </div>
  </>
}

function Cube({size=24,strokeWidth=2}={}){
  return <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"
    className="lucide lucide-box preview-icon" aria-hidden="true">
    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/>
    <path d="m3.3 7 8.7 5 8.7-5"/>
    <path d="M12 22V12"/>
  </svg>
}
export function ForegroundTools({store,phone,onPolar,share,onOpen,disabled}:{
  store:ForegroundStore;phone:boolean;onPolar?:()=>void;share:()=>void;onOpen:()=>void;disabled:boolean
}){
  const {t,locale}=useLocale()
  const {panel,items,selected,pending,sizes,error}=useSyncExternalStore(store.subscribe,store.read)
  const map=useSyncExternalStore(subscribeForegroundMap,getForegroundMap)
  const [models,setModels]=useState<LocalModel[]>([])
  const [unavailable,setUnavailable]=useState(false)
  const personal=(id:ModelId)=>models.find(m=>m.id===id)
  const titleOf=(id:ModelId)=>isLocal(id)?personal(id)?.name??t('imports.missing'):t(`objects.${id}`)
  const browsing=panel==='library'
  usePanelCoach('foreground', browsing)
  useEffect(()=>{
    let active=true
    const refresh=()=>listModels().then(rows=>{
      if(active){setModels(rows);setUnavailable(false)}
    }).catch(()=>{if(active)setUnavailable(true)})
    void refresh()
    window.addEventListener('focus',refresh)
    return ()=>{active=false;window.removeEventListener('focus',refresh)}
  },[browsing])
  const [deleting,setDeleting]=useState<LocalModel|null>(null)
  const returnFocus=useRef<HTMLElement|null>(null)
  useEffect(()=>{
    if(!browsing||disabled)setDeleting(null)
  },[browsing,disabled])
  function cancelRemoval(){
    setDeleting(null)
    returnFocus.current?.focus()
  }
  async function removeModel(model:LocalModel){
    setDeleting(null)
    sheet.current?.querySelector<HTMLInputElement>('.fg-search input')?.focus()
    try{
      await deleteModel(model.id)
      setModels(rows=>rows.filter(m=>m.id!==model.id))
      const state=store.read()
      store.update({items:state.items.filter(i=>i.model!==model.id)})
    }catch{setUnavailable(true)}
  }
  const trigger=useRef<HTMLButtonElement>(null)
  const sheet=useRef<HTMLDivElement>(null)
  const item=items.find(x=>x.id===selected)
  const open=!!(panel||item||pending||error)
  const limit=items.length>=(phone?8:24)
  const close=store.close
  useEffect(()=>{
    if(disabled&&open)close()
  },[disabled,open,close])
  useEffect(()=>{
    if(!open||disabled||deleting)return
    function outside(e:PointerEvent){
      if(!(e.target instanceof Element)||e.target.closest('.coach-card')||sheet.current?.contains(e.target)||trigger.current?.contains(e.target))return
      if(!panel&&e.target.closest('.immersive__canvas'))return
      if(item&&!panel&&!pending&&e.target.closest('.map-host.is-docked,.immersive__map-dock-btn'))return
      close()
    }
    function key(e:KeyboardEvent){
      if(e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
      if(document.querySelector('dialog[open],[aria-modal="true"]'))return
      if(e.key==='Escape'){e.stopPropagation();close();trigger.current?.focus();return}
      if(!item||panel||pending||e.repeat)return
      const target=e.target
      if(target instanceof HTMLElement){
        if(target.isContentEditable||target.closest('textarea,select,[role="textbox"],input:not([type="range"])'))return
        if(target.closest('button,a,input')&&!sheet.current?.contains(target))return
        if(e.key==='Enter'&&target.closest('button,a'))return
      }
      if(e.key==='Delete')store.remove(item.id)
      else if(e.key.toLowerCase()==='d'&&!limit)store.update({pending:item.model,error:null})
      else if(e.key==='Enter')close()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    document.addEventListener('pointerdown',outside,true)
    document.addEventListener('keydown',key,true)
    return ()=>{
      document.removeEventListener('pointerdown',outside,true)
      document.removeEventListener('keydown',key,true)
    }
  },[open,panel,close,disabled,item,pending,limit,store,deleting])
  const title=t('objects.more')
  const library=()=>store.update({panel:'library',pending:null,selected:null,error:null})
  const dismiss=<button type="button" className="fg-close" aria-label={t('common.close')} onClick={close}><CompactCloseIcon/></button>
  const h=item?.human
  const size=h?sockets[h.pose].size:item&&sizes[item.model]
  const editHuman=(patch:Partial<Human>)=>{
    if(item&&h)store.edit(item.id,{human:{...h,...patch}})
  }
  const customFabric=item?.fabric&&!fabrics.includes(item.fabric)?item.fabric:undefined
  const slider=(key:'yaw'|'scale'|'lift'|'power'|'kelvin'|'stature'|'tilt'|'beam',min:number,max:number,step:number,unit:string)=>{
    if(!item)return null
    const factor=key==='scale'||key==='lift'?100:1
    const value=key==='stature'?Math.round(item.scale*175):key==='tilt'||key==='beam'?h![key]:Math.round(item[key]*factor)
    const display=key==='stature'?(value/100).toLocaleString(locale,{minimumFractionDigits:2})+' m':value+unit
    return <label className="fg-slider"><span>{t(`objects.${key}`)}</span>
      <input type="range" min={min} max={max} step={step} value={value}
        className={key==='kelvin'?'fg-temperature':undefined}
        style={{'--progress':100*(value-min)/(max-min)+'%'} as CSSProperties}
        aria-valuetext={display}
        onChange={e=>{
          const next=Number(e.target.value)
          if(key==='tilt'||key==='beam')editHuman({[key]:next})
          else if(key==='stature')store.edit(item.id,{scale:next/175})
          else store.edit(item.id,{[key]:next/factor})
        }}/>
      <output>{display}</output></label>
  }
  if(disabled)return null
  const overlay=(node:React.ReactNode)=>phone&&(panel==='library'||panel==='import'||item)&&!pending
    ?createPortal(node,document.body):node
  return <>
    {map&&createPortal(<div className="fg-map-layer" inert={!!panel||!!pending}>
      {items.map(i=>isLocal(i.model)&&sizes[i.model]?
        <ForegroundMapObject key={i.id} map={map} item={i} size={sizes[i.model]!}
          store={store} selected={i.id===selected} title={titleOf(i.model)}/>:null)}
    </div>,map.getContainer())}
    <button ref={trigger} type="button" className={'celestial-dock__toggle fg-toggle'+(open?' is-active':'')}
      aria-label={title} aria-expanded={open} title={title} onClick={()=>{
        if(open)return close()
        // Keep the framing rail open until a desktop tool is chosen.
        if(phone)onOpen()
        store.update({panel:'more'})
      }}>
      <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <g transform="translate(2 2) scale(0.8)">
          {[4,10,16].map(y=><circle key={y} cx="10" cy={y} r="1.6"/>)}
        </g>
      </svg>
    </button>
    {open&&overlay(<div ref={sheet} data-tour-anchor={browsing ? "foreground" : undefined} className={'fg-sheet '+(phone?'phone ':'')+(panel??(pending?'placing':'editing'))}
      role="group" aria-label={panel==='more'?title:t('objects.title')}>
      {panel==='more'?<>
        <button onClick={()=>{if(!phone)onOpen();library()}}><Cube size={20} strokeWidth={1.5}/>{t('objects.title')}</button>
        <button disabled={!onPolar} onClick={()=>{close();if(!phone)onOpen();trigger.current?.focus();onPolar?.()}}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <circle cx="12" cy="12" r="8"/><path d="M12 1v6m0 10v6M1 12h6m10 0h6"/>
            <circle cx="15" cy="9" r="1.4" fill="currentColor"/>
          </svg>{t('polar.title')}
        </button>
        <button onClick={()=>{close();share()}}><ShareLinkIcon size={20}/>{t('immersive.share.shareView')}</button>
      </>:panel==='library'?<>
        <header><b>{t('objects.foreground')}</b>
          <button className="fg-add" onClick={()=>store.update({panel:'import'})}><span aria-hidden="true">＋</span>{t('imports.add')}</button>{dismiss}</header>
        {unavailable&&<small role="alert">{t('imports.storage')}</small>}
        <ModelLibrary store={store} items={items} limit={limit} models={models} remove={model=>{
          returnFocus.current=document.activeElement as HTMLElement
          setDeleting(model)
        }}/>
        {deleting&&createPortal(<ConfirmCard focusCancel
          title={t('imports.deleteTitle')} message={t('imports.confirm',{name:deleting.name})}
          onClose={cancelRemoval} onConfirm={()=>void removeModel(deleting)}/>,document.body)}
      </>:panel==='import'?<>
        <header><button aria-label={t('objects.title')} onClick={library}><ChevronLeftIcon/></button><b>{t('imports.add')}</b>{dismiss}</header>
        <Suspense fallback={<small>…</small>}><ModelImport saved={model=>{
          setModels(rows=>[model,...rows.filter(m=>m.id!==model.id)])
          if(store.read().panel==='import')library()
        }}/></Suspense>
      </>:pending?<header><b role="status">{t(error==='ground'?'objects.ground':'objects.place')} · {titleOf(pending)}</b>{dismiss}</header>
      :item?<>
        <header>
          <button aria-label={t('objects.title')} title={t('objects.title')} onClick={library}>
            <ChevronLeftIcon size={16}/>{isLocal(item.model)&&!personal(item.model)?<Cube/>:<img src={h?portrait(h.pose):personal(item.model)?.thumbnail??thumbnail(item.model)} alt=""/>}
          </button>
          <div><b>{titleOf(item.model)}</b>
            {error==='failed'?<small role="alert">{t('objects.failed')}</small>:size?
              <small title="X × Y × Z">{size.map(n=>(n*item.scale).toFixed(2)).join(' × ')} m<span className="u-sr-only"> X Y Z</span></small>:<small>…</small>}
          </div>{dismiss}
        </header>
        <div className="fg-controls" key={item.id}>
        {map&&size&&isLocal(item.model)?
          <button type="button" className="fg-focus-map" onClick={()=>focusPlacement(map,item,size)}>
            <EditIcon name="move"/>{t('objects.focusMap')}
          </button>:<small className="fg-drag"><EditIcon name="move"/>{t('objects.drag')}</small>}
        {h&&<div className="fg-poses" role="group" aria-label={t('objects.pose')}>
          {humanPoses.map(pose=><button key={pose} aria-pressed={h.pose===pose} onClick={()=>editHuman({pose})}>
            <img src={portrait(pose)} alt=""/>{t(`objects.${pose}`)}
          </button>)}
        </div>}
        {slider('yaw',-180,180,1,'°')}
        {h?slider('stature',100,240,1,' m'):slider('scale',20,300,1,' %')}
        {h?.pose==='sitting'&&<div className="fg-light">
          <span>{t('objects.anchor')}</span>
          <div className="fg-row">{(['feet','seat'] as const).map(anchor=>
            <button key={anchor} aria-pressed={h.anchor===anchor} onClick={()=>editHuman({anchor})}>{t(`objects.${anchor}`)}</button>)}</div>
        </div>}
        {slider('lift',minLiftM(item.model)*100,1000,1,' cm')}
        {h&&<>
          <div className="fg-fabric">
            <span>{t('objects.bodyColor')}</span>
            {colors.map(color=><button key={color} aria-label={t('objects.bodyColor')+' '+color}
              className="fg-swatch" aria-pressed={h.color===color} onClick={()=>editHuman({color})}>
              <span style={{background:color}}/>
            </button>)}
            <label className="fg-custom" title={t('objects.customColor')}>
              <input type="color" aria-label={t('objects.customColor')} value={h.color}
                onChange={e=>editHuman({color:e.target.value})}/>
              <span className={colors.includes(h.color)?undefined:'is-custom'} style={{backgroundColor:colors.includes(h.color)?undefined:h.color}}/>
            </label>
          </div>
          <div className="fg-light">
            <span><EditIcon name="lamp"/>{t('objects.headlamp')}</span>
            <div className="fg-row" role="group" aria-label={t('objects.headlamp')}>{(['off','white','red'] as const).map(lamp=>
              <button key={lamp} aria-pressed={h.lamp===lamp} onClick={()=>editHuman({lamp})}>{t(`objects.${lamp}`)}</button>)}</div>
          </div>
          {h.lamp!=='off'&&<>
            {slider('power',0,200,1,' %')}
            {slider('tilt',-80,60,1,'°')}
            {slider('beam',5,75,1,'°')}
          </>}
        </>}
        {(illuminated.has(item.model)||personal(item.model)?.luminous)&&<>
          <div className="fg-light">
            <span><EditIcon name="lamp"/>{t('objects.lighting')}</span>
            <div className="fg-row" role="group" aria-label={t('objects.lighting')}>{(['off','on','auto'] as const).map(light=>
              <button key={light} aria-pressed={light===item.light} onClick={()=>store.edit(item.id,{light})}>{t(`objects.${light}`)}</button>)}</div>
          </div>
          {slider('power',0,200,1,' %')}
          {slider('kelvin',1800,9000,100,' K')}
          {isTent(item.model)&&<div className="fg-fabric">
            <span>{t('objects.fabric')}</span>
            {fabrics.map(color=><button key={color} aria-label={t('objects.fabric')+' '+color}
              className="fg-swatch" aria-pressed={item.fabric===color} onClick={()=>store.edit(item.id,{fabric:color})}>
              <span style={{background:color}}/>
            </button>)}
            <label className="fg-custom" title={t('objects.customColor')}>
              <input type="color" aria-label={t('objects.customColor')} value={item.fabric??(item.model==='bivouac'?'#345481':'#375261')}
                onChange={e=>store.edit(item.id,{fabric:e.target.value})}/>
              <span className={customFabric?'is-custom':undefined} style={{backgroundColor:customFabric}}/>
            </label>
            <button className="fg-reset" title={t('objects.original')} aria-label={t('objects.original')} disabled={!item.fabric}
              onClick={()=>store.edit(item.id,{fabric:undefined})}><EditIcon name="reset"/></button>
          </div>}
        </>}
        </div>
        <div className="fg-row fg-actions">
          <button aria-keyshortcuts="D" title={t('objects.copy')+' (D)'} disabled={limit}
            onClick={()=>store.update({pending:item.model,error:null})}><EditIcon name="copy"/>{t('objects.copy')}</button>
          <button aria-keyshortcuts="Delete" title={t('objects.delete')+' ('+t('objects.deleteKey')+')'}
            className="fg-delete" aria-label={t('objects.delete')} onClick={()=>store.remove(item.id)}><EditIcon name="delete"/></button>
          <button aria-keyshortcuts="Enter" title={t('objects.done')+' ('+t('objects.enterKey')+')'}
            className="fg-done" onClick={close}><EditIcon name="done"/>{t('objects.done')}</button>
        </div>
      </>:<header><b>{t('objects.failed')}</b>{dismiss}</header>}
    </div>)}
  </>
}
