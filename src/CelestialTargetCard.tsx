import { useMemo } from 'react'
import { createPortal } from 'react-dom'
import {
  buildObjectLiveInfo,
  celestialObjectDisplayName,
  horizonNote,
  typeLabel,
  type CelestialObject,
} from './celestialObjects'
import { phaseLabelFromFraction } from './celestial'
import { sampleMoonSkyAt } from './skySamples'
import type { TelescopeObservation } from './TelescopeInspector'
import { useLocale, useT } from './i18n'
import { AlignmentIcon, CalendarIcon } from './psIcons'
import { AltitudeCurve } from './SkySearchPreview'
import { OPERATE_PHONE_MQ, useMatchMedia } from './useMatchMedia'

type CelestialTargetCardProps = {
  object: CelestialObject
  date: string
  playheadUtcMs: number
  lat: number
  lon: number
  elevationM: number
} & ({
  onPick: () => void
} | {
  onPick?: never
  canCenter: boolean
  targetLocked: boolean
  onToggleTargetLock: () => void
  onCenter: () => void
  onClose: () => void
  onMinimize: () => void
  onInspect: (observation: TelescopeObservation) => void
  onFind?: () => void
})

function formatDeg(value: number, digits = 1): string {
  const sign = value >= 0 ? '+' : '−'
  return `${sign}${Math.abs(value).toFixed(digits)}°`
}

function formatAz(value: number): string {
  const wrapped = ((value % 360) + 360) % 360
  return `${wrapped.toFixed(1)}°`
}

function catalogIdLine(object: CelestialObject): string | null {
  const parts: string[] = []
  const { hip, messier, ngc, ic, iau } = object.catalogIds
  if (messier != null) parts.push(`M${messier}`)
  if (ngc) parts.push(ngc)
  if (ic) parts.push(ic)
  if (hip != null) parts.push(`HIP ${hip}`)
  if (iau && object.type === 'constellation') parts.push(iau)
  const extras = object.aliases
    .filter((a) => a !== object.name && a !== celestialObjectDisplayName(object))
    .slice(0, 3)
  for (const a of extras) {
    if (!parts.includes(a)) parts.push(a)
  }
  return parts.length ? parts.join(' · ') : null
}

function visibilityStatusLabel(
  status: ReturnType<typeof buildObjectLiveInfo>['visibility']['status'],
  t: ReturnType<typeof useT>,
): string {
  switch (status) {
    case 'circumpolar':
      return t('celestial.target.status.circumpolar')
    case 'never_rises':
      return t('celestial.target.status.never')
    case 'unknown':
      return t('celestial.target.status.unknown')
    default:
      return t('celestial.target.status.riseSet')
  }
}

/** Lucide-style crosshair — lock view on the selected target. */
function TargetLockIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </svg>
  )
}

