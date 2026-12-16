import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { MobileRailChrome } from './MobileRailChrome'
import { LoaderProgress } from './LoaderProgress'
import { CalendarPopover } from './CalendarPopover'
import { civilClockFromUtc, civilDateFromUtc, civilDayStartUtcMs, phaseLabelFromFraction, shiftIsoDate } from './celestial'
import { useTimeZoneEngineStatus } from './useTimeZoneEngine'
import { MoonPhaseDisc } from './moonVisuals'
import { celestialObjectDisplayName, type CelestialObject } from './celestialObjects'
import { intlLocale, useLocale } from './i18n'
import { CalendarIcon, ChevronRightIcon, CompactCloseIcon } from './psIcons'
import type { AlignmentDiagnostic, AlignmentHit, AlignmentQuery, AlignmentSite, AlignmentUpdate } from './alignmentSearch'
import type { AlignmentGuideState } from './alignmentGuide'
import './alignmentFinder.css'

type Props = {
  open: boolean
  isPhone: boolean
  railWidthPx: number
  onRailWidthChange: (width: number) => void
  object: CelestialObject
  utcMs: number
  lat: number
  lon: number
  flat: boolean
  terrainPending: boolean
  terrainProgress: number
  terrainFailed: boolean
  onWindowChange: (box: AlignmentGuideState | null) => void
  getSite: (tolerance: number, signal: AbortSignal) => Promise<AlignmentSite | null>
  onClose: () => void
  onPreview: (utc: number) => void
}

const day = 86400000
const signed = (n: number) => Math.abs(n) < 0.005 ? '0.00°' : (n > 0 ? '+' : '') + n.toFixed(2) + '°'
const periods = [7, 30, 365, 0] as const

function AlignmentCard({ hit, target, date, clock, current, onPreview }: {
  hit: AlignmentHit
  target: string
  date: string
  clock: string
  current: boolean
  onPreview: Props['onPreview']
}) {
  const { t, locale } = useLocale()
  const phase = phaseLabelFromFraction(hit.illuminationFraction, hit.waxing)
  const illumination = Math.round(hit.illuminationFraction * 100)
  const angle = hit.moonSeparationDeg == null ? null : Math.round(hit.moonSeparationDeg * 10) / 10
  // Visual distance bands only, independent of the search filters.
  const band = hit.moonBelow || angle == null ? null : angle < 30 ? 'near' : angle < 60 ? 'medium' : 'far'
  return <button type="button" className="alignment-card" aria-current={current ? 'time' : undefined}
    onClick={() => onPreview(hit.utc)}>
    <span className="alignment-time">
      <strong title={t('alignment.local')}>{clock}</strong>{date}<ChevronRightIcon size={16} />
    </span>
    <span className="alignment-moon">
      <MoonPhaseDisc size={44} illuminationFraction={hit.illuminationFraction} waxing={hit.waxing} label={phase} />
      <span><b>{phase}</b>
        <span className={hit.moonBelow ? 'is-below' : undefined}>{t(hit.moonBelow ? 'alignment.below' : 'alignment.above')}</span>
      </span>
    </span>
    <span className="alignment-metrics">
      <span>{t('alignment.illumination')}
        <strong>{illumination} %</strong>
        <span className="alignment-track"><span style={{ width: illumination + '%' }} /></span>
      </span>
      {angle != null && <span data-distance={band} title={t('alignment.distanceHint')}>
        {t('alignment.separation', { target })}
        <strong>{angle.toLocaleString(intlLocale(locale))}° {band && <small>{t('alignment.' + band)}</small>}</strong>
        <span className="alignment-track"><span style={{ width: angle / 1.8 + '%' }} /></span>
      </span>}
    </span>
    <span className="alignment-stats">
      <span>Δ Az <b>{signed(hit.deltaAz)}</b></span>
      <span>Δ Alt <b>{signed(hit.above)}</b></span>
      <span>{t('alignment.sun')} <b>{hit.sun.toFixed(1)}°</b></span>
    </span>
  </button>
}

