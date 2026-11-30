import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react'
import { intlLocale, useLocale, useT } from './i18n'
import { WeatherCloudIcon } from './psIcons'
import { clearFloatPos, ViewfinderFloatPanel } from './ViewfinderFloatPanel'
import {
  CLOSE_CELESTIAL_SEARCH_EVENT,
  OPEN_SCENE_PANEL_EVENT,
  type ImmersiveScenePanelId,
} from './onboarding/immersiveTourUi'
import { requestCoachTip } from './onboarding/coach/coachEvents'
import { useCoachTrigger } from './onboarding/coach/useCoachTrigger'
import {
  clampCloudAltKm,
  clampCloudCoverPct,
  clampCloudDensityPct,
  clampCloudThickKm,
  getWeatherTotalCloudCoverPct,
  type ViewfinderWeather,
  type WeatherCloudLayer,
} from './viewfinderWeather'
import {
  selectWeatherHour,
  weatherHourToUtcMs,
  type WeatherHour,
  type WeatherForecast,
} from './weatherForecast'

export type WeatherControls = ViewfinderWeather & {
  totalCloudsPct: number
}

export type WeatherForecastUiStatus = 'idle' | 'loading' | 'ready' | 'error'

type ViewfinderWeatherControlProps = {
  preparing?: boolean
  weather: WeatherControls
  manual: ViewfinderWeather
  onWeatherChange: (next: ViewfinderWeather) => void
  /** Same Open-Meteo window / selection rules as the map WeatherCard. */
  forecastStatus?: WeatherForecastUiStatus
  forecast?: WeatherForecast | null
  playheadUtcMs?: number | null
  onHourSelect?: (utcMs: number, localDate: string) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  showTrigger?: boolean
  anchorRef?: RefObject<HTMLElement | null>
  floatStorageKey?: string
  floatDefaultPos?: { x: number; y: number }
  /** @deprecated Embed-in-scene-settings path removed; kept for call-site safety. */
  embed?: boolean
  onBack?: () => void
}

const FLOAT_POS_STORAGE_KEY = 'vf-weather-panel-float-pos'
/** Prefer right side so tour coach cards can sit bottom-left. */
const DEFAULT_FLOAT_POS = { x: 520, y: 56 }

function rangeProgressStyle(
  value: number,
  min: number,
  max: number,
): CSSProperties {
  const span = max - min
  const pct = span <= 0 ? 0 : ((value - min) / span) * 100
  return {
    ['--range-progress' as string]: `${Math.min(100, Math.max(0, pct))}%`,
  }
}

function formatNumber(
  value: number,
  locale: string,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(locale, options).format(value)
}

