import { useEffect, useMemo, useRef, useState } from 'react'
import { intlLocale, useLocale, useT } from './i18n'
import { haversineKm } from './haversine'
import { MobileRailChrome } from './MobileRailChrome'
import { requestCoachTip } from './onboarding/coach/coachEvents'
import { useCoachTrigger } from './onboarding/coach/useCoachTrigger'
import { filterLibrary, initialFilters, upcomingGroups } from './framingLibrary'
import { FramingThumb } from './FramingThumb'
import { shiftIsoDate } from './celestial'
import { civilClockAuthoritative } from './timeZone'
import {
  framingCoordsLabel,
  framingDetails, framingTypeLabel, shotStatuses, type FramingDetails,
  framingAngleSummary,
  framingNightLabel,
  framingTypeBadgeLabel,
  framingViewSummary,
  groupFramingsByNight,
  type framingForDisplay,
  type PersonalFraming,
} from './personalFramings'
import { CalendarIcon, ClockIcon, CompactCloseIcon, FramingsFocusIcon, SaveIcon } from './psIcons'

export type FramingsPanelMode = 'map' | 'immersive'

export type FramingsEditorDraft = FramingDetails & Pick<
  PersonalFraming,
  | 'name'
  | 'peakLocal'
  | 'peakUtc'
  | 'localDate'
  | 'lat'
  | 'lon'
  | 'heightM'
  | 'view'
  | 'spotId'
  | 'spotName'
> & { id?: string; attachId?: string; newSpotName?: string }

type SpotOption = { id: string; label: string }

type DisplayFraming = ReturnType<typeof framingForDisplay>

type FramingsPanelProps = {
  open: boolean
  onClose: () => void
  mode: FramingsPanelMode
  showTripods: boolean
  onTripodsChange: (visible: boolean) => void
  framings: DisplayFraming[]
  onPreview: (row: PersonalFraming) => void
  counts: ReadonlyMap<string, number>
  spotOptions: SpotOption[]
  savedSpots: { id: string; name: string; lat: number; lon: number }[]
  dockGroup: Set<string> | null
  filterSpotId: string
  onFilterSpotIdChange: (id: string) => void
  currentSpotId: string | null
  currentSpotName: string | null
  movedM: number
  onOpenCapture: (framing: PersonalFraming) => void
  nearbySpot: { spot: { name: string }; distanceM: number } | null
  display: 'list' | 'calendar'
  onDisplayChange: (display: 'list' | 'calendar') => void
  calendarDay: string
  onCalendarDayChange: (day: string) => void
  calendarMonth: string
  onCalendarMonthChange: (month: string) => void
  activeId: string | null
  activeCapture?: PersonalFraming
  onDeselect: () => void
  changed: boolean
  onUpdateCapture: () => void
  canSaveCurrent: boolean
  onRequestSaveCurrent: () => void
  editor: FramingsEditorDraft | null
  onEditorChange: (draft: FramingsEditorDraft | null) => void
  onSubmitEditor: (draft: FramingsEditorDraft) => void
  onDeleteFraming: (id: string) => void
  onRestore: (framing: PersonalFraming) => void
  onEdit: (framing: PersonalFraming) => void
  railWidthPx?: number
  onRailWidthChange?: (widthPx: number) => void
}

function SquarePenIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z" />
    </svg>
  )
}

function RestoreIcon() {
  return (
    <svg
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
      <path d="M3 4v6h6" />
      <path d="M3.3 10a9 9 0 1 1 1.6 7.5" />
    </svg>
  )
}

function SortOrderIcon({ newest }: { newest: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="15"
      height="15"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4.5 3.5v9"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d={newest ? 'M2.5 10.5 4.5 12.5 6.5 10.5' : 'M2.5 5.5 4.5 3.5 6.5 5.5'}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9 4.5h4.5M9 8h3.2M9 11.5h2"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        opacity={newest ? 0.95 : 0.55}
      />
    </svg>
  )
}

function ListIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 6h13" />
      <path d="M8 12h13" />
      <path d="M8 18h13" />
      <path d="M3 6h.01" />
      <path d="M3 12h.01" />
      <path d="M3 18h.01" />
    </svg>
  )
}

function PinIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="13"
      height="13"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  )
}

/** Card clock — HH:MM, date lives in the night group header. */
function formatCardClock(peakLocal: string): string {
  const hm = peakLocal.slice(11, 16)
  return /^\d{2}:\d{2}$/.test(hm) ? hm : ''
}

/** Read-only timeline stamp for the save form (no native date picker). */
function formatFramingWhenLabel(peakLocal: string, french: boolean): string {
  const day = peakLocal.slice(0, 10)
  const hm = peakLocal.slice(11, 16)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return peakLocal
  const [y, m, d] = day.split('-')
  const clock = french ? hm.replace(':', ' h ') : hm
  return hm ? `${d}/${m}/${y} · ${clock}` : `${d}/${m}/${y}`
}

function monthLabel(month: string, locale: string): string {
  const [y, m] = month.split('-').map(Number)
  if (!y || !m) return month
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)))
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y!, (m ?? 1) - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

function daysInMonth(month: string): { day: string; n: number }[] {
  const [y, m] = month.split('-').map(Number)
  const total = new Date(Date.UTC(y!, m!, 0)).getUTCDate()
  const out: { day: string; n: number }[] = []
  for (let i = 1; i <= total; i++) {
    const day = `${month}-${String(i).padStart(2, '0')}`
    out.push({ day, n: i })
  }
  return out
}

function monthStartOffset(month: string): number {
  const [y, m] = month.split('-').map(Number)
  const dow = new Date(Date.UTC(y!, (m ?? 1) - 1, 1)).getUTCDay()
  return (dow + 6) % 7
}

