import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import * as T from 'three'
import { createSkyBodies } from '../skyBodies'
import { moonVisibility } from '../celestialGlare'
import { createAstroSkyDome, updateAstroSkyDome, sunDirectionFromAltAz } from '../skyDome'
import { sampleMoonSkyAt, type SkySample } from '../skySamples'
import { solarEclipse } from '../solarEclipse'
import { lunarShadowAt } from '../lunarEclipse'
import { setStageProjection } from '../stelProjector'
import { onRenderRequest } from '../renderInvalidation'
import { adjust, clamp, distance, elongation, freeSample, type Geometry } from './geometry'
import './style.css'

const paris = { lat: 48.8566, lon: 2.3522, elevationM: 35 }
const initial = { moon: 32, sun: -3, angle: 139, km: 384400, right: false }
const scenarios: Record<string, Partial<Geometry>> = {
  'Gibbeuse au crépuscule': initial,
  'Fin croissant de jour': { moon: 38, sun: 24, angle: 26, right: true },
  'Quartier à l’horizon': { moon: 1.2, sun: 19, angle: 90, right: true },
  'Lumière cendrée': { moon: 15, sun: -14, angle: 34, right: true },
  'Pleine Lune basse': { moon: 2, sun: -2, angle: 180 },
  'Pleine Lune de nuit': { moon: 52, sun: -52, angle: 180 },
  'Nouvelle Lune': { moon: 24, sun: 24, angle: 5 },
}
const dates: Record<string, [string,number,number]> = {
  'Paris · quartier de jour': ['2026-01-26T14:30:00Z',48.8566,2.3522],
  'Zafra · éclipse partielle': ['2026-08-12T17:59:29Z',40.69,-1.708],
  'Zafra · dernier croissant': ['2026-08-12T18:29:48Z',40.69,-1.708],
  'Dallas · totalité solaire': ['2024-04-08T18:42:37Z',32.78,-96.8],
  'Albuquerque · éclipse annulaire': ['2023-10-14T16:36:54Z',35.08,-106.65],
  'Los Angeles · éclipse lunaire': ['2025-03-14T06:59:00Z',34.05,-118.25],
}
const period = (sun: number) => sun >= 0 ? 'Jour' : sun >= -6 ? 'Crépuscule civil' :
  sun >= -12 ? 'Crépuscule nautique' : sun >= -18 ? 'Crépuscule astro.' : 'Nuit'
const num = (n: number, precision = 1) => Number(n.toFixed(precision)).toLocaleString('fr-FR',{maximumFractionDigits:precision})
type Frame = typeof paris & { utcMs: number; sample: SkySample; manual: boolean; focal: number; inspectMoon?: boolean;
  roll: number; atmosphere: number; background: string; moonGlare: boolean; sunGlare: boolean }

function mountSky(host: HTMLDivElement, ready: (msg: string) => void) {
  setStageProjection('rectilinear')
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.autoClear = false
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
  host.append(renderer.domElement)
  const camera = new T.PerspectiveCamera(1,1,.1,450000)
  const sky = createAstroSkyDome(renderer), bodies = createSkyBodies()
  let current: Frame, raf = 0
  function draw() {
    raf = 0
    if (!current) return
    const { sample: s, manual, focal, roll, atmosphere, background, ...input } = current
    const moon = sunDirectionFromAltAz(s.altitudeApparentDeg, s.azimuthDeg)
    const sun = sunDirectionFromAltAz(s.sunAltitudeDeg, s.sunAzimuthDeg)
    camera.fov = 360 / Math.PI * Math.atan(18 / (focal * Math.max(1,camera.aspect)))
    camera.updateProjectionMatrix()
    camera.lookAt(moon)
    camera.rotateZ(T.MathUtils.degToRad(roll))
    camera.updateMatrixWorld()
    const { light } = solarEclipse(s)
    updateAstroSkyDome(sky,{ sunAltitudeDeg:s.sunAltitudeDeg, sunDirection:sun,
      eyeElevationMslM:input.elevationM, atmosphereAmount:atmosphere, moonDirection:moon,
      solarLight:light, umbra:s.umbra })
    // Expose for the lunar surface. The immersive sky defaults to a
    // dark-adapted observer, much brighter than a short lunar exposure.
    const daylight = T.MathUtils.smoothstep(s.sunAltitudeDeg, -14, 1)
    sky.material.uniforms.uExposure.value *= .024 + .51 * daylight
    bodies.update({ ...input, camera, showTrajectories:false, manualSky:manual?s:undefined })
    renderer.setClearColor(input.inspectMoon ? '#080c14' : background || '#080c14')
    renderer.clear()
    if (!background && !input.inspectMoon) renderer.render(sky.mesh,camera)
    renderer.render(bodies.root,camera)
    ready(s.altitudeApparentDeg < -.75 ? 'Lune sous l’horizon' :
      !bodies.root.getObjectByName('immersiveMoonGlobe') ? 'Chargement du relief NASA…' :
      !input.inspectMoon && light === 1 && !moonVisibility(s.separationDeg, light, s.sunAltitudeDeg) ? 'Lune invisible près du Soleil' : '')
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(draw) }
  const unsubscribe = onRenderRequest(schedule)
  const resize = new ResizeObserver(() => {
    const w=host.clientWidth, h=host.clientHeight
    if (!w || !h) return
    renderer.setSize(w,h,false)
    camera.aspect=w/h
    schedule()
  })
  resize.observe(host)
  return {
    show(frame:Frame){ current=frame; schedule() },
    close(){ unsubscribe(); resize.disconnect(); cancelAnimationFrame(raf); bodies.dispose(); renderer.dispose(); renderer.domElement.remove() },
  }
}