function LayerAdvanced({
  title,
  layer,
  altMin,
  altMax,
  onChange,
}: {
  title: string
  layer: WeatherCloudLayer
  altMin: number
  altMax: number
  onChange: (next: WeatherCloudLayer) => void
}) {
  const t = useT()
  return (
    <details className="vf-weather-panel__layer-adv">
      <summary>{title}</summary>
      <label className="vf-landscape-menu__field">
        <span className="vf-landscape-menu__label">
          <span>{t('viewfinder.weather.baseAlt')}</span>
          <span className="vf-landscape-menu__value">
            {layer.altKm.toFixed(1)} km
          </span>
        </span>
        <input
          type="range"
          className="vf-landscape-menu__range"
          min={altMin}
          max={altMax}
          step={0.1}
          value={layer.altKm}
          style={rangeProgressStyle(layer.altKm, altMin, altMax)}
          aria-label={t('viewfinder.weather.baseAltAria', { title })}
          onChange={(event) =>
            onChange({
              ...layer,
              altKm: clampCloudAltKm(Number(event.target.value), altMin, altMax),
            })
          }
        />
      </label>
      <label className="vf-landscape-menu__field">
        <span className="vf-landscape-menu__label">
          <span>{t('viewfinder.weather.thickness')}</span>
          <span className="vf-landscape-menu__value">
            {layer.thickKm.toFixed(1)} km
          </span>
        </span>
        <input
          type="range"
          className="vf-landscape-menu__range"
          min={0.3}
          max={2}
          step={0.1}
          value={layer.thickKm}
          style={rangeProgressStyle(layer.thickKm, 0.3, 2)}
          aria-label={t('viewfinder.weather.thicknessAria', { title })}
          onChange={(event) =>
            onChange({
              ...layer,
              thickKm: clampCloudThickKm(Number(event.target.value)),
            })
          }
        />
      </label>
      <label className="vf-landscape-menu__field">
        <span className="vf-landscape-menu__label">
          <span>{t('viewfinder.weather.density')}</span>
          <span className="vf-landscape-menu__value">{layer.densityPct} %</span>
        </span>
        <input
          type="range"
          className="vf-landscape-menu__range"
          min={0}
          max={200}
          step={5}
          value={layer.densityPct}
          style={rangeProgressStyle(layer.densityPct, 0, 200)}
          aria-label={t('viewfinder.weather.densityAria', { title })}
          onChange={(event) =>
            onChange({
              ...layer,
              densityPct: clampCloudDensityPct(Number(event.target.value)),
            })
          }
        />
      </label>
    </details>
  )
}

function CoverSlider({
  title,
  layer,
  onChange,
}: {
  title: string
  layer: WeatherCloudLayer
  onChange: (next: WeatherCloudLayer) => void
}) {
  const t = useT()
  return (
    <label className="vf-landscape-menu__field">
      <span className="vf-landscape-menu__label">
        <span>{title}</span>
        <span className="vf-landscape-menu__value">{layer.cover} %</span>
      </span>
      <input
        type="range"
        className="vf-landscape-menu__range"
        min={0}
        max={100}
        step={1}
        value={layer.cover}
        style={rangeProgressStyle(layer.cover, 0, 100)}
        aria-label={t('viewfinder.weather.coverAria', { title })}
        onChange={(event) =>
          onChange({
            ...layer,
            enabled: true,
            cover: clampCloudCoverPct(Number(event.target.value)),
          })
        }
      />
    </label>
  )
}

