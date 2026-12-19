import { useState } from 'react'
import { useLocale } from './i18n'
import { NumberField } from './PanoCompose'
import { duration, fieldSheet, gridCount, gridDuration, maxShots, shotCount, shotList,
  type Composition, type Exposure, type ShotGrid } from './panoComposition'
import { formatTimelapseVideoSeconds as seconds } from './timelapse'

type Props = {
  lat:number; lon:number; value:Composition; custom:boolean; grids:ShotGrid[]
  edit:(value:Composition|undefined)=>void
  hidden:string[]; toggle:(name:string)=>void
}

function Timing({e,update,sky}:{e:Exposure;update:(p:Partial<Exposure>)=>void;sky:boolean}) {
  const l=useLocale().messages.viewfinder.pano.analysis
  return <>
    <div className="pc-fields">
      <NumberField label={l.focal} unit="mm" min={14} max={1200} value={e.focal} update={focal=>update({focal})}/>
      <NumberField label={l.overlap} unit="%" min={5} max={70} value={e.overlap} update={overlap=>update({overlap})}/>
      <NumberField label={l.pose} unit="s" min={.01} max={86400} step={.01} value={e.pose} update={pose=>update({pose,interval:Math.max(pose,e.interval)})}/>
      <NumberField label={l.interval} unit="s" min={e.pose} max={86400} step={.1} value={Math.max(e.pose,e.interval)} update={interval=>update({interval})}/>
    </div>
    <label className="pc-utc">{l.start}<input type="datetime-local" key={e.utc}
      defaultValue={new Date(e.utc).toISOString().slice(0,16)} onBlur={event=>{
        const utc=Date.parse(event.currentTarget.value+'Z')
        if(Number.isFinite(utc)&&utc>=0&&Math.floor(utc/60000)!==Math.floor(e.utc/60000))update({utc})
      }}/></label>
    {sky&&<label className="pc-check"><input type="checkbox" checked={e.tracking} onChange={()=>update({tracking:!e.tracking})}/>{l.track}</label>}
  </>
}

