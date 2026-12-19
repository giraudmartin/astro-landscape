import { useSyncExternalStore } from 'react'
import { loadAppSettings, patchAppSettings } from './appSettings'
import { useT } from './i18n'

const changes = new EventTarget()
const read = () => loadAppSettings().immersive.showBuildings
const readQuality = () => loadAppSettings().immersive.buildingQuality

export function watchBuildings(listener: () => void) {
  changes.addEventListener('change', listener)
  return () => changes.removeEventListener('change', listener)
}

export function BuildingToggle() {
  const t = useT()
  const checked = useSyncExternalStore(watchBuildings, read)
  const quality = useSyncExternalStore(watchBuildings, readQuality)
  return (
    <div className="building-settings">
      <label className="building-toggle">
        <input type="checkbox" checked={checked} onChange={event => {
          patchAppSettings({ immersive: { showBuildings: event.target.checked } })
          changes.dispatchEvent(new Event('change'))
        }} />
        <span>{t('viewfinder.landscape.buildings')}
          <small className="settings-panel__hint">{t('viewfinder.landscape.buildingsHint')}</small>
        </span>
      </label>
      {checked && (
        <label className="building-quality">
          {t('viewfinder.landscape.buildingQuality')}
          <select value={quality} onChange={event => {
            patchAppSettings({ immersive: { buildingQuality: event.target.value === 'low' ? 'low' : 'high' } })
            changes.dispatchEvent(new Event('change'))
          }}>
            <option value="low">{t('viewfinder.landscape.buildingLow')}</option>
            <option value="high">{t('viewfinder.landscape.buildingHigh')}</option>
          </select>
        </label>
      )}
    </div>
  )
}
