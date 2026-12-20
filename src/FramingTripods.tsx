import { useEffect, useRef } from 'react'
import { FramingThumb } from './FramingThumb'
import type { TripodSite } from './framingGroundMarker'
import { framingNightGroupDay, framingCoordsLabel, framingTypeBadgeLabel, type PersonalFraming } from './personalFramings'
import { intlLocale, useLocale } from './i18n'
import { CompactCloseIcon } from './psIcons'
import './framingTripods.css'

export function TripodShots({ sites, activeId, close, pick }: {
  sites: TripodSite[]
  activeId?: string
  close: () => void
  pick: (shot: PersonalFraming) => void
}) {
  const { t, locale } = useLocale()
  const nights = new Set(sites.flatMap(site => site.shots.map(row => framingNightGroupDay(row.peakLocal))))
  const date = nights.size > 1 ? new Intl.DateTimeFormat(intlLocale(locale), {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }) : null
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  const n = sites.reduce((sum,site) => sum + site.shots.length, 0)
  return <dialog ref={dialog} className="tripod-shots" aria-labelledby="tripod-title"
    onCancel={close} onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div>
      <header><strong id="tripod-title">{t(n === 1 ? 'framings.countOne' : 'framings.countOther', { n })}</strong>
        <button type="button" aria-label={t('common.close')} onClick={close}><CompactCloseIcon /></button>
      </header>
      {sites.map(site => <section key={site.shots[0]!.id}>
        <p>{framingCoordsLabel(site.lat, site.lon)}</p>
        {site.shots.map(row => <button key={row.id} type="button" aria-current={row.id === activeId}
          onClick={() => { close(); pick(row) }}>
          <FramingThumb thumbId={row.thumbId} view={row.view} />
          <span><b>{row.name}</b><small>{framingTypeBadgeLabel(row.view)} · {row.view.focalMm} mm</small></span>
          <time dateTime={row.peakUtc}>
            {date && <small>{date.format(new Date(row.peakLocal.slice(0, 10) + 'T12:00:00Z'))}</small>}
            {row.peakLocal.slice(11,16)}{'utcFallback' in row && row.utcFallback ? ' UTC' : ''}</time>
        </button>)}
      </section>)}
    </div>
  </dialog>
}