export function ShotPanel({lat,lon,value:c,custom,grids,edit,hidden,toggle,profile,simulate,simulation}:Props & {
  profile:number[]|null
  simulate:(time:number|null)=>void;simulation:number|null
}) {
  const {messages,t}=useLocale()
  const l=messages.viewfinder.pano.analysis
  const [active,setActive]=useState<'sky'|'ground'>(grids.some(g=>g.layer==='ground')&&!grids.some(g=>g.layer==='sky')?'ground':'sky')
  const layer=c.kind==='split'?active:'sky'
  const selected=grids.find(g=>g.layer===layer||g.layer==='classic')
  const clock=(ms:number)=>new Date(ms).toISOString().slice(11,19)
  const conflict=grids.length===2&&Math.max(...grids.map(g=>g.utc))<Math.min(...grids.map(g=>g.utc+gridDuration(g)*1000))
  const valid=shotCount(grids)>0&&shotCount(grids)<=maxShots
  const shots=shotList(grids)
  const rows: (typeof shots)[]=[]
  for(const shot of shots){
    const previous=rows.at(-1)?.[0]
    if(previous?.grid!==shot.grid || previous.row!==shot.row)rows.push([])
    rows.at(-1)!.push(shot)
  }
  const download=()=>{
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([fieldSheet(grids,lat,lon)],{type:'text/csv;charset=utf-8'}))
    link.download='panorama-'+new Date(c.sky.utc).toISOString().slice(0,10)+'.csv'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }
  return <>
    <label className="pc-check"><input type="checkbox" data-kind="split" checked={c.kind==='split'}
      onChange={e=>{setActive('sky');edit({...c,kind:e.target.checked?'split':'single'})}}/>{l.split}</label>
    {custom?<><div className="pc-switch">
      {c.kind==='split'&&(['sky','ground'] as const).map(name=><button key={name}
        aria-pressed={layer===name} onClick={()=>{simulate(null);setActive(name)}}>{l[name]}</button>)}
    </div>
    <Timing key={layer} sky={layer==='sky'} e={c[layer]} update={patch=>edit({...c,[layer]:{...c[layer],...patch}})}/>
    <label className="pc-check"><input type="checkbox" checked={c.snake} onChange={()=>edit({...c,snake:!c.snake})}/>{l.snake}</label>
    {c.kind!=='single'&&<>
      <div className="pc-fields">
        <NumberField label={l.seam} value={c.seam} unit="°" min={-80} max={80} update={seam=>edit({...c,seam})}/>
        <NumberField label={l.blend} value={c.blend} unit="°" min={0} max={30} update={blend=>edit({...c,blend})}/>
      </div>
      {profile||c.profile?<label className="pc-check"><input type="checkbox" checked={!!c.profile}
        onChange={e=>edit({...c,profile:e.target.checked?profile??undefined:undefined})}/>{l.terrain}</label>:<p>{l.flat}</p>}
      {c.kind==='sky'&&<button className="pc-wide" onClick={()=>edit({...c,kind:'single'})}>{l.single}</button>}
    </>}
    <button className="pc-wide" data-restore-grid onClick={()=>edit(undefined)}>{l.classic}</button>
    </>:<button className="pc-wide" onClick={()=>edit(c)}>{l.autoHint}</button>}
    {grids.map(g=><button key={g.layer} className={'pc-layer '+g.layer} aria-pressed={!hidden.includes(g.layer)}
      onClick={()=>toggle(g.layer)}><span>{g.layer==='classic'?l.frames:l[g.layer]} · {gridCount(g)} {t('viewfinder.pano.viewsUnit')}</span><b>{seconds(gridDuration(g))}</b></button>)}
    {conflict&&<p className="pano-review__warning">{l.timeConflict}</p>}
    {valid&&<>
      <button className="pc-wide" onClick={download} data-export>{l.export}</button>
      <details className="pc-details"><summary>{l.order} · {seconds(duration(grids))}</summary>
        <p>{l.timeHint}</p>
        <table><thead><tr><th>#</th><th>UTC</th><th>{l.yaw}</th><th>{l.pitch}</th></tr></thead>
          <tbody>{shots.map((s,i)=><tr key={i} className={s.grid.layer}><td>{i+1}</td><td>{clock(s.utc)}</td>
            <td>{s.az.toFixed(1)}°</td><td>{s.alt.toFixed(1)}°</td></tr>)}</tbody></table>
      </details>
      <details className="pc-details pc-shot-rows">
        <summary>{l.rows}</summary>
        {rows.map(line=>{
          const {grid,row,alt}=line[0]!
          return <div key={grid.layer+'-'+row} className={grid.layer}>
            <strong>{grid.layer!=='classic' && l[grid.layer]+' · '}#{row} · {alt.toFixed(1)}° · {line.length} {t(line.length===1?'viewfinder.pano.viewUnit':'viewfinder.pano.viewsUnit')}</strong>
            <div>{l.yaw} · {line.map(s=>s.az.toFixed(1)+'°').join(' · ')}</div>
          </div>
        })}
      </details>
      {selected&&<details className="pc-details" onToggle={e=>{if(!e.currentTarget.open)simulate(null)}}>
        <summary>{l.sim}</summary>
        <p>{l.drift} ≈ {(gridDuration(selected)*360/86164.09).toFixed(2)}°</p>
        <p>{l.simulationHint}</p>
        <input type="range" aria-label={l.timeline} min={selected.utc} max={selected.utc+gridDuration(selected)*1000}
          value={simulation??selected.utc} step={1000} onChange={e=>simulate(e.currentTarget.valueAsNumber)}/>
        <div className="pc-switch">{[selected.utc,selected.utc+gridDuration(selected)*1000].map((ms,i)=>
          <button key={i} onClick={()=>simulate(ms)}>{i?l.end:l.startLabel} · {clock(ms)}</button>)}</div>
        {simulation!==null&&<button className="pc-wide" onClick={()=>simulate(null)}>{clock(simulation)} UTC ×</button>}
      </details>}
    </>}
  </>
}
