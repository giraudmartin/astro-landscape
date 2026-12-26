import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react'
import { intlLocale, useLocale } from './i18n'
import { MoonPhaseDisc } from './moonVisuals'
import { createPortal } from 'react-dom'
import {
  monthCalendarCells,
  shiftMonth,
  type CalendarDay,
} from './celestial'
import { CompactCloseIcon } from './psIcons'

type CalendarPopoverProps = {
  open: boolean
  selectedDate: string
  year: number
  month: number
  anchorRef: RefObject<HTMLElement | null>
  collapsedDock?: HTMLElement | null
  onNeedsSpace?: (value: boolean) => void
  onClose: () => void
  onMonthChange: (year: number, month: number) => void
  onSelectDate: (date: string) => void
} & ({
  placement?: 'above' | 'below'
  selectedDay: CalendarDay
  days: CalendarDay[]
  onNow: () => void
  min?: never
  max?: never
  label?: never
} | {
  placement: 'date'
  label: string
  min: string
  max: string
  selectedDay?: never
  days?: never
  onNow?: never
})

type PopoverPos = {
  top?: number
  bottom?: number
  width?: number
  maxHeight?: number
  left: number
}

function placeAboveAnchor(anchor: DOMRect, panelTop: number): PopoverPos {
  const width = Math.min(340, window.innerWidth - 24)
  const gap = 10
  const left = Math.min(
    window.innerWidth - width - 12,
    Math.max(12, anchor.right - width),
  )
  const bottom = Math.max(12, window.innerHeight - panelTop + gap)
  return { bottom, left }
}

function placeByMapDate(anchor: DOMRect, panel: DOMRect): PopoverPos {
  const margin = 12
  const gap = 10
  const width = Math.min(340, window.innerWidth - margin * 2)
  const height = Math.min(465, window.innerHeight - margin * 2)
  const top = Math.max(0, panel.top)
  const maxHeight = Math.max(0, window.innerHeight - top - margin)
  if (panel.right + gap + width <= window.innerWidth - margin) {
    return { left: panel.right + gap, top, maxHeight }
  }
  if (panel.left - gap - width >= margin) {
    return { left: panel.left - gap - width, top, maxHeight }
  }

  const fittedWidth = Math.min(anchor.width, width)
  const left = Math.max(margin, Math.min(anchor.left, window.innerWidth - margin - fittedWidth))
  const below = window.innerHeight - anchor.bottom - gap - margin
  const above = anchor.top - gap - margin
  if (below < height && above > below) {
    return { left, width: fittedWidth, bottom: window.innerHeight - anchor.top + gap }
  }
  return { left, width: fittedWidth, top: anchor.bottom + gap, maxHeight: Math.max(0, below) }
}
function nightDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const remainder = Math.round(minutes % 60)
  return [
    hours ? `${hours} h` : '',
    remainder ? `${remainder} min` : '',
  ].filter(Boolean).join(' ')
}