function Slider({label,value,min,max,step=1,unit='°',set,log=false,display}:{
  label:string;value:number;min:number;max:number;step?:number;unit?:string;set:(v:number)=>void;log?:boolean;display?:string
}) {
  const pos = log ? Math.log(value/min)/Math.log(max/min) : (value-min)/(max-min)
  return <label className="slider"><span>{label}</span>
    <output>{display ?? num(value,step<.1?3:step<1?1:0)+' '+unit}</output>
    <input type="range" min={log?0:min} max={log?1:max} step={log?.001:step} value={log?pos:value}
      aria-label={label} aria-valuetext={value+' '+unit} style={{'--p':pos*100+'%'} as React.CSSProperties}
      onChange={e=>set(log?Math.round(min*(max/min)**e.target.valueAsNumber):e.target.valueAsNumber)}/></label>
}

function App(){
  const [g,setG]=useState(initial), [site,setSite]=useState(paris)
  const [manual,setManual]=useState(true), [utc,setUtc]=useState(Date.parse('2026-01-29T17:00:00Z'))
  const [focal,setFocal]=useState(1100), [roll,setRoll]=useState(0), [atm,setAtm]=useState(1)
  const [bg,setBg]=useState(''), [moonGlow,setMoonGlow]=useState(true), [sunGlow,setSunGlow]=useState(true)
  const [status,setStatus]=useState('Chargement du relief NASA…')
  const [inspectMoon,setInspectMoon]=useState(false)
  const [preset,setPreset]=useState(Object.keys(scenarios)[0]), [playing,play]=useState(false)
  const [speed,setSpeed]=useState(60)
  const host=useRef<HTMLDivElement>(null), engine=useRef<ReturnType<typeof mountSky>|null>(null)
  const s=manual?freeSample(g,utc):sampleMoonSkyAt({ latitude:site.lat,longitude:site.lon,elevationMeters:site.elevationM,utcMs:utc })
  const {light}=solarEclipse(s)
  const shadow=manual?null:lunarShadowAt(utc,s.illuminationFraction)
  const iso=new Date(utc).toISOString()
  const above=s.altitudeApparentDeg>=-.75
  const subtitle=light<1?'Éclipse solaire · '+num((1-light)*100,2)+' % masqué':shadow?'Éclipse lunaire':period(s.sunAltitudeDeg)
  useEffect(()=>{
    try {engine.current=mountSky(host.current!,setStatus)}
    catch {setStatus('WebGL indisponible. Active l’accélération graphique.')}
    return ()=>engine.current?.close()
  },[])
  useEffect(()=>engine.current?.show({ ...site, sample:s, utcMs:utc, manual, inspectMoon, focal:inspectMoon?1800:focal, roll, atmosphere:atm,
    background:bg, moonGlare:moonGlow, sunGlare:sunGlow }))
  useEffect(()=>{
    if(!playing)return
    const start=performance.now(), origin=utc
    const id=setInterval(()=>setUtc(origin+Math.round((performance.now()-start)*speed)),80)
    return ()=>clearInterval(id)
  },[playing,speed])
  function edit(patch:Partial<Geometry>){setG(adjust(g,patch));setPreset('')}
  function select(key:string){
    play(false);setPreset(key);setBg('');setAtm(1);setRoll(0)
    if(key in dates){
      const [date,lat,lon]=dates[key]
      setUtc(Date.parse(date));setSite({lat,lon,elevationM:0});setManual(false)
    }else{setG({...initial,...scenarios[key]});setManual(true)}
  }
  function changeTime(ms:number){play(false);setUtc(ms);setPreset('')}
  function free(){
    if(manual)return
    play(false);setManual(true);setPreset('')
    setG(adjust({moon:clamp(s.altitudeApparentDeg,0,89.9),sun:s.sunAltitudeDeg,angle:s.separationDeg,
      right:Math.sin(T.MathUtils.degToRad(s.sunAzimuthDeg-s.azimuthDeg))>0,km:Math.round(distance(s.angularDiameterDeg))},{}))
  }
  function save(){
    const a=document.createElement('a')
    a.download=inspectMoon?'Sphere-Lune-relief-1800mm.png':'Sphere-Lune-'+focal+'mm.png'
    a.href=host.current!.querySelector('canvas')!.toDataURL()
    a.click()
  }
  return <main>
    <section className="view" onWheel={e=>{setInspectMoon(false);setFocal(clamp(Math.round((inspectMoon?1800:focal)*Math.exp(-e.deltaY*.0015)),14,3000))}}>
      <div className="canvas" ref={host}/>
      <div className="top"><span className="badge">{inspectMoon?'Relief · 1 800 mm':subtitle}</span>
        <button aria-pressed={inspectMoon} onClick={()=>setInspectMoon(!inspectMoon)}>{inspectMoon?'Retour au ciel':'Isoler la Lune'}</button>
        <button onClick={save} disabled={!!status}>↓ PNG</button></div>
      {status&&<span className="status">{status}</span>}
      <div className="metrics">{[
        ['Hauteur',num(s.altitudeApparentDeg,2)+'°'],['Éclairée',num(s.illuminationFraction*100)+' %'],
        ['Soleil',num(s.sunAltitudeDeg,2)+'°'],['Écart',num(s.separationDeg,3)+'°'],
        ['Diamètre',num(s.angularDiameterDeg*60,2)+'′'],
      ].map(([label,v])=><div key={label}><small>{label}</small>{v}</div>)}</div>
    </section>
    <aside>
      <header><small>SPHERE　 /　 LAB</small><h1>Atelier lunaire</h1></header>
      <select aria-label="Scénario" value={preset} onChange={e=>select(e.target.value)}>
        <option disabled value="">Réglages personnalisés</option>
        {[scenarios,dates].map((group,i)=><optgroup key={i} label={i?'Date et lieu':'Scènes libres'}>
          {Object.keys(group).map(k=><option key={k}>{k}</option>)}</optgroup>)}
      </select>
      <div className="tabs"><button aria-pressed={manual} onClick={free}>Libre</button>
        <button aria-pressed={!manual} onClick={()=>{if(manual){setManual(false);setPreset('')}}}>Date et lieu</button></div>
      {manual?<><Slider label="Hauteur de la Lune" value={g.moon} min={0} max={89.9} step={.1} set={moon=>edit({moon})}/>
        <Slider label="Hauteur du Soleil" value={g.sun} min={-90} max={90} step={.1} set={sun=>edit({sun})}/>
        <div className="row">{[['Nuit',-24],['Aube',-6],['Horizon',0],['Jour',30]].map(([label,sun])=>
          <button key={label} onClick={()=>edit({sun:Number(sun)})}>{label}</button>)}</div>
        <Slider label="Séparation Lune–Soleil" value={g.angle} min={0} max={180} step={.01} set={angle=>edit({angle})}/>
        <Slider label="Fraction éclairée" value={s.illuminationFraction*100} min={0} max={100} step={.1} unit="%" set={v=>edit({angle:elongation(v)})}/>
        <div className="row"><button aria-pressed={!g.right} onClick={()=>edit({right:false})}>Soleil à gauche</button>
          <button aria-pressed={g.right} onClick={()=>edit({right:true})}>À droite</button></div>
        <p>La phase dépend de l’écart angulaire. La hauteur du Soleil s’ajuste si nécessaire.</p>
        <Slider label="Distance Terre–Lune" value={g.km} min={348000} max={410000} step={100} unit="km" set={km=>edit({km})}/>
      </>:<>
        <label>Date et heure UTC<input type="datetime-local" step="1" value={iso.slice(0,19)} onChange={e=>{
          const ms=e.target.valueAsNumber
          if(Number.isFinite(ms)&&ms>-2208988800000&&ms<7289654400000)changeTime(ms)
        }}/></label>
        <Slider label="Heure UTC" min={0} max={86399} value={Math.floor((utc%86400000+86400000)%86400000/1000)} display={iso.slice(11,19)} set={v=>changeTime(Math.floor(utc/86400000)*86400000+v*1000)}/>
        <div className="row"><button onClick={()=>changeTime(utc-1000)}>− 1 s</button>
          <button onClick={()=>{setPreset('');play(!playing)}}>{playing?'Pause':'▶ Lire'}</button>
          <button onClick={()=>changeTime(utc+1000)}>+ 1 s</button>
          <select aria-label="Vitesse" value={speed} onChange={e=>setSpeed(+e.target.value)}>{[1,10,60,600,3600].map(n=><option value={n} key={n}>×{n}</option>)}</select></div>
        <div className="coords">{(['lat','lon','elevationM'] as const).map((k,i)=><label key={k}>{['Latitude','Longitude','Altitude (m)'][i]}
          <input type="number" step="any" key={site[k]} defaultValue={site[k]} onBlur={e=>{
            const v=clamp(e.target.valueAsNumber,[-90,-180,-400][i],[90,180,9000][i])
            e.target.value=String(Number.isFinite(v)?v:site[k])
            if(Number.isFinite(v)){setSite({...site,[k]:v});setPreset('')}
          }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>)}</div>
        <p>Azimut {num(s.azimuthDeg,2)}° · Distance {num(distance(s.angularDiameterDeg),0)} km</p>
        {!above&&<button onClick={()=>{for(let n=1;n<=156;n++){
          const t=utc+n*600000
          if(sampleMoonSkyAt({latitude:site.lat,longitude:site.lon,elevationMeters:site.elevationM,utcMs:t}).altitudeApparentDeg>1){changeTime(t);break}
        }}}>Chercher la prochaine visibilité</button>}
      </>}
      <h2>Cadrage</h2>
      {inspectMoon && <p>Vue technique sur fond sombre avec lumière cendrée amplifiée. Changer de focale rétablit le ciel.</p>}
      <Slider label="Focale équivalente" unit="mm" min={14} max={3000} value={inspectMoon?1800:focal} set={f=>{setInspectMoon(false);setFocal(f)}} log/>
      <div className="row">{[20,50,135,400,850,1600].map(f=><button key={f} aria-pressed={!inspectMoon&&focal===f} onClick={()=>{setInspectMoon(false);setFocal(f)}}>{f}</button>)}</div>
      <Slider label="Rotation" min={-180} max={180} value={roll} set={setRoll}/>
      <h2>Rendu</h2>
      <label className="switch"><input type="checkbox" checked={moonGlow} onChange={e=>setMoonGlow(e.target.checked)}/>Halo lunaire</label>
      <label className="switch"><input type="checkbox" checked={sunGlow} onChange={e=>setSunGlow(e.target.checked)}/>Éblouissement solaire</label>
      <label className="switch"><input type="checkbox" checked={!!bg} onChange={e=>setBg(e.target.checked?'#9ca5b4':'')}/>Fond de test
        {bg&&<input type="color" value={bg} onChange={e=>setBg(e.target.value)}/>}</label>
      {!bg&&<Slider label="Atmosphère" min={0} max={100} value={atm*100} unit="%" set={v=>setAtm(v/100)}/>}
      <p>Relief lunaire NASA GSFC / SVS · Calculs Astronomy Engine. {manual?'Scène synthétique, sans ombre terrestre.':'Heures en UTC.'} Vue centrée sur la Lune, sans terrain ni nuages.</p>
    </aside>
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