export function AlignmentFinder({ open, isPhone, railWidthPx, onRailWidthChange,
  object, utcMs, lat, lon, getSite, flat, terrainPending, terrainProgress, terrainFailed, onWindowChange, onClose, onPreview }: Props) {
  const { t, locale } = useLocale()
  const fieldDate = (date: string) => new Date(date + 'T12:00Z').toLocaleDateString(
    intlLocale(locale), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' },
  )
  const ref = useRef<HTMLDialogElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const task = useRef<AbortController | null>(null)
  const resume = useRef<((ready: boolean) => void) | null>(null)
  const place = { lat, lon }
  const zoneStatus = useTimeZoneEngineStatus()
  const [startDate, setStart] = useState(() => civilDateFromUtc(utcMs, place))
  const [period, setPeriod] = useState<number>(30)
  const [endDate, setEnd] = useState(() => shiftIsoDate(startDate, 29)!)
  const startButton = useRef<HTMLButtonElement>(null)
  const endButton = useRef<HTMLButtonElement>(null)
  const [calendar, setCalendar] = useState<{ end: boolean; year: number; month: number } | null>(null)
  const latestEnd = shiftIsoDate(startDate, 365)!
  const until = endDate < startDate || endDate > latestEnd ? shiftIsoDate(startDate, 29)! : endDate
  const toggleCalendar = (end: boolean) => {
    const [year, month] = (end ? until : startDate).split('-').map(Number)
    setCalendar(calendar?.end === end ? null : { end, year, month })
  }
  const [site, setSite] = useState<AlignmentSite | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<'terrain' | 'blocked' | 'failed' | 'dates' | null>(null)
  const [hits, setHits] = useState<AlignmentHit[] | null>(null)
  const [diagnostic, setDiagnostic] = useState<AlignmentDiagnostic>()
  const [compact, setCompact] = useState(false)
  const [limit, setLimit] = useState(12)
  const [expanded, setExpanded] = useState(true)
  const [light, setLight] = useState<AlignmentQuery['light']>(
    object.type === 'sun' || object.type === 'moon' ? 'any' : 'night',
  )
  const [tolerance, setTolerance] = useState('0.5')
  const [vertical, setVertical] = useState('0.5')
  const [offset, setOffset] = useState('0.5')
  const [maxIllumination, setMaxIllumination] = useState('')
  const [minSeparation, setMinSeparation] = useState('')
  const [belowOnly, setBelowOnly] = useState(false)
  const targetIsMoon = object.type === 'moon'
  const busy = progress != null
  const previewing = compact && isPhone && expanded
  const [profile, setProfile] = useState<AlignmentSite | null>(null)
  const showGuide = open && expanded && (!isPhone || previewing)
  useEffect(() => {
    if (!showGuide || terrainPending || terrainFailed) return
    // Sample the whole adjustable range once, never on a pointer move.
    const controller = new AbortController()
    void getSite(5, controller.signal).then(result => {
      if (!controller.signal.aborted) setProfile(result)
    }).catch(() => { if (!controller.signal.aborted) setProfile(null) })
    return () => controller.abort()
  }, [showGuide, terrainPending, terrainFailed, getSite])
  const reset = () => {
    setHits(null)
    setDiagnostic(undefined)
    setError(null)
    setLimit(12)
  }
  useEffect(() => {
    if (!showGuide || !offset || !(+offset >= 0 && +offset <= 30) ||
      !(+tolerance >= 0.05 && +tolerance <= 5 && +vertical >= 0.05 && +vertical <= 5)) return
    onWindowChange({
      offset: +offset, tolerance: +tolerance, vertical: +vertical,
      profile: terrainPending || terrainFailed ? null : profile,
      edit: busy ? undefined : next => {
        reset()
        setOffset(String(next.offset))
        setTolerance(String(next.tolerance))
        setVertical(String(next.vertical))
      },
    })
    return () => onWindowChange(null)
  }, [showGuide, offset, tolerance, vertical, onWindowChange, profile, terrainPending, terrainFailed, busy])
  const loadingTerrain = terrainPending && !terrainFailed
  useEffect(() => {
    if (!loadingTerrain) resume.current?.(!terrainFailed)
  }, [loadingTerrain, terrainFailed])
  useEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    if (isPhone && !previewing) dialog.showModal()
    else dialog.show()
    return () => dialog.close()
  }, [open, isPhone, previewing])
  useEffect(() => () => task.current?.abort(), [open])
  useEffect(() => {
    if (!open) {
      setCompact(false)
      setProgress(null)
      if (hits == null) setStart(civilDateFromUtc(utcMs, { lat, lon }))
    }
  }, [open, utcMs, lat, lon, hits])
  const zonePlaceRef = useRef({ utcMs, lat, lon, hits })
  zonePlaceRef.current = { utcMs, lat, lon, hits }
  useEffect(() => {
    const current = zonePlaceRef.current
    if (current.hits != null) return
    setStart(civilDateFromUtc(current.utcMs, { lat: current.lat, lon: current.lon }))
  }, [zoneStatus])
  if (!open) return null

  const stop = () => {
    task.current?.abort()
    setProgress(null)
  }
  const close = () => { setCalendar(null); stop(); onClose() }
  const search = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || terrainFailed) return
    reset()
    const start = civilDayStartUtcMs(startDate, place)
    const endDate = period ? shiftIsoDate(startDate, period) : shiftIsoDate(until, 1)
    const end = endDate ? civilDayStartUtcMs(endDate, place) : start
    if (!Number.isFinite(end - start) || end <= start || end - start > 366 * day) {
      setError('dates')
      return
    }
    const controller = new AbortController()
    task.current = controller
    const { signal } = controller
    setProgress(0)
    const fail = (error: unknown) => {
      if (signal.aborted) return
      console.error('Alignment search failed', error)
      setError('failed')
      stop()
    }
    try {
      if (loadingTerrain) {
        const ready = await new Promise<boolean>(resolve => {
          resume.current = resolve
          signal.addEventListener('abort', () => resolve(false), { once: true })
        })
        resume.current = null
        if (signal.aborted) return
        if (!ready) {
          stop()
          return
        }
      }
      const current = await getSite(Number(tolerance), signal)
      if (signal.aborted) return
      setSite(current)
      if (!current || current.foregroundBlocked) {
        setError(current ? 'blocked' : 'terrain')
        stop()
        return
      }
      const worker = new Worker(new URL('./alignmentSearch.worker.ts', import.meta.url), { type: 'module' })
      signal.addEventListener('abort', () => worker.terminate(), { once: true })
      worker.onerror = event => fail(event.message || event)
      worker.onmessageerror = fail
      worker.onmessage = ({ data }: MessageEvent<AlignmentUpdate>) => {
        if (signal.aborted) return
        if (data.hits) {
          bodyRef.current?.scrollTo(0, 0)
          setHits(data.hits)
          setDiagnostic(data.diagnostic)
          setExpanded(!data.hits.length)
          stop()
        } else setProgress(data.progress)
      }
      worker.postMessage({
        site: current, object, start, end, tolerance: Number(tolerance),
        vertical: Number(vertical), offset: Number(offset), light,
        maxMoonIlluminationPct: maxIllumination === '' ? undefined : Number(maxIllumination),
        minMoonSeparationDeg: targetIsMoon || minSeparation === '' ? undefined : Number(minSeparation),
        moonBelowOnly: !targetIsMoon && belowOnly,
      } satisfies AlignmentQuery)
    } catch (error) { fail(error) }
  }
  const target = object.catalogIds.messier ? 'M' + object.catalogIds.messier : celestialObjectDisplayName(object)
  const dateLabel = (utc: number) => new Date(civilDateFromUtc(utc, place) + 'T12:00Z')
    .toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  return createPortal(
    <dialog ref={ref} className={`my-events-rail alignment${isPhone ? ' is-phone' : ''}${previewing ? ' is-previewing' : ''}`} aria-labelledby="alignment-title"
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key !== 'Escape') return
        e.preventDefault()
        if (calendar) setCalendar(null)
        else if (previewing) setCompact(false)
        else close()
      }}
      onCancel={close}>
      <MobileRailChrome onClose={close} sheetClassName="my-events-rail__sheet"
        desktopWidthPx={railWidthPx} onDesktopWidthChange={onRailWidthChange}>
        <header className="my-events-rail__header">
          <div>
            <h2 className="my-events-rail__title" id="alignment-title">{t('alignment.title')}</h2>
            <span>{celestialObjectDisplayName(object)}</span> · {t('landscape.title')}
            {site && <> · {(site.meters / 1000).toFixed(2)} km · {site.az.toFixed(1)}° · {signed(site.alt)}</>}
          </div>
          <button className="my-events-rail__close" type="button" aria-label={t('landscape.close')} onClick={close}><CompactCloseIcon /></button>
        </header>
        <div ref={bodyRef} className="my-events-rail__body">
          {previewing && <div className="alignment-preview">
            <p>{t('alignment.handles')}</p>
            {([
              ['offset', offset, setOffset, 0, 30],
              ['horizontal', tolerance, setTolerance, 0.05, 5],
              ['vertical', vertical, setVertical, 0.05, 5],
            ] as const).map(([name, value, set, min, max]) =>
              <label key={name} className={'alignment-' + name}>{t('alignment.' + name)}
                <input type="range" min={min} max={max} step="0.01" value={value}
                  onChange={event => { reset(); set(event.target.value) }} />
                <b>{value}°</b>
              </label>)}
            <button type="button" onClick={() => setCompact(false)}>{t('alignment.settings')}</button>
          </div>}
          {diagnostic && <div className="alignment-diagnostic" role="status">
            <strong>{t('alignment.empty')}</strong>
            <p>{t('alignment.miss.' + diagnostic.reason, {
              target, gap: 'gap' in diagnostic ? diagnostic.gap.toLocaleString(intlLocale(locale), { maximumFractionDigits: diagnostic.gap < 0.01 ? 3 : 2 }) : '',
            })}</p>
            {'above' in diagnostic && <p>
              {t('alignment.miss.height', { height: signed(diagnostic.above).replace('.', locale === 'fr' ? ',' : '.') })}
              {' '}{t(diagnostic.above < 0 && site && site.alt > 0 ? 'alignment.miss.back' :
                diagnostic.reason === 'low' ? 'alignment.miss.lower' : 'alignment.miss.raise')}
            </p>}
          </div>}
          {!!hits?.length && <button className="alignment-settings" type="button" aria-expanded={expanded}
            aria-controls="alignment-settings" onClick={() => setExpanded(!expanded)}>
            {t('alignment.settings')} <ChevronRightIcon size={16} />
          </button>}
          <form id="alignment-settings" hidden={!expanded} onSubmit={search} onChange={reset}>
            <fieldset disabled={busy}>
              <div className="alignment-dates">
                <label>{t('alignment.from')}
                  <button type="button" className="alignment-date" ref={startButton}
                    aria-haspopup="dialog" aria-expanded={calendar?.end === false} onClick={() => toggleCalendar(false)}>
                    {fieldDate(startDate)} <CalendarIcon />
                  </button>
                </label>
                <label>{t('alignment.range')}<select value={period} onChange={e => setPeriod(Number(e.target.value))}>
                  {periods.map(n => <option key={n} value={n}>{n ? n + ' ' + t('alignment.days') : t('alignment.custom')}</option>)}
                </select></label>
                {!period && <label className="alignment-wide">{t('alignment.until')}
                  <button type="button" className="alignment-date" ref={endButton}
                    aria-haspopup="dialog" aria-expanded={calendar?.end === true} onClick={() => toggleCalendar(true)}>
                    {fieldDate(until)} <CalendarIcon />
                  </button>
                </label>}
                <label className="alignment-wide">{t('alignment.light')}<select value={light} onChange={e => setLight(e.target.value as AlignmentQuery['light'])}>
                  {(['any','blue','dark','night'] as const).map(k => <option key={k} value={k}>{t('alignment.' + k)}</option>)}
                </select></label>
              </div>
              <div className="alignment-angles">
                <label className="alignment-wide">{t('alignment.offset')}<input type="number" step="0.01" min="0" max="30" required
                  value={offset} onChange={e => setOffset(e.target.value)} /></label>
                <label className="alignment-horizontal">↔ {t('alignment.horizontal')}<input type="number" step="0.01" min="0.05" max="5" required
                  value={tolerance} onChange={e => setTolerance(e.target.value)} /></label>
                <label className="alignment-vertical">↕ {t('alignment.vertical')}<input type="number" step="0.01" min="0.05" max="5" required
                  value={vertical} onChange={e => setVertical(e.target.value)} /></label>
              </div>
              {!isPhone && <p>{t('alignment.handles')}</p>}
              {isPhone && <button type="button" className="alignment-open" onClick={() => {
                setCalendar(null)
                setCompact(true)
                bodyRef.current?.scrollTo(0, 0)
              }}>{t('alignment.showZone')}</button>}
              <details className="alignment-lunar">
                <summary>{t('alignment.moonFilters')}{(maxIllumination || minSeparation || belowOnly) && ' •'}</summary>
                <div className="alignment-angles">
                  <label className={targetIsMoon ? 'alignment-wide' : undefined}>{t('alignment.maxIllumination')}
                    <input type="number" min="0" max="100" step="any" placeholder="100"
                      value={maxIllumination} onChange={e => setMaxIllumination(e.target.value)} />
                  </label>
                  {!targetIsMoon && <>
                    <label>{t('alignment.minSeparation', { target })}
                      <input type="number" min="0" max="180" step="any" placeholder="0"
                        value={minSeparation} onChange={e => setMinSeparation(e.target.value)} />
                    </label>
                    <label className="alignment-wide alignment-below">
                      <input type="checkbox" checked={belowOnly} onChange={e => setBelowOnly(e.target.checked)} />
                      {t('alignment.belowOnly')}
                    </label>
                  </>}
                </div>
              </details>
            </fieldset>
            <p>{t(flat ? 'alignment.flat' : 'alignment.note')}</p>
            {terrainFailed && <p role="alert">{t('immersive.terrain.loadFailed')}</p>}
            {loadingTerrain && <>
              <p role="status">{t(busy ? 'alignment.queued' : 'alignment.loading')}</p>
              <div className="alignment-running">
                <LoaderProgress progress={terrainProgress} label={t('alignment.loading')} />
                {Math.round(terrainProgress * 100)} %
                {busy && <button type="button" onClick={stop}>{t('common.cancel')}</button>}
              </div>
            </>}
            {busy ? !loadingTerrain && <div className="alignment-running">
              <LoaderProgress progress={progress} label={t('alignment.search')} />
              {Math.round(progress * 100)} %
              <button type="button" onClick={stop}>{t('common.cancel')}</button>
            </div> : <button className="alignment-open" type="submit" disabled={terrainFailed}>
              <CalendarIcon />{t(loadingTerrain ? 'alignment.queue' : 'alignment.search')}
            </button>}
          </form>
          {error && <p role="alert">{t('alignment.' + error)}</p>}
          {hits && !diagnostic && <section>
            <strong role="status">{hits.length ? t('alignment.results') + ' · ' + hits.length : t('alignment.empty')}</strong>
            {!!hits.length && <>
              <p>{t('alignment.preview')}</p>
              {hits.slice(0, limit).map(hit => <AlignmentCard key={hit.utc} hit={hit}
                target={target} date={dateLabel(hit.utc)} clock={civilClockFromUtc(hit.utc, place)}
                current={Math.floor(utcMs / 1000) === Math.floor(hit.utc / 1000)} onPreview={onPreview} />)}
              {hits.length > limit && <button className="alignment-open" onClick={() => setLimit(limit + 24)}>{t('alignment.more')}</button>}
            </>}
          </section>}
        </div>
      </MobileRailChrome>
      {calendar && <CalendarPopover
        open placement="date" label={t(calendar.end ? 'alignment.until' : 'alignment.from')}
        anchorRef={calendar.end ? endButton : startButton}
        selectedDate={calendar.end ? until : startDate}
        min={calendar.end ? startDate : '1900-01-01'}
        max={calendar.end ? latestEnd : '2199-12-31'}
        year={calendar.year} month={calendar.month}
        onMonthChange={(year, month) => setCalendar({ ...calendar, year, month })}
        onClose={() => setCalendar(null)}
        onSelectDate={date => {
          reset()
          if (calendar.end) setEnd(date)
          else setStart(date)
          setCalendar(null)
          const trigger = calendar.end ? endButton : startButton
          trigger.current?.focus()
        }}
      />}
    </dialog>, document.body,
  )
}