export function CalendarPopover({
  open,
  selectedDate,
  selectedDay,
  year,
  month,
  days,
  anchorRef,
  collapsedDock,
  onNeedsSpace,
  placement = 'above',
  onClose,
  onMonthChange,
  onSelectDate,
  onNow,
  min,
  max,
  label,
}: CalendarPopoverProps) {
  const { locale: appLocale, t, tList } = useLocale()
  const popover = useRef<HTMLDivElement>(null)
  const dateOnly = placement === 'date'
  const byDate = useMemo(
    () => new Map(days?.map((day) => [day.date, day])),
    [days],
  )
  const cells = monthCalendarCells(year, month)
  const monthKey = `${year}-${String(month).padStart(2, '0')}`
  const title = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString(
    intlLocale(appLocale),
    { month: 'long', year: 'numeric', timeZone: 'UTC' },
  )
  const prev = shiftMonth(year, month, -1)
  const next = shiftMonth(year, month, 1)
  const [pos, setPos] = useState<PopoverPos | null>(null)
  const [compactBottom, setCompactBottom] = useState<number>()

  // Measure against the expanded dock even when hidden, so gaining space
  // from the pill never causes an expand/collapse loop.
  useLayoutEffect(() => {
    if (!onNeedsSpace) return
    const panel = popover.current
    const body = panel?.querySelector<HTMLElement>('.moon-cal')
    if (!open || !panel || !body || pos?.bottom == null) {
      onNeedsSpace(false)
      setCompactBottom(undefined)
      return
    }
    const fullHeight = panel.offsetHeight + body.scrollHeight - body.clientHeight
    const compact = fullHeight + pos.bottom + 12 > window.innerHeight
    onNeedsSpace(compact)
    const pill = collapsedDock
    setCompactBottom(compact && pill ? window.innerHeight - pill.getBoundingClientRect().top + 10 : undefined)
  }, [open, pos, monthKey, appLocale, onNeedsSpace, collapsedDock])

  const readoutDay = byDate.get(selectedDate) ?? selectedDay

  useLayoutEffect(() => {
    if ((dateOnly || placement === 'above') && open && popover.current) {
      popover.current.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus({ preventScroll: true })
    }
  }, [dateOnly, placement, open, !!pos])

  useLayoutEffect(() => {
    if (!open) {
      setPos(null)
      return
    }
    const dock = placement === 'above' ? anchorRef.current?.closest('.moon-timeline-dock') : null
    const update = () => {
      const el = anchorRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      if (placement === 'date') {
        const width = Math.min(320, window.innerWidth - 24)
        const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
        const top = Math.max(12, Math.min(rect.bottom + 6, window.innerHeight - 360))
        setPos({ left, top, width, maxHeight: window.innerHeight - top - 12 })
        return
      }
      setPos(
        placement === 'below'
          ? placeByMapDate(rect, el.closest('.map-card')?.getBoundingClientRect() ?? rect)
          : placeAboveAnchor(rect, dock?.getBoundingClientRect().top ?? rect.top),
      )
    }
    update()
    const observer = new ResizeObserver(update)
    if (dock) observer.observe(dock)
    if (anchorRef.current) observer.observe(anchorRef.current)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open, anchorRef, placement])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (anchorRef.current?.contains(target)) return
      if (popover.current?.contains(target)) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [open, onClose, anchorRef])

  // Phone CSS dims map chrome while the dock calendar is open.
  useEffect(() => {
    if (!open || placement !== 'above') return
    const root = document.documentElement
    root.classList.add('moon-calendar-open')
    return () => root.classList.remove('moon-calendar-open')
  }, [open, placement])

  if (!open || !pos) return null
  const bottom = compactBottom ?? pos.bottom

  const style: CSSProperties = {
    left: pos.left,
    width: pos.width,
    maxHeight: pos.maxHeight,
    ...(bottom != null
      ? { bottom, top: 'auto', maxHeight: Math.max(0, window.innerHeight - bottom - 12) }
      : { top: pos.top }),
  }

  const weekdays = tList('common.weekdaysShort')

  return createPortal(
    <div
      ref={popover}
      data-placement={placement}
      className={dateOnly ? 'moon-calendar-popover date-only' : 'moon-calendar-popover'}
      role="dialog"
      aria-label={label ?? t('common.calendar')}
      style={style}
    >
      <div className="moon-calendar-popover__header">
        <p className="moon-calendar-popover__title">{label ?? t('timeline.cal.title')}</p>
        <div className="moon-calendar-popover__header-actions">
          {onNow && <button
            type="button"
            className="moon-calendar-popover__now"
            aria-label={t('timeline.cal.now')}
            onClick={onNow}
          >
            {t('timeline.cal.now')}
          </button>}
          <button
            type="button"
            className="moon-calendar-popover__close"
            aria-label={t('timeline.cal.close')}
            onClick={onClose}
          >
            <CompactCloseIcon size={14} />
          </button>
        </div>
      </div>

      <div className="moon-cal">
        <div className="moon-cal__nav">
          <button
            type="button"
            className="moon-cal__nav-btn"
            aria-label={t('common.prevMonth')}
            disabled={!!min && min.slice(0, 7) >= monthKey}
            onClick={() => onMonthChange(prev.year, prev.month)}
          >
            ‹
          </button>
          <p className="moon-cal__title">{title}</p>
          <button
            type="button"
            className="moon-cal__nav-btn"
            aria-label={t('common.nextMonth')}
            disabled={!!max && max.slice(0, 7) <= monthKey}
            onClick={() => onMonthChange(next.year, next.month)}
          >
            ›
          </button>
        </div>
        <div className="moon-cal__weekdays" aria-hidden="true">
          {weekdays.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
        <div className="moon-cal__grid" role="grid" aria-label={dateOnly ? title : t('timeline.cal.gridAria')}>
          {cells.map((cellDate, index) => {
            if (!cellDate) {
              return (
                <div
                  key={`empty-${index}`}
                  className="moon-cal__cell moon-cal__cell--empty"
                />
              )
            }
            const day = byDate.get(cellDate)
            const selected = cellDate === selectedDate
            const dayNum = Number(cellDate.slice(8, 10))
            const illum = day?.illuminationPercent ?? 0
            return (
              <button
                key={cellDate}
                type="button"
                role="gridcell"
                aria-selected={selected}
                disabled={(!!min && cellDate < min) || (!!max && cellDate > max)}
                title={day?.phaseLabel}
                className={
                  selected
                    ? 'moon-cal__cell moon-cal__cell--selected'
                    : 'moon-cal__cell'
                }
                onClick={() => onSelectDate(cellDate)}
              >
                <span className="moon-cal__daynum">{dayNum}</span>
                {day && <MoonPhaseDisc illuminationFraction={illum / 100} waxing={day.waxing} label={day.phaseLabel} size={15} />}
              </button>
            )
          })}
        </div>

        {readoutDay && <p className="moon-cal__readout" aria-live="polite">
          <span className="moon-cal__readout-illum">
            {readoutDay.phaseLabel} · {readoutDay.illuminationPercent} %
          </span>
          <span>
            {readoutDay.moonInNightMinutes > 0
              ? t('timeline.cal.aboveHorizon', {
                  duration: nightDuration(readoutDay.moonInNightMinutes),
                })
              : t('timeline.cal.belowAllNight')}
          </span>
        </p>}
      </div>
    </div>,
    (dateOnly && anchorRef.current?.closest('dialog')) || document.body,
  )
}
