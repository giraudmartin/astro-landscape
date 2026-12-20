import './water.css'
import {useT} from './i18n'
import {DEFAULT_WATER, WATER_TYPES, type WaterSettings, type WaterStatus} from './waterSettings'

export type WaterControlProps = {
  value: WaterSettings
  status: WaterStatus
  onChange: (value: WaterSettings) => void
}

export function WaterControl({value, onChange}: WaterControlProps) {
  const t = useT()
  const patch = (change: Partial<WaterSettings>) => onChange({...value,...change})
  const range = (key: 'wind'|'direction'|'reflection'|'roughness'|'wet', max: number, unit='%') => (
    <label className="vf-landscape-menu__field">
      <span className="vf-landscape-menu__label">
        <span>{t(`viewfinder.water.${key}`)}</span>
        <span className="vf-landscape-menu__value">{value[key]}{unit}</span>
      </span>
      <input type="range" className="vf-landscape-menu__range" name={key}
        min={0} max={max} value={value[key]}
        style={{'--range-progress': value[key]*100/max+'%'} as React.CSSProperties}
        onChange={event => patch({[key]:event.target.valueAsNumber})}/>
    </label>
  )
  return <section className="vf-sky-panel__section water-controls">
    <label className="building-toggle">
      <input type="checkbox" checked={value.enabled}
        onChange={event=>patch({enabled:event.target.checked})}/>
      <span>{t('viewfinder.water.enabled')}</span>
    </label>
    {value.enabled && <>
      <label className="building-quality">
        {t('viewfinder.water.type')}
        <select value={value.type} onChange={event=>patch({type:event.target.value as WaterSettings['type']})}>
          {WATER_TYPES.map(type=><option key={type} value={type}>{t(`viewfinder.water.${type}`)}</option>)}
        </select>
      </label>
      <div className="vf-sky-panel__section-body">{range('reflection',150)}</div>
      <details>
        <summary>{t('viewfinder.water.advanced')}</summary>
        <div className="vf-sky-panel__section-body">
          {range('wet',100)}
          {range('wind',20,' m/s')}
          {range('direction',360,'°')}
          {range('roughness',100)}
          <label className="building-quality">
            {t('viewfinder.water.quality')}
            <select value={value.quality} onChange={event=>patch({quality:Number(event.target.value) as WaterSettings['quality']})}>
              {[25,50,100].map(q=><option key={q} value={q}>{q} %</option>)}
            </select>
          </label>
          <small className="settings-panel__hint">{t('viewfinder.water.hint')}</small>
          <button type="button" onClick={()=>onChange(DEFAULT_WATER)}>{t('viewfinder.water.reset')}</button>
        </div>
      </details>
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors · VersaTiles</a>
    </>}
  </section>
}