export function CelestialTargetCard(props: CelestialTargetCardProps) {
  const { object, date, playheadUtcMs, lat, lon, elevationM } = props
  const t = useT()
  const isPhone = useMatchMedia(OPERATE_PHONE_MQ)
  const info = useMemo(
    () =>
      buildObjectLiveInfo(object, date, playheadUtcMs, lat, lon, elevationM),
    [object, date, playheadUtcMs, lat, lon, elevationM],
  )

  const { locale } = useLocale()
  const sample = useMemo(() => object.type === 'moon' || object.type === 'sun' ? sampleMoonSkyAt({
    latitude: lat, longitude: lon, elevationMeters: elevationM, utcMs: playheadUtcMs,
  }) : null, [object.type, lat, lon, elevationM, playheadUtcMs])
  const moon = object.type === 'moon' ? sample : null
  const phase = moon && phaseLabelFromFraction(moon.illuminationFraction, moon.waxing)
  const ids = moon ? null : catalogIdLine(object)
  const belowHorizon =
    info.position != null && info.position.altitudeDeg < 0
  const pitchClamped =
    info.position != null && Math.abs(info.position.altitudeDeg) > 85
  const canAim = !props.onPick && props.canCenter && info.position != null && !pitchClamped

  const card = (
    <aside
      className={
        props.onPick ? 'sky-preview' : isPhone ? 'celestial-target celestial-target--sheet' : 'celestial-target'
      }
      aria-label={t('celestial.target.aria')}
    >
      <header className="celestial-target__header">
        <div className="celestial-target__titles">
          <p className="celestial-target__type">
            {phase ?? typeLabel(object.type)}
          </p>
          <h2 className="celestial-target__name">{celestialObjectDisplayName(object)}</h2>
          {ids ? <p className="celestial-target__ids">{ids}</p> : null}
        </div>
        {!props.onPick && <>
        <button
          type="button"
          className="celestial-target__close"
          aria-label={t('celestial.target.minimize')}
          title={t('celestial.target.minimize')}
          onClick={props.onMinimize}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
        <button
          type="button"
          className="celestial-target__close"
          aria-label={t('celestial.target.close')}
          title={t('celestial.target.close')}
          onClick={props.onClose}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              d="M4 4l8 8M12 4l-8 8"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
        </>}
      </header>

      <dl className={moon ? 'celestial-target__grid celestial-target__grid--moon' : 'celestial-target__grid'}>
        {object.mag != null ? (
          <div>
            <dt>{t('celestial.target.mag')}</dt>
            <dd>{object.mag.toFixed(1)}</dd>
          </div>
        ) : null}
        {info.constellationLabel ? (
          <div>
            <dt>{t('celestial.target.constellation')}</dt>
            <dd>{info.constellationLabel}</dd>
          </div>
        ) : null}
        {info.position ? (
          <>
            <div>
              <dt>{t('celestial.target.azimuth')}</dt>
              <dd>{formatAz(info.position.azimuthDeg)}</dd>
            </div>
            <div>
              <dt>{t('celestial.target.altitude')}</dt>
              <dd>{formatDeg(info.position.altitudeDeg)}</dd>
            </div>
          </>
        ) : (
          <div className="celestial-target__span">
            <dt>{t('celestial.target.position')}</dt>
            <dd>{t('celestial.target.unavailable')}</dd>
          </div>
        )}
        {moon && (
          <div>
            <dt>{t('alignment.illumination')}</dt>
            <dd className="celestial-target__illumination">
              {moon.illuminationFraction.toLocaleString(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })}
            </dd>
          </div>
        )}
      </dl>

      <section className="celestial-target__vis" aria-label={t('celestial.target.visAria')}>
        {info.position && <AltitudeCurve target={object} utc={playheadUtcMs} lat={lat} lon={lon} elevationM={elevationM} large/>}
        <p className="celestial-target__vis-status">
          {visibilityStatusLabel(info.visibility.status, t)}
        </p>
        <div className="celestial-target__vis-times">
          <div>
            <span>{t('celestial.target.rise')}</span>
            <strong>
              {info.visibility.rise?.datetimeLocal ??
                (info.visibility.status === 'circumpolar'
                  ? '—'
                  : info.visibility.status === 'never_rises'
                    ? '—'
                    : '—')}
            </strong>
          </div>
          <div>
            <span>{t('celestial.target.culmination')}</span>
            <strong>{info.visibility.culmination?.datetimeLocal ?? '—'}</strong>
          </div>
          <div>
            <span>{t('celestial.target.set')}</span>
            <strong>
              {info.visibility.set?.datetimeLocal ??
                (info.visibility.status === 'circumpolar' ? '—' : '—')}
            </strong>
          </div>
        </div>
        {object.type === 'constellation' ? (
          <p className="celestial-target__note">
            {t('celestial.target.constNote')}
          </p>
        ) : null}
        <p className="celestial-target__note">{horizonNote()}</p>
        {info.visibility.multiplePassages ? (
          <p className="celestial-target__note">
            {t('celestial.target.multiPass')}
          </p>
        ) : null}
      </section>

      {belowHorizon ? (
        <p className="celestial-target__warn" role="status">
          {t('celestial.target.belowHorizon')}
          {pitchClamped ? ` ${t('celestial.target.pitchClamp')}` : ''}.
        </p>
      ) : null}

      {props.onPick ? (
        <button type="button" className="celestial-target__center sky-preview-select" onClick={props.onPick}>
          {t('celestial.target.openView')}
        </button>
      ) : <>
      <div className="celestial-target__actions">
        <button
          type="button"
          className={
            props.targetLocked
              ? 'celestial-target__lock is-locked'
              : 'celestial-target__lock'
          }
          disabled={!canAim && !props.targetLocked}
          aria-pressed={props.targetLocked}
          title={
            props.targetLocked
              ? t('celestial.target.unlockTitle')
              : t('celestial.target.lockTitle')
          }
          aria-label={
            props.targetLocked
              ? t('celestial.target.unlock')
              : t('celestial.target.lock')
          }
          onClick={props.onToggleTargetLock}
        >
          <TargetLockIcon />
        </button>
        <button
          type="button"
          className="celestial-target__center"
          disabled={!canAim}
          onClick={props.onCenter}
        >
          {t('celestial.target.center')}
        </button>
      </div>
      {(sample || props.onFind) && (
        <div className="alignment-entry">
          {sample && (
            <button type="button" aria-haspopup="dialog" className={moon ? 'moon-inspect-trigger' : 'sun-inspect-trigger'}
              onClick={() => props.onInspect({ body: moon ? 'moon' : 'sun', lat, lon, elevationM, utcMs: playheadUtcMs, sample })}>
              <AlignmentIcon size={17} />{t('viewfinder.sky.examine')}
            </button>
          )}
          {props.onFind && <button type="button" onClick={props.onFind}>
            <CalendarIcon />{t('alignment.title')}
          </button>}
        </div>
      )}
      </>}
    </aside>
  )

  if (props.onPick || !isPhone) return card
  if (typeof document === 'undefined') return null
  // Body, not `.immersive`: that host is z-index 5, so the sheet stayed under
  // the map-dock info button (z-index 10) on the phone half map.
  return createPortal(card, document.body)
}
