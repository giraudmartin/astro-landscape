import { useRef } from 'react'
import { useT } from './i18n'
import { civilClockFromUtc, type CivilPlace } from './timeZone'
import { TIMELAPSE_DURATION_MAX_MIN } from './timelapse'
import type { TimelineRange } from './TimelineRangeContext'

const minute = 60_000
type Edge = 'start' | 'end'

export function TimelineRangeTrack({ range, windowStart, span, place, onPreview, onDragCenter }: {
  range: TimelineRange
  windowStart: number
  span: number
  place: CivilPlace | null
  onPreview: (utc: number) => void
  onDragCenter: (utc: number | null) => void
}) {
  const t = useT()
  const drag = useRef<{ id: number, x: number, utc: number, msPerPx: number } | null>(null)
  const { start, end, minMinutes } = range
  const position = (utc: number) => Math.max(0, Math.min(100, (utc - windowStart) / span * 100))
  const left = position(start)
  const right = position(end)
  const handle = (edge: Edge) => {
    const first = edge === 'start'
    const utc = range[edge]
    const min = first ? end - TIMELAPSE_DURATION_MAX_MIN * minute : start + minMinutes * minute
    const max = first ? end - minMinutes * minute : start + TIMELAPSE_DURATION_MAX_MIN * minute
    const move = (value: number) => {
      const next = Math.max(min, Math.min(max, value))
      if (first) range.move(next, end, edge)
      else range.move(start, next, edge)
      onPreview(next)
    }
    const label = t(first ? 'viewfinder.tlapse.setStart' : 'viewfinder.tlapse.adjustEnd')
    const clock = civilClockFromUtc(utc, place).slice(0, 5)
    return <div className={'tl-edge tl-edge--' + edge} tabIndex={0} role="slider"
      style={{ left: `clamp(20px, ${position(utc)}%, calc(100% - 20px))` }}
      aria-label={label} aria-valuetext={clock} title={label + ' · ' + clock}
      aria-valuenow={utc} aria-valuemin={min} aria-valuemax={max}
      onKeyDown={e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        e.stopPropagation()
        move(utc + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1) * minute)
      }}
      onPointerDown={e => {
        if (drag.current || e.button !== 0) return
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        const width = e.currentTarget.parentElement!.getBoundingClientRect().width
        drag.current = { id: e.pointerId, x: e.clientX, utc, msPerPx: span / width }
        onDragCenter(windowStart + span / 2)
        move(utc)
      }}
      onPointerMove={e => {
        const d = drag.current
        if (!d || d.id !== e.pointerId) return
        move(d.utc + Math.round((e.clientX - d.x) * d.msPerPx / minute) * minute)
      }}
      onLostPointerCapture={e => {
        if (drag.current?.id !== e.pointerId) return
        drag.current = null
        onDragCenter(null)
      }}
    ><i /></div>
  }
  return <div className="tl-range-track">
    <div className="tl-range-band" style={{ left: left + '%', right: 100 - right + '%' }} />
    {!range.equatorialStart && handle('start')}
    {handle('end')}
  </div>
}
