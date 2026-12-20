import { useRef, useState, type RefObject } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { MapAddressSearch } from './MapAddressSearch'
import { AuroraControl } from './AuroraControl'
import { MapCompass } from './MapCompass'
import { FramingsToggle } from './FramingsPanel'
import { MySpotsToggle } from './MySpotsCard'
import { MapZoomControls } from './MapZoomControls'
import { PlHeatmapControl } from './PlHeatmapControl'
import type { AddressSearchResult } from './addressSearch'
import {
  basemapModeLabel,
  nextBasemapMode,
  type BasemapMode,
} from './basemapMode'
import { useT } from './i18n'

type MapControlsStackProps = {
  mapRef: RefObject<MapLibreMap | null>
  threeDimensional: boolean
  onThreeDimensionalChange: (next: boolean) => void
  basemapMode: BasemapMode
  /** True while MapLibre is still applying the last basemap switch. */
  basemapApplying: boolean
  onBasemapModeChange: (next: BasemapMode) => void
  plHeatmapEnabled: boolean
  /** True while PL tiles are loading before the first reveal. */
  plHeatmapLoading?: boolean
  plHeatmapOpacity: number
  onPlHeatmapEnabledChange: (next: boolean) => void
  onPlHeatmapOpacityChange: (next: number) => void
  onPlHeatmapOpacityCommit?: (next: number) => void
  plLegendOpen: boolean
  onPlLegendOpenChange: (next: boolean) => void
  auroraEnabled: boolean
  onAuroraEnabledChange: (enabled: boolean) => void
  onAuroraLegendChange: (next: {validAt?:number} | null) => void
  addressSearchOpen: boolean
  onAddressSearchOpenChange: (open: boolean) => void
  onAddressSelect: (result: AddressSearchResult) => void
  onMyLocation: () => void
  mySpotsOpen: boolean
  onMySpotsOpenChange: (open: boolean) => void
  framingsOpen: boolean
  onFramingsOpenChange: (open: boolean) => void
}

export function MapControlsStack({
  mapRef,
  threeDimensional,
  onThreeDimensionalChange,
  basemapMode,
  basemapApplying,
  onBasemapModeChange,
  plHeatmapEnabled,
  plHeatmapLoading = false,
  plHeatmapOpacity,
  onPlHeatmapEnabledChange,
  onPlHeatmapOpacityChange,
  onPlHeatmapOpacityCommit,
  plLegendOpen,
  onPlLegendOpenChange,
  auroraEnabled,
  onAuroraEnabledChange,
  onAuroraLegendChange,
  addressSearchOpen,
  onAddressSearchOpenChange,
  onAddressSelect,
  onMyLocation,
  mySpotsOpen,
  onMySpotsOpenChange,
  framingsOpen,
  onFramingsOpenChange,
}: MapControlsStackProps) {
  const t = useT()
  const [locating, setLocating] = useState(false)
  const [clicked, setClicked] = useState(false)
  const clickTimerRef = useRef<number | null>(null)

  const handleMyLocation = () => {
    if (locating) return
    if (clickTimerRef.current != null) {
      window.clearTimeout(clickTimerRef.current)
    }
    setClicked(true)
    clickTimerRef.current = window.setTimeout(() => {
      setClicked(false)
      clickTimerRef.current = null
    }, 480)
    setLocating(true)
    onMyLocation()
    window.setTimeout(() => setLocating(false), 10_500)
  }

  const planActive = basemapMode !== 'satellite'
  const label = basemapModeLabel(basemapMode)

  return (
    <div className="map-controls-stack">
      <MapCompass mapRef={mapRef} threeDimensional={threeDimensional} />
      <div className="map-quick-actions-cluster">
        <MapAddressSearch
          open={addressSearchOpen}
          onOpenChange={onAddressSearchOpenChange}
          onSelect={onAddressSelect}
        />
        <div className="map-quick-actions" aria-label={t('map.controlsAria')}>
          <button
            type="button"
            className={
              addressSearchOpen
                ? 'map-quick-actions__button map-quick-actions__button--active'
                : 'map-quick-actions__button'
            }
            data-map-address-search-toggle=""
            aria-pressed={addressSearchOpen}
            aria-expanded={addressSearchOpen}
            aria-label={t('map.searchPlace')}
            title={t('map.searchPlace')}
            onClick={() => onAddressSearchOpenChange(!addressSearchOpen)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4.5 4.5" />
            </svg>
          </button>

          <button
            type="button"
            className={
              threeDimensional
                ? 'map-quick-actions__button map-quick-actions__button--active'
                : 'map-quick-actions__button'
            }
            aria-pressed={threeDimensional}
            aria-label={t('map.view3d')}
            title={t('map.view3d')}
            onClick={() => onThreeDimensionalChange(!threeDimensional)}
          >
            <span className="map-quick-actions__3d" aria-hidden="true">
              3D
            </span>
          </button>

          <button
            type="button"
            className={
              planActive
                ? 'map-quick-actions__button map-quick-actions__button--active'
                : 'map-quick-actions__button'
            }
            data-basemap-mode={basemapMode}
            data-applying={basemapApplying ? 'true' : undefined}
            aria-pressed={planActive}
            aria-busy={basemapApplying}
            disabled={basemapApplying}
            aria-label={
              basemapApplying
                ? t('map.basemap.switching', { label })
                : t('map.basemap.clickToChange', { label })
            }
            title={
              basemapApplying
                ? t('map.basemap.loading', { label })
                : t('map.basemap.cycleTitle', { label })
            }
            onClick={() => onBasemapModeChange(nextBasemapMode(basemapMode))}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m12 3 8 4.5-8 4.5L4 7.5 12 3Z" />
              <path d="m4 12 8 4.5 8-4.5" />
              <path d="m4 16.5 8 4.5 8-4.5" />
            </svg>
          </button>

          <button
            type="button"
            className="map-quick-actions__button"
            aria-label={t('map.myLocation')}
            title={t('map.myLocation')}
            aria-busy={locating}
            data-clicked={clicked ? 'true' : undefined}
            onClick={handleMyLocation}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="7" />
              <circle cx="12" cy="12" r="2" fill="currentColor" />
              <path d="M12 5V3M19 12h2M12 21v-2M3 12h2" />
            </svg>
          </button>
        </div>
        <AuroraControl mapRef={mapRef} enabled={auroraEnabled}
          onEnabledChange={(next) => {
            if (next && plHeatmapEnabled) onPlHeatmapEnabledChange(false)
            onAuroraEnabledChange(next)
          }}
          onLegendChange={onAuroraLegendChange} />
        <MapZoomControls mapRef={mapRef} />
      </div>

      <PlHeatmapControl
        enabled={plHeatmapEnabled}
        loading={plHeatmapLoading}
        opacity={plHeatmapOpacity}
        onEnabledChange={(next) => {
          if (next) onAuroraEnabledChange(false)
          onPlHeatmapEnabledChange(next)
        }}
        onOpacityChange={onPlHeatmapOpacityChange}
        onOpacityCommit={onPlHeatmapOpacityCommit}
        legendOpen={plLegendOpen}
        onLegendOpenChange={onPlLegendOpenChange}
      />

      <MySpotsToggle open={mySpotsOpen} onOpenChange={onMySpotsOpenChange} />
      <FramingsToggle open={framingsOpen} onOpenChange={onFramingsOpenChange} />
    </div>
  )
}