export function FramingsToggle({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const t = useT()
  const coach = useCoachTrigger('framings')
  return (
    <div className="my-events-control framings-control">
      <button
        type="button"
        className={
          open
            ? 'my-events-control__toggle my-events-control__toggle--active'
            : 'my-events-control__toggle'
        }
        data-tour-anchor="framings"
        aria-expanded={open}
        aria-controls="framings-rail"
        aria-label={t('framings.toggle')}
        title={t('framings.toggle')}
        onPointerEnter={coach.onPointerEnter}
        onPointerLeave={coach.onPointerLeave}
        onClick={() => {
          onOpenChange(!open)
          coach.onActivate()
        }}
      >
        <FramingsFocusIcon />
      </button>
    </div>
  )
}

function FramingSelect({ field, label, value, options, onChange }: {
  field: 'spot' | 'type' | 'attachId' | 'status'
  label: string
  value: string
  options: { id: string; label: string; distance?: string }[]
  onChange: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const selected = options.find(opt => opt.id === value) ?? options[0]!

  useEffect(() => {
    if (!expanded) return
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current
      if (!root || root.contains(event.target as Node)) return
      setExpanded(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [expanded])

  return (
    <div className="framings-panel__filter" data-field={field} ref={rootRef}>
      <div className="moon-preview-select-wrap">
        <button type="button" className="moon-preview-select-trigger" title={selected.label}
          aria-label={label + ' · ' + selected.label} aria-haspopup="listbox"
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {field === 'spot' && <PinIcon />}
          <span>{selected.label}</span>
          {selected.distance && <span className="framings-distance">{selected.distance}</span>}
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5"
              strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {expanded && (
          <ul className="moon-preview-select-menu moon-preview-select-menu--down" role="listbox" aria-label={label}>
            {options.map(opt => (
              <li key={opt.id} role="none">
                <button type="button" role="option" aria-selected={opt.id === value}
                  className={opt.id === value
                    ? 'moon-preview-select-option moon-preview-select-option--active'
                    : 'moon-preview-select-option'}
                  onClick={() => {
                    onChange(opt.id)
                    setExpanded(false)
                  }}>
                  {opt.distance ? <><span>{opt.label}</span><span className="framings-distance">{opt.distance}</span></> : opt.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

export function FramingsPanel({
  open,
  onClose,
  mode,
  showTripods,
  onTripodsChange,
  framings,
  onPreview,
  counts, spotOptions,
  savedSpots,
  filterSpotId,
  dockGroup,
  onFilterSpotIdChange,
  currentSpotId,
  currentSpotName,
  movedM,
  onOpenCapture,
  nearbySpot,
  display,
  onDisplayChange,
  calendarDay,
  onCalendarDayChange,
  calendarMonth,
  onCalendarMonthChange,
  activeId,
  activeCapture,
  onDeselect,
  changed,
  onUpdateCapture,
  canSaveCurrent,
  onRequestSaveCurrent,
  editor,
  onEditorChange,
  onSubmitEditor,
  onDeleteFraming,
  onRestore,
  onEdit,
  railWidthPx,
  onRailWidthChange,
}: FramingsPanelProps) {
  const { locale: appLocale, t, tList } = useLocale()
  const dateLocale = intlLocale(appLocale)
  const [listSort, setListSort] = useState<'oldest' | 'newest'>('newest')
  useEffect(() => {
    if (open && mode === 'immersive' && !editor) requestCoachTip('save')
  }, [open, mode, editor])

  const activeFilter = filterSpotId === 'current' ? currentSpotId : filterSpotId
  const [filters, setFilters] = useState(initialFilters)
  const [expanded, setExpanded] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [expanded, filterSpotId, display])
  const [now, setNow] = useState(Date.now)
  const filtering = Object.values(filters).some(Boolean)
  const patch = (change: Partial<typeof filters>) => setFilters(prev => ({ ...prev, ...change }))
  useEffect(() => {
    if (!open || !filters.upcoming) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [open, filters.upcoming])
  const groupRows = useMemo(() => dockGroup ? framings.filter(row => dockGroup.has(row.id)) : null,
    [framings, dockGroup])
  const visible = useMemo(() => filterLibrary(groupRows ?? framings, groupRows ? 'all' : activeFilter, filters, now),
    [framings, groupRows, activeFilter, filters, now])
  const orphanCount = framings.filter(row => row.spotId.startsWith('geo:')).length
  const options = [
    ...(groupRows ? [{ id: 'dock', label: t('framings.mapSelection'), count: groupRows.length }] : []),
    ...(mode === 'immersive' ? [{
      id: 'current', label: nearbySpot
        ? `${t('framings.nearbySpot')} · ${nearbySpot.spot.name} · ${Math.round(nearbySpot.distanceM)} m`
        : t('framings.thisSpot'),
      count: counts.get(currentSpotId ?? '') ?? 0,
    }] : []),
    { id: 'all', label: t('framings.allSpots'), count: framings.length },
    ...(orphanCount ? [{ id: 'unlinked', label: t('framings.unlinked'), count: orphanCount }] : []),
    ...spotOptions.map(opt => ({ ...opt, count: counts.get(opt.id) ?? 0 })),
  ]
  const attachment = savedSpots.find(s => s.id === editor?.attachId)
  const attachmentOptions = useMemo(() => {
    if (!editor) return []
    const km = new Intl.NumberFormat(dateLocale, { maximumFractionDigits: 1 })
    return savedSpots.map(spot => ({
      id: spot.id, label: spot.name,
      distanceKm: haversineKm(editor.lat, editor.lon, spot.lat, spot.lon),
    })).sort((a, b) => a.distanceKm - b.distanceKm)
      .map(({ id, label, distanceKm }) => ({
        id, label,
        distance: distanceKm < 0.9995 ? `${Math.round(distanceKm * 1000)} m` : `${km.format(distanceKm)} km`,
      }))
  }, [editor, savedSpots, dateLocale])
  const seeAll = !filtering && mode === 'immersive' && filterSpotId !== 'all' && framings.length > visible.length ? (
    <button className="framings-action" type="button" onClick={() => {
      onFilterSpotIdChange('all')
      onDisplayChange('list')
    }}>{t('framings.seeAll')}</button>
  ) : null

  const groups = useMemo(() => {
    if (filters.upcoming && display === 'list') return upcomingGroups(visible)
    const base = groupFramingsByNight(visible)
    if (listSort === 'oldest') return base
    return [...base]
      .reverse()
      .map((group) => ({ ...group, items: [...group.items].reverse() }))
  }, [visible, listSort, filters.upcoming, display])
  const markedDays = useMemo(() => {
    const set = new Set<string>()
    for (const g of groups) set.add(g.day)
    return set
  }, [groups])

  const calendarGroup = useMemo(
    () => groups.find((g) => g.day === calendarDay) ?? null,
    [groups, calendarDay],
  )

  if (!open) return null

  const title = editor
    ? editor.id
      ? t('framings.editDetails')
      : t('framings.new')
    : mode === 'map'
      ? t('framings.titleMap')
      : t('framings.titleImmersive')

  const selectionVisible = (display === 'list' ? visible : calendarGroup?.items)
    ?.some(row => row.id === activeId)
  const captureLocation = activeCapture?.spotId.startsWith('geo:')
    ? t('framings.unlinked') : activeCapture?.spotName
  const distance = movedM < 1 ? '< 1' : String(Math.round(movedM))
  const spotLine =
    (editor ? framingCoordsLabel(editor.lat, editor.lon) : null) ||
    (mode === 'immersive' ? currentSpotName : null)

  const emptyMessage =
    mode === 'map'
      ? t('framings.emptyMap')
      : t('framings.emptyImmersive')

  return (
    <aside
      id="framings-rail"
      className="my-events-rail framings-rail"
      data-tour-panel="framings-rail"
      role="complementary"
      aria-label={title}
    >
      <MobileRailChrome
        onClose={onClose}
        sheetClassName="my-events-rail__sheet"
        desktopWidthPx={railWidthPx}
        onDesktopWidthChange={onRailWidthChange}
      >
        <header className="my-events-rail__header framings-rail__header">
          <div className="framings-rail__heading">
            {editor ? (
              <button
                type="button"
                className="framings-rail__back"
                aria-label={t('framings.back')}
                title={t('framings.back')}
                onClick={() => onEditorChange(null)}
              >
                ‹
              </button>
            ) : null}
            <div>
              <h2 className="my-events-rail__title" id="framings-rail-title">
                {title}
              </h2>
              {spotLine ? (
                <p className="framings-rail__spot">
                  <PinIcon />
                  <span title={spotLine}>{!editor && t('framings.activeSpot') + ' · '}{spotLine}</span>
                </p>
              ) : null}
            </div>
          </div>
          {mode === 'immersive' && !editor && framings.length > 0 && (
            <button type="button" className="framings-rail__tripods"
              aria-pressed={showTripods} aria-label={t('framings.tripods')}
              title={t(showTripods ? 'framings.tripodsOff' : 'framings.tripodsOn')}
              onClick={() => onTripodsChange(!showTripods)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                <rect x="6" y="3" width="12" height="8" rx="2"/>
                <circle cx="12" cy="7" r="2"/>
                <path d="M12 11 5 21m7-10v10m0-10 7 10"/>
              </svg>
            </button>
          )}
          <button
            type="button"
            className="my-events-rail__close"
            aria-label={t('common.close')}
            onClick={onClose}
          >
            <CompactCloseIcon size={16} />
          </button>
        </header>

        <div className="my-events-rail__body">
          {editor ? (
            <form
              className="framings-form"
              onSubmit={(event) => {
                event.preventDefault()
                const data = new FormData(event.currentTarget)
                const name = data.get('name')
                onSubmitEditor({
                  ...editor,
                  newSpotName: String(data.get('newSpotName') ?? '').trim(),
                  name: String(name ?? '').trim() || editor.name || t('framings.defaultName'),
                })
              }}
            >
              <label className="framings-form__field">
                <span>{t('framings.name')}</span>
                <input
                  autoFocus
                  required
                  maxLength={68}
                  name="name"
                  defaultValue={editor.name}
                  placeholder={t('framings.placeholder')}
                />
              </label>
              <div className="framings-form__field">
                {t('framings.attach')}
                <FramingSelect field="attachId" label={t('framings.attach')} value={editor.attachId ?? ''}
                  options={[
                    { id: '', label: t('framings.unlinked') },
                    { id: 'create', label: t('framings.createSpot') },
                    ...attachmentOptions,
                  ]}
                  onChange={attachId => onEditorChange({ ...editor, attachId })}
                />
                <small>{t('framings.original')} · {framingCoordsLabel(editor.lat, editor.lon)}</small>
                {attachment && <small>{attachment.name} · {framingCoordsLabel(attachment.lat, attachment.lon)}</small>}
              </div>
              {editor.attachId === 'create' && (
                <label className="framings-form__field">{t('common.spot')}
                  <input name="newSpotName" required pattern=".*\S.*" maxLength={80} defaultValue={editor.name} />
                </label>
              )}
              <div className="framings-form__field">
                {t('framings.status')}
                <FramingSelect field="status" label={t('framings.status')} value={editor.status ?? ''}
                  options={[
                    { id: '', label: t('framings.none') },
                    ...shotStatuses.map(id => ({ id, label: t(`framings.${id}`) })),
                  ]}
                  onChange={status => onEditorChange({ ...editor, ...framingDetails({ status }) })}
                />
              </div>
              {!editor.id ? (
                <p className="framings-form__meta">
                  {formatFramingWhenLabel(
                    editor.peakLocal,
                    appLocale === 'fr',
                  )}
                  {!civilClockAuthoritative(editor) && ' UTC'}
                  {' · '}
                  {framingViewSummary(editor.view)}
                  {' · '}
                  {framingAngleSummary(editor.view)}
                </p>
              ) : null}
              <div
                className={
                  editor.id
                    ? 'spot-save-card__actions spot-save-card__actions--edit'
                    : 'spot-save-card__actions'
                }
              >
                {editor.id ? (
                  <button
                    type="button"
                    className="spot-save-card__delete"
                    onClick={() => onDeleteFraming(editor.id!)}
                  >
                    {t('common.delete')}
                  </button>
                ) : null}
                <button type="submit" className="control-panel__primary">
                  {t('common.save')}
                </button>
              </div>
            </form>
          ) : (
            <div className="my-events-panel framings-panel">
              <div className="framings-panel__tools">
                {mode === 'immersive' ? (
                  <>
                    {activeCapture && (
                      <div className="framings-current">
                        <div className="framings-current__heading">
                          <strong title={[activeCapture.name, captureLocation].join(' · ')}>
                            {activeCapture.name}
                            {!selectionVisible && (
                              <span className="framings-current__location" title={t('framings.outsideList')}>
                                {' · '}{captureLocation}
                              </span>
                            )}
                          </strong>
                          <button
                            type="button"
                            className="framings-current__deselect"
                            onClick={onDeselect}
                          >
                            <CompactCloseIcon size={14} />
                            {t('framings.deselect')}
                          </button>
                        </div>
                        {changed && (
                          <small role="status" title={t('framings.unsaved')}>
                            {t('framings.modified')}
                            {movedM >= 0.01 && (
                              <span title={t('framings.moved', { distance })}>
                                <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
                                  stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
                                  role="img" aria-label={t('framings.moved', { distance })}>
                                  <path d="M2 8h12M5 5 2 8l3 3m6-6 3 3-3 3" />
                                </svg>
                                <span aria-hidden="true">{distance} m</span>
                              </span>
                            )}
                          </small>
                        )}
                      </div>
                    )}
                    <div className="framings-current__actions">
                      {activeCapture && (
                        <button
                          type="button"
                          className="my-events-panel__add framings-current__restore"
                          title={t('framings.restore')}
                          aria-label={t('framings.restore')}
                          disabled={!changed}
                          onClick={() => onRestore(activeCapture)}
                        >
                          <RestoreIcon /> <span>{t('framings.restore')}</span>
                        </button>
                      )}
                      {activeCapture && (
                        <button
                          type="button"
                          className="my-events-panel__add framings-current__update"
                          title={t('framings.saveChanges')}
                          aria-label={t('framings.saveChanges')}
                          disabled={!canSaveCurrent || !changed}
                          onClick={onUpdateCapture}
                        >
                          <SaveIcon /> {t('common.save')}
                        </button>
                      )}
                      <button
                        type="button"
                        className="my-events-panel__add framings-panel__save"
                        data-tour-anchor="immersive-save"
                        disabled={!canSaveCurrent}
                        title={
                          canSaveCurrent
                            ? t(activeCapture ? 'framings.saveCopy' : 'framings.saveCurrent')
                            : t('framings.saveDisabledTitle')
                        }
                        onClick={onRequestSaveCurrent}
                      >
                        {activeCapture ? t('framings.saveAs') : <><SaveIcon /> {t('common.save')}</>}
                      </button>
                    </div>
                    {!canSaveCurrent ? (
                      <p className="framings-panel__hint">
                        {t('framings.saveHint')}
                      </p>
                    ) : null}
                  </>
                ) : null}
                <div className="library-filter-row">
                  <FramingSelect field="spot" label={t('framings.filterSpot')} value={filterSpotId}
                    options={options.map(opt => ({ id: opt.id, label: opt.label + ' (' + opt.count + ')' }))}
                    onChange={onFilterSpotIdChange}
                  />
                <button type="button" className="library-toggle" aria-expanded={expanded}
                  data-active={filtering} onClick={() => setExpanded(!expanded)}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M3 5h18l-7 8v5l-4 2v-7z" />
                  </svg>
                  {t('framings.filters')}{filtering && ' · ' + Object.values(filters).filter(Boolean).length}
                </button>
                </div>
                <div className="framings-panel__display-row">
                  <nav
                    className="framings-panel__display"
                    aria-label={t('framings.displayAria')}
                  >
                    <button
                      type="button"
                      className={
                        display === 'list'
                          ? 'framings-panel__display-btn is-active'
                          : 'framings-panel__display-btn'
                      }
                      aria-pressed={display === 'list'}
                      onClick={() => onDisplayChange('list')}
                    >
                      <ListIcon /> {t('common.list')}
                    </button>
                    <button
                      type="button"
                      className={
                        display === 'calendar'
                          ? 'framings-panel__display-btn is-active'
                          : 'framings-panel__display-btn'
                      }
                      aria-pressed={display === 'calendar'}
                      onClick={() => onDisplayChange('calendar')}
                    >
                      <CalendarIcon size={14} /> {t('common.calendar')}
                    </button>
                  </nav>
                  <button
                    type="button"
                    hidden={filters.upcoming && display === 'list'}
                    className="framings-panel__sort"
                    title={
                      listSort === 'newest'
                        ? t('framings.sortNewestTitle')
                        : t('framings.sortOldestTitle')
                    }
                    aria-label={
                      listSort === 'newest'
                        ? t('framings.sortNewestAria')
                        : t('framings.sortOldestAria')
                    }
                    onClick={() =>
                      setListSort((value) =>
                        value === 'newest' ? 'oldest' : 'newest',
                      )
                    }
                  >
                    <SortOrderIcon newest={listSort === 'newest'} />
                  </button>
                </div>
              </div>

              <div className="framings-panel__scroll" ref={scrollRef}>
              {expanded && (
                <div className="library-filters">
                  <input type="search" placeholder={t('framings.search')} aria-label={t('framings.search')}
                    value={filters.query} onChange={e => patch({ query:e.target.value })} />
                  <FramingSelect field="type" label={t('framings.anyType')} value={filters.type}
                    options={[
                      { id: '', label: t('framings.anyType') },
                      ...(['dslr', 'pano', 'timelapse'] as const).map(id => ({ id, label: framingTypeLabel(id) })),
                    ]}
                    onChange={type => patch({ type })}
                  />
                  <label className="library-check"><input type="checkbox" checked={filters.upcoming}
                    onChange={e => { patch({ upcoming:e.target.checked }); onDisplayChange('list') }} />{t('framings.upcoming')}</label>
                  {filtering && <button className="library-toggle" onClick={() => setFilters(initialFilters)}>{t('framings.reset')}</button>}
                </div>
              )}
              {filtering && !visible.length && <div className="framings-empty">
                <strong>{t('framings.noMatch')}</strong>
                <button className="framings-action" onClick={() => setFilters(initialFilters)}>{t('framings.reset')}</button>
              </div>}
              {visible.some(row => row.utcFallback) && (
                <p className="framings-panel__hint">{t('timeline.zoneUnavailable')}</p>
              )}
              {display === 'calendar' ? (
                <section
                  className="framings-cal"
                  aria-label={t('framings.calAria')}
                >
                  <div className="framings-cal__nav">
                    <button
                      type="button"
                      className="framings-cal__nav-btn"
                      aria-label={t('common.prevMonth')}
                      onClick={() =>
                        onCalendarMonthChange(shiftMonth(calendarMonth, -1))
                      }
                    >
                      ‹
                    </button>
                    <h3 aria-live="polite">{monthLabel(calendarMonth, dateLocale)}</h3>
                    <button
                      type="button"
                      className="framings-cal__nav-btn"
                      aria-label={t('common.nextMonth')}
                      onClick={() =>
                        onCalendarMonthChange(shiftMonth(calendarMonth, 1))
                      }
                    >
                      ›
                    </button>
                  </div>
                  <div className="framings-cal__weekdays" aria-hidden="true">
                    {tList('common.weekdaysMed').map((d) => (
                      <span key={d}>{d}</span>
                    ))}
                  </div>
                  <div className="framings-cal__grid">
                    {Array.from({ length: monthStartOffset(calendarMonth) }).map(
                      (_, i) => (
                        <span key={`pad-${i}`} aria-hidden="true" />
                      ),
                    )}
                    {daysInMonth(calendarMonth).map(({ day, n }) => {
                      const marked = markedDays.has(day)
                      const selected = calendarDay === day
                      return (
                        <button
                          key={day}
                          type="button"
                          className={[
                            'framings-cal__day',
                            marked ? 'framings-cal__day--marked' : '',
                            selected ? 'framings-cal__day--selected' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          aria-pressed={selected}
                          aria-label={
                            marked
                              ? framingNightLabel(
                                  day,
                                  groups.find((g) => g.day === day)?.items ??
                                    [],
                                )
                              : day
                          }
                          onClick={() => onCalendarDayChange(day)}
                        >
                          {n}
                          {marked ? (
                            <span
                              className="framings-cal__dot"
                              aria-hidden="true"
                            />
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                </section>
              ) : null}

              {filtering && !visible.length ? null : display === 'list' ? (
                visible.length === 0 ? (
                  <div className="framings-empty">
                    <strong>{t(seeAll ? 'framings.emptySpot' : 'framings.emptyTitle')}</strong>
                    <p>{emptyMessage}</p>
                    {seeAll}
                  </div>
                ) : (
                  groups.map((group) => (
                    <NightSection
                      key={group.items[0]?.id}
                      day={group.day}
                      items={group.items}
                      activeId={activeId}
                      showSpot={!!dockGroup || mode === 'map' || filterSpotId === 'all' || filterSpotId === 'unlinked'}
                      onPreview={mode === 'map' ? onPreview : undefined}
                      onRestore={onOpenCapture}
                      onEdit={onEdit}
                    />
                  ))
                )
              ) : calendarGroup ? (
                <NightSection
                  day={calendarGroup.day}
                  items={calendarGroup.items}
                  activeId={activeId}
                  showSpot={!!dockGroup || mode === 'map' || filterSpotId === 'all' || filterSpotId === 'unlinked'}
                  onPreview={mode === 'map' ? onPreview : undefined}
                  onRestore={onOpenCapture}
                  onEdit={onEdit}
                />
              ) : (
                <div className="framings-empty">
                  <strong>{t('framings.emptyDayTitle')}</strong>
                  <p>{t('framings.emptyDayHint')}</p>
                  {seeAll}
                </div>
              )}
              </div>
            </div>
          )}
        </div>
      </MobileRailChrome>
    </aside>
  )
}

function NightSection({
  day,
  items,
  activeId,
  showSpot,
  onPreview,
  onRestore,
  onEdit,
}: {
  day: string
  items: DisplayFraming[]
  activeId: string | null
  showSpot: boolean
  onPreview?: (row: PersonalFraming) => void
  onRestore: (framing: PersonalFraming) => void
  onEdit: (framing: PersonalFraming) => void
}) {
  const t = useT()
  return (
    <section className="framings-night">
      <header className="framings-night__header">
        <h3>{framingNightLabel(day, items)}</h3>
        <small>
          {items.length === 1
            ? t('framings.countOne', { n: items.length })
            : t('framings.countOther', { n: items.length })}
        </small>
      </header>
      <ul className="framings-list" aria-label={t('framings.listAria')}>
        {items.map((framing) => {
          const active = framing.id === activeId
          const hm = formatCardClock(framing.peakLocal)
          const clock = hm && framing.utcFallback ? hm + ' UTC' : hm
          const typeLabel = framingTypeBadgeLabel(framing.view)
          return (
            <li
              key={framing.id}
              className={
                active ? 'framings-item is-active' : 'framings-item'
              }
            >
              <button
                type="button"
                className="framings-item__row"
                aria-pressed={active}
                aria-current={active ? 'true' : undefined}
                title={t('framings.reopen')}
                onClick={() => onRestore(framing)}
              >
                <FramingThumb
                  thumbId={framing.thumbId}
                  view={framing.view}
                />
                <span className="framings-item__details">
                  <strong className="framings-item__name">
                    {framing.name}
                  </strong>
                  <span className="framings-item__meta">
                    <span className="framings-item__type">{typeLabel}</span>
                    <span className="framings-item__focal">
                      {Math.round(framing.view.focalMm)} mm
                    </span>
                  </span>
                  {framing.status && <small className="framings-item__planning">
                    {t(`framings.${framing.status}`)}
                  </small>}
                  {showSpot ? (
                    <small className="framings-item__spot" title={framing.spotName}>
                      {framing.spotName}
                    </small>
                  ) : null}
                </span>
                {clock ? (
                  <time className="framings-item__clock" dateTime={framing.peakUtc}>
                    <ClockIcon size={17} />{clock}
                  </time>
                ) : null}
              </button>
              <div className="library-row-actions">
              {onPreview && <button className="framings-item__edit library-preview" type="button"
                title={t('framings.preview')} aria-label={t('framings.preview')} onClick={() => onPreview(framing)}>
                <PinIcon />
              </button>}
              <button
                type="button"
                className="framings-item__edit"
                aria-label={
                  clock
                    ? t('framings.renameItem', {
                        type: typeLabel,
                        name: framing.name,
                        clock,
                      })
                    : t('framings.editItem', { name: framing.name })
                }
                title={t('common.edit')}
                onClick={() => onEdit(framing)}
              >
                <SquarePenIcon />
              </button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Ensure calendarDay stays in sync when month has frames. */
export function preferFramingCalendarDay(
  month: string,
  groups: { day: string }[],
  current: string,
): string {
  if (current.startsWith(month)) return current
  const inMonth = groups.find((g) => g.day.startsWith(month))
  if (inMonth) return inMonth.day
  return `${month}-01`
}

export function framingMonthFromDay(day: string): string {
  return day.slice(0, 7)
}

export function shiftFramingCalendarDay(day: string, delta: number): string {
  return shiftIsoDate(day, delta) ?? day
}
