import { clamp } from './panoComposition'

export function NumberField({ label, value, min, max, unit='', update, step=1 }: {
  label:string; value:number; min:number; max:number; unit?:string; step?:number; update:(n:number)=>void
}) {
  return <label className="pc-number">{label}<span><input type="number" key={value} min={min} max={max} step={step}
    defaultValue={Number(value.toFixed(2))} onKeyDown={e=>{ if(e.key==='Enter') e.currentTarget.blur() }}
    onBlur={e=>{
      const n=e.currentTarget.valueAsNumber
      const next=Number.isFinite(n) ? clamp(Math.round(n/step)*step,min,max) : value
      e.currentTarget.value=String(Number(next.toFixed(2)))
      if(Math.abs(next-value)>0.005) update(next)
    }}/>{unit}</span></label>
}
