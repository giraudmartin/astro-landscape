import { useEffect, useId, useRef, useState } from 'react'
import { civilClockFromUtc, civilDateFromUtc, type CivilPlace } from './celestial'
import { earthShadow } from './lunarEclipse'
import { eclipsePhase, type EclipseDay } from './eclipseTimeline'
import { useLocale } from './i18n'
import { sampleMoonSkyAt } from './skySamples'
import { solarEclipse } from './solarEclipse'

type Props = {
  day: NonNullable<EclipseDay>
  civil: CivilPlace | null
  lat: number
  lon: number
  elevationM: number
  utcMs: number
  onSelect: (time: number) => void
}

export function EclipseLegend({ day, civil, lat, lon, elevationM, utcMs, onSelect }: Props) {
  const { t, locale } = useLocale()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const phase = eclipsePhase(day, utcMs)
  const { contacts, kind } = day
  const lunar = day.body === 'moon'
  const title = t(lunar ? 'timeline.eclipse.lunar' : 'timeline.eclipse.title')
  const center = Math.floor(contacts.length / 2)
  const duration = Math.round((contacts[center + 1].utcMs - contacts[center - 1].utcMs) / 1000)
  const sample = phase && sampleMoonSkyAt({ latitude: lat, longitude: lon, elevationMeters: elevationM, utcMs })
  const below = sample && (lunar ? sample.altitudeApparentDeg : sample.sunAltitudeDeg) < 0
  const coverage = sample && Math.min(phase === 'total' ? 100 : 99.9,
    Math.round(1000 * (lunar ? earthShadow(utcMs).covered : 1 - solarEclipse(sample).light)) / 10)

  function close() {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])

  return (
    <div className="eclipse-legend" ref={root}>
      <button type="button" className="eclipse-trigger" ref={trigger}
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        <i aria-hidden="true" />
        {title}
        {phase && ` · ${t(`timeline.eclipse.${phase}`)}`}
        {sample && (below ? ' ↓' : phase !== 'penumbral' && ` · ${coverage?.toLocaleString(locale)} %`)}
        <span aria-hidden="true">{open ? '▾' : '▴'}</span>
      </button>
      {open && (
        <section className="eclipse-panel" id={id} aria-label={title}>
          <div className="eclipse-heading">
            {lunar ? t(`timeline.eclipse.${kind}Moon`) : t(`timeline.eclipse.${kind}Title`)}
            <button type="button" aria-label={t('timeline.eclipse.close')} onClick={close}>×</button>
          </div>
          <div className="eclipse-contacts">
            {contacts.map(({ id: key, utcMs: time, altitude }) => {
              const label = kind === 'annular' && (key === 'c2' || key === 'c3')
                ? t(`timeline.eclipse.${key}Ring`) : t(`timeline.eclipse.${key}`)
              return (
                <button key={key} type="button" aria-current={Math.abs(utcMs - time) < 500 ? 'time' : undefined}
                  onClick={() => { onSelect(time); close() }}>
                  <b>{key === 'peak' ? '◆' : key.toUpperCase()}</b>
                  {label}
                  <time dateTime={new Date(time).toISOString()}>
                    {altitude < 0 && <span title={t(lunar ? 'timeline.eclipse.belowMoon' : 'timeline.eclipse.below')}>↓ </span>}
                    {civilDateFromUtc(time, civil) !== civilDateFromUtc(utcMs, civil) && (time > utcMs ? '+1 ' : '−1 ')}
                    {civilClockFromUtc(time, civil)}
                  </time>
                </button>
              )
            })}
          </div>
          <div className="eclipse-duration">
            {lunar && kind === 'partial' ? t('timeline.eclipse.umbralDuration') : t(`timeline.eclipse.${kind}Duration`)}
            <strong>
              {duration >= 3600 && `${Math.floor(duration / 3600)} h `}
              {Math.floor(duration / 60) % 60} min {duration % 60} s
            </strong>
          </div>
        </section>
      )}
    </div>
  )
}