function ForecastHourGlyph({ hour }: { hour: WeatherHour }) {
  const code = hour.weatherCode
  const h = Number(hour.time.slice(11, 13))
  const night = Number.isFinite(h) && (h < 6 || h >= 19)
  if (code === 0) {
    return night ? (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        />
      </svg>
    ) : (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path
          d="M12 2v2M12 20v2M2 12h2M20 12h2m-15.07-5.07 1.41 1.41m11.32 11.32 1.41 1.41M6.34 17.66l-1.41 1.41m14.14-14.14-1.41 1.41"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ForecastModeBody({
  weather,
  forecastStatus,
  forecast,
  playheadUtcMs,
  onHourSelect,
  onSwitchToCustom,
}: {
  weather: WeatherControls
  forecastStatus: WeatherForecastUiStatus
  forecast: WeatherForecast | null
  playheadUtcMs: number | null
  onHourSelect?: (utcMs: number, localDate: string) => void
  onSwitchToCustom: () => void
}) {
  const { locale: appLocale, t } = useLocale()
  const locale = intlLocale(appLocale)
  const fmt = (value: number) => formatNumber(value, locale)

  const current =
    forecast && forecast.hours.length
      ? selectWeatherHour(forecast, playheadUtcMs)
      : null
  const hours =
    forecast && current
      ? forecast.hours.slice(
          forecast.hours.indexOf(current),
          forecast.hours.indexOf(current) + 5,
        )
      : []

  if (forecastStatus === 'loading') {
    return (
      <div className="vf-weather-panel__notice">
        <p>{t('viewfinder.weather.forecastLoading')}</p>
      </div>
    )
  }

  if (forecastStatus === 'error' || !current) {
    return (
      <div className="vf-weather-panel__notice">
        <WeatherCloudIcon size={28} />
        <h3>{t('viewfinder.weather.forecastUnavailableTitle')}</h3>
        <p>{t('viewfinder.weather.forecastUnavailableBody')}</p>
        <button
          type="button"
          className="vf-weather-panel__cta"
          onClick={onSwitchToCustom}
        >
          {t('viewfinder.weather.configureCustom')}
        </button>
      </div>
    )
  }

  const dateTime = `${current.time.slice(8, 10)} ${new Intl.DateTimeFormat(
    locale,
    { month: 'short' },
  )
    .format(new Date(`${current.time.slice(0, 10)}T12:00:00Z`))
    .toLowerCase()} · ${current.time.slice(11, 16)}`

  const layers = [
    {
      name: t('viewfinder.weather.layer.lowShort'),
      value: current.cloudCoverLow,
    },
    {
      name: t('viewfinder.weather.layer.midShort'),
      value: current.cloudCoverMid,
    },
    {
      name: t('viewfinder.weather.layer.highShort'),
      value: current.cloudCoverHigh,
    },
  ]

  return (
    <div className="vf-weather-panel__forecast">
      <div className="vf-weather-panel__meta">
        <span className="vf-weather-panel__muted">{dateTime}</span>
        <span className="vf-weather-panel__sim-badge">
          {t('viewfinder.weather.simulated')}
        </span>
      </div>
      <div className="vf-weather-panel__summary">
        <div className="vf-weather-panel__summary-main">
          <ForecastHourGlyph hour={current} />
          <div>
            <div className="vf-weather-panel__cover-big">
              {fmt(Math.round(current.cloudCover))} %
            </div>
            <div className="vf-weather-panel__muted">
              {t('viewfinder.weather.totalCover')}
            </div>
          </div>
        </div>
        <span className="vf-weather-panel__muted">Open-Meteo</span>
      </div>
      <div className="vf-weather-panel__layers">
        {layers.map((layer) => (
          <div key={layer.name} className="vf-weather-panel__layer">
            <div className="vf-weather-panel__layer-line">
              <span className="vf-weather-panel__muted">{layer.name}</span>
              <b>{fmt(Math.round(layer.value))} %</b>
            </div>
            <div className="vf-weather-panel__bar">
              <i style={{ width: `${Math.max(0, Math.min(100, layer.value))}%` }} />
            </div>
          </div>
        ))}
      </div>
      <div className="vf-weather-panel__hours" role="list">
        {hours.map((hour) => {
          const active = hour === current
          return (
            <button
              key={hour.time}
              type="button"
              role="listitem"
              className={
                active
                  ? 'vf-weather-panel__hour is-active'
                  : 'vf-weather-panel__hour'
              }
              onClick={() =>
                onHourSelect?.(
                  weatherHourToUtcMs(hour, forecast?.utcOffsetSeconds ?? 0),
                  hour.time.slice(0, 10),
                )
              }
            >
              <span>{hour.time.slice(11, 13)}h</span>
              <ForecastHourGlyph hour={hour} />
              <span>{fmt(Math.round(hour.cloudCover))}%</span>
            </button>
          )
        })}
      </div>
      {/* Keep weather.totalCloudsPct in sync for a11y when covers are 0. */}
      <span className="vf-weather-panel__sr-only">
        {t('viewfinder.weather.coverNote', {
          pct: String(weather.totalCloudsPct),
        })}
      </span>
    </div>
  )
}

function CustomModeBody({
  manual: base,
  weather,
  onWeatherChange,
}: {
  manual: ViewfinderWeather
  weather: WeatherControls
  onWeatherChange: (next: ViewfinderWeather) => void
}) {
  const t = useT()
  const patchLayer = (
    key: 'low' | 'mid' | 'high',
    next: WeatherCloudLayer,
  ) => onWeatherChange({ ...base, followForecast: false, [key]: next })

  return (
    <div className="vf-weather-panel__custom">
      <p className="vf-weather-panel__muted">
        {t('viewfinder.weather.customHint')}
      </p>
      <CoverSlider
        title={t('viewfinder.weather.layer.lowShort')}
        layer={weather.low}
        onChange={(low) => patchLayer('low', low)}
      />
      <CoverSlider
        title={t('viewfinder.weather.layer.midShort')}
        layer={weather.mid}
        onChange={(mid) => patchLayer('mid', mid)}
      />
      <CoverSlider
        title={t('viewfinder.weather.layer.highShort')}
        layer={weather.high}
        onChange={(high) => patchLayer('high', high)}
      />
      <details className="vf-weather-panel__advanced">
        <summary>{t('viewfinder.weather.advanced')}</summary>
        <LayerAdvanced
          title={t('viewfinder.weather.layer.low')}
          layer={weather.low}
          altMin={0.5}
          altMax={5}
          onChange={(low) => patchLayer('low', low)}
        />
        <LayerAdvanced
          title={t('viewfinder.weather.layer.mid')}
          layer={weather.mid}
          altMin={2.5}
          altMax={9}
          onChange={(mid) => patchLayer('mid', mid)}
        />
        <LayerAdvanced
          title={t('viewfinder.weather.layer.high')}
          layer={weather.high}
          altMin={5}
          altMax={14}
          onChange={(high) => patchLayer('high', high)}
        />
      </details>
    </div>
  )
}

function WeatherPanelBody({
  preparing = false,
  manual: base,
  weather,
  onWeatherChange,
  forecastStatus = 'idle',
  forecast = null,
  playheadUtcMs = null,
  onHourSelect,
}: ViewfinderWeatherControlProps) {
  const t = useT()
  const mode: 'forecast' | 'custom' = weather.followForecast
    ? 'forecast'
    : 'custom'
  const setMode = (next: 'forecast' | 'custom') => {
    onWeatherChange({
      ...base,
      followForecast: next === 'forecast',
    })
  }

  return (
    <div className="vf-weather-panel">
      <div className="vf-weather-panel__power">
        <span>{t('viewfinder.weather.simulation')}</span>
        {preparing ? (
          <span
            className="vf-weather-panel__busy"
            role="status"
            aria-live="polite"
            aria-busy="true"
            aria-label={t('viewfinder.weather.preparing')}
          >
            <span className="vf-weather-panel__spinner" aria-hidden="true" />
          </span>
        ) : (
          <label className="vf-weather-panel__switch">
            <input
              type="checkbox"
              checked={weather.enabled}
              aria-label={t('viewfinder.weather.enableVolumetric')}
              onChange={(event) =>
                onWeatherChange({ ...base, enabled: event.target.checked })
              }
            />
          </label>
        )}
      </div>

      <div
        className="vf-weather-panel__tabs"
        role="tablist"
        aria-label={t('viewfinder.weather.modeTabsAria')}
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'forecast'}
          className={mode === 'forecast' ? 'is-active' : undefined}
          onClick={() => setMode('forecast')}
        >
          {t('viewfinder.weather.modeForecast')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'custom'}
          className={mode === 'custom' ? 'is-active' : undefined}
          onClick={() => setMode('custom')}
        >
          {t('viewfinder.weather.modeCustom')}
        </button>
      </div>

      {mode === 'forecast' ? (
        <ForecastModeBody
          weather={weather}
          forecastStatus={forecastStatus}
          forecast={forecast}
          playheadUtcMs={playheadUtcMs}
          onHourSelect={onHourSelect}
          onSwitchToCustom={() => setMode('custom')}
        />
      ) : (
        <CustomModeBody
          manual={base}
          weather={weather}
          onWeatherChange={onWeatherChange}
        />
      )}

      <div className="vf-weather-panel__foot">
        <span>
          {!weather.enabled
            ? t('viewfinder.weather.footOff')
            : mode === 'forecast'
              ? t('viewfinder.weather.footForecast')
              : t('viewfinder.weather.footCustom')}
        </span>
        {weather.enabled && mode === 'forecast' ? (
          <span className="vf-weather-panel__foot-hint">
            {t('viewfinder.weather.footSimHint')}
          </span>
        ) : null}
      </div>
    </div>
  )
}

export function ViewfinderWeatherControl(props: ViewfinderWeatherControlProps) {
  const {
    open: openProp,
    onOpenChange,
    showTrigger = true,
    anchorRef,
    floatStorageKey,
    floatDefaultPos,
    embed = false,
    ...panelProps
  } = props
  const t = useT()
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const open = openProp ?? uncontrolledOpen
  const storageKey = floatStorageKey ?? FLOAT_POS_STORAGE_KEY
  const setOpen = (next: boolean) => {
    if (!next) clearFloatPos(storageKey)
    if (openProp === undefined) setUncontrolledOpen(next)
    onOpenChange?.(next)
  }
  const rootRef = useRef<HTMLDivElement | null>(null)
  const panelAnchor = anchorRef ?? rootRef
  const coach = useCoachTrigger('weather')

  useEffect(() => {
    if (open) requestCoachTip('weather')
  }, [open])

  useEffect(() => {
    const onOpen = (event: Event) => {
      const next = (event as CustomEvent<{ panel: ImmersiveScenePanelId | null }>)
        .detail?.panel
      if (next === undefined) return
      if (next === 'weather') {
        window.dispatchEvent(new Event(CLOSE_CELESTIAL_SEARCH_EVENT))
        setOpen(true)
        return
      }
      // quality / sky / null → close the dedicated weather card.
      setOpen(false)
    }
    window.addEventListener(OPEN_SCENE_PANEL_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_SCENE_PANEL_EVENT, onOpen)
    // setOpen closes over latest onOpenChange / openProp — intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openProp, onOpenChange, storageKey])

  if (embed) return open ? <WeatherPanelBody {...panelProps} /> : null

  return (
    <div
      ref={rootRef}
      className={
        showTrigger
          ? open
            ? 'vf-proj-control is-open'
            : 'vf-proj-control'
          : undefined
      }
    >
      {showTrigger ? (
        <button
          type="button"
          className={[
            'vf-proj-control__trigger',
            open ? 'is-active' : null,
            panelProps.weather.enabled ? 'is-weather-on' : null,
          ]
            .filter(Boolean)
            .join(' ')}
          aria-expanded={open}
          aria-haspopup="dialog"
          title={t('viewfinder.weather.title')}
          aria-label={t('viewfinder.weather.title')}
          data-tour-anchor="vf-weather"
          onPointerEnter={coach.onPointerEnter}
          onPointerLeave={coach.onPointerLeave}
          onClick={() => {
            if (open) {
              setOpen(false)
              return
            }
            // Opens weather and asks Réglages scène to dismiss via the same bus.
            window.dispatchEvent(
              new CustomEvent(OPEN_SCENE_PANEL_EVENT, {
                detail: { panel: 'weather' },
              }),
            )
          }}
        >
          <WeatherCloudIcon size={16} />
        </button>
      ) : null}

      <ViewfinderFloatPanel
        open={open}
        onClose={() => setOpen(false)}
        title={t('viewfinder.weather.title')}
        storageKey={storageKey}
        defaultPos={floatDefaultPos ?? DEFAULT_FLOAT_POS}
        triggerRef={panelAnchor}
        tourAnchor="vf-float-weather"
        panelDataAttrs={{ 'data-weather-panel': '' }}
      >
        <WeatherPanelBody {...panelProps} />
      </ViewfinderFloatPanel>
    </div>
  )
}

export function weatherControlsFromSettings(
  settings: ViewfinderWeather,
): WeatherControls {
  return {
    ...settings,
    totalCloudsPct: getWeatherTotalCloudCoverPct(settings),
  }
}
