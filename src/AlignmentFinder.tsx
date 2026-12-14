import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { MobileRailChrome } from './MobileRailChrome'
import { CalendarPopover } from './CalendarPopover'
import { civilClockFromUtc, civilDateFromUtc, civilDayStartUtcMs, shiftIsoDate } from './celestial'
import { celestialObjectDisplayName, type CelestialObject } from './celestialObjects'
import { intlLocale, useLocale } from './i18n'
import { CalendarIcon, ChevronRightIcon, CompactCloseIcon } from './psIcons'
import type { AlignmentHit, AlignmentQuery, AlignmentSite, AlignmentUpdate } from './alignmentSearch'
import './alignmentFinder.css'

type Props = {
  open: boolean
  isPhone: boolean
  railWidthPx: number
  onRailWidthChange: (width: number) => void
  object: CelestialObject
  utcMs: number
  lon: number
  flat: boolean
  getSite: (tolerance: number, signal: AbortSignal) => Promise<AlignmentSite | null>
  onClose: () => void
  onPreview: (utc: number) => void
}

const day = 86400000
const signed = (n: number) => Math.abs(n) < 0.005 ? '0.00°' : (n > 0 ? '+' : '') + n.toFixed(2) + '°'
const periods = [7, 30, 365, 0] as const

export function AlignmentFinder({ open, isPhone, railWidthPx, onRailWidthChange,
  object, utcMs, lon, getSite, flat, onClose, onPreview }: Props) {
  const { t, locale } = useLocale()
  const fieldDate = (date: string) => new Date(date + 'T12:00Z').toLocaleDateString(
    intlLocale(locale), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' },
  )
  const ref = useRef<HTMLDialogElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const task = useRef<AbortController | null>(null)
  const [startDate, setStart] = useState(() => civilDateFromUtc(utcMs, lon))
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
  const [limit, setLimit] = useState(12)
  const [expanded, setExpanded] = useState(true)
  const [light, setLight] = useState<AlignmentQuery['light']>(
    object.type === 'sun' || object.type === 'moon' ? 'any' : 'night',
  )
  const [tolerance, setTolerance] = useState('0.5')
  const [vertical, setVertical] = useState('0.5')
  const [offset, setOffset] = useState('0.5')
  const busy = progress != null
  useEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    if (isPhone) dialog.showModal()
    else dialog.show()
    return () => dialog.close()
  }, [open, isPhone])
  useEffect(() => () => task.current?.abort(), [open])
  useEffect(() => {
    if (!open && hits == null) setStart(civilDateFromUtc(utcMs, lon))
  }, [open, utcMs, lon, hits])
  if (!open) return null

  const stop = () => {
    task.current?.abort()
    setProgress(null)
  }
  const close = () => { setCalendar(null); stop(); onClose() }
  const reset = () => {
    setHits(null)
    setError(null)
    setLimit(12)
  }
  const search = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    reset()
    const start = civilDayStartUtcMs(startDate, lon)
    const end = period ? start + day * period : civilDayStartUtcMs(until, lon) + day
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
          setExpanded(!data.hits.length)
          stop()
        } else setProgress(data.progress)
      }
      worker.postMessage({
        site: current, object, start, end, tolerance: Number(tolerance),
        vertical: Number(vertical), offset: Number(offset), light,
      } satisfies AlignmentQuery)
    } catch (error) { fail(error) }
  }
  const dateLabel = (utc: number) => new Date(civilDateFromUtc(utc, lon) + 'T12:00Z')
    .toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  return createPortal(
    <dialog ref={ref} className={`my-events-rail alignment${isPhone ? ' is-phone' : ''}`} aria-labelledby="alignment-title"
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key !== 'Escape') return
        e.preventDefault()
        if (calendar) setCalendar(null)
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
                <label>{t('alignment.horizontal')}<input type="number" step="0.01" min="0.05" max="5" required
                  value={tolerance} onChange={e => setTolerance(e.target.value)} /></label>
                <label>{t('alignment.vertical')}<input type="number" step="0.01" min="0.05" max="5" required
                  value={vertical} onChange={e => setVertical(e.target.value)} /></label>
              </div>
            </fieldset>
            <p>{t(flat ? 'alignment.flat' : 'alignment.note')}</p>
            {busy ? <div className="alignment-running">
              <progress value={progress} max="1" />{Math.round(progress * 100)} %
              <button type="button" onClick={stop}>{t('common.cancel')}</button>
            </div> : <button className="alignment-open" type="submit"><CalendarIcon />{t('alignment.search')}</button>}
          </form>
          {error && <p role="alert">{t('alignment.' + error)}</p>}
          {hits && <section>
            <strong role="status">{hits.length ? t('alignment.results') + ' · ' + hits.length : t('alignment.empty')}</strong>
            {!!hits.length && <>
              <p>{t('alignment.preview')}</p>
              <div className="alignment-row"><span>{t('alignment.local')}</span><span>Δ Az</span><span>Δ Alt</span><span>{t('alignment.sun')}</span></div>
              {hits.slice(0, limit).map(hit => <button type="button" key={hit.utc} className="alignment-row"
                aria-current={Math.floor(utcMs / 1000) === Math.floor(hit.utc / 1000) ? 'time' : undefined}
                onClick={() => onPreview(hit.utc)}>
                <span>{dateLabel(hit.utc)}<b>{civilClockFromUtc(hit.utc, lon)}</b></span>
                <span>{signed(hit.deltaAz)}</span><span>{signed(hit.above)}</span>
                <span>{hit.sun.toFixed(1)}°</span><ChevronRightIcon size={14} />
              </button>)}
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
