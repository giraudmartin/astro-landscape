import { useEffect, useId, useState, type ReactNode } from 'react'
import { useT } from './i18n'
import { CameraBodyIcon, CompactCloseIcon } from './psIcons'
import './timelapsePicker.css'

import { civilClockFromUtc, civilDateFromUtc } from './timeZone'
import type { TimelapseSite } from './timelapseSheet'

export type PickerCameraPanel = (open: boolean, change: (open: boolean) => void) => ReactNode
type Endpoint = 'start' | 'end'
type PickerProps = ({
  mode: 'aim'
  detailsOpen: boolean
  setDetailsOpen: (open: boolean) => void
} | {
  mode: 'range'
  detailsOpen?: never
  setDetailsOpen?: never
}) & {
  children: ReactNode
  site: TimelapseSite
  start: number
  end: number
  active: Endpoint | 'both' | null
  select?: (key: Endpoint) => void
  rail?: { cm: number, open: () => void }
  cameraPanel?: PickerCameraPanel
  action: string
  next?: boolean
  disabled?: boolean
  confirm: () => void
  cancel: () => void
}

export function TimelapsePicker({ mode, detailsOpen, setDetailsOpen, children, site, start, end, active, select, rail, cameraPanel, action, next, disabled, confirm, cancel }: PickerProps) {
  const t = useT()
  const detailsId = useId()
  const [cameraOpen, setCameraOpen] = useState(false)
  const expanded = detailsOpen && !cameraOpen
  const cameraTitle = t('viewfinder.camera.title')
  const showCamera = cameraPanel && active === 'start'
  useEffect(() => {
    if (!showCamera) setCameraOpen(false)
  }, [showCamera])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
      event.preventDefault()
      event.stopPropagation()
      if (cameraOpen) setCameraOpen(false)
      else cancel()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [cancel, cameraOpen])

  const nextDay = civilDateFromUtc(start, site) !== civilDateFromUtc(end, site)
  const endpoint = (key: Endpoint) => {
    const selected = active === key || active === 'both'
    const time = civilClockFromUtc(key === 'start' ? start : end, site).slice(0, 5)
    const content = <>
      <small>{t(key === 'start' ? 'viewfinder.tlapse.start' : 'viewfinder.tlapse.end')}</small>
      <strong>{time}{key === 'end' && nextDay && <sup>+1</sup>}</strong>
    </>
    return select
      ? <button type="button" data-active={selected} aria-pressed={selected} onClick={() => select(key)}>{content}</button>
      : <div data-active={selected}>{content}</div>
  }
  const cameraButton = showCamera && <button type="button" className="tl-picker__camera"
    title={cameraTitle} aria-label={cameraTitle} aria-expanded={cameraOpen} aria-haspopup="dialog"
    onClick={() => setCameraOpen(open => !open)}><CameraBodyIcon size={17} /></button>
  return <div className={'vf-capture-capsule is-expanded' + (mode === 'aim' ? ' tl-aim-picker' : '')}>
    {mode === 'aim' && <div className="tl-picker__tool-slot" data-rail={!!rail}>
      {(rail || showCamera) && <div className="tl-picker tl-picker__tools">
        {rail && <button type="button" className="tl-rail-open" aria-haspopup="dialog"
          title={t('viewfinder.tlapse.railEdit') + ' · ' + rail.cm + ' cm'}
          aria-label={t('viewfinder.tlapse.railEdit') + ' · ' + rail.cm + ' cm'} onClick={rail.open}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="3.5" cy="13.5" r="2.2" fill="currentColor" stroke="none" />
            <circle cx="16" cy="6.5" r="2.5" />
            <path d="M5 12.7l8.8-5.1" />
          </svg>
        </button>}
        {cameraButton}
      </div>}
    </div>}
    <div className={mode === 'aim' ? 'tl-picker tl-picker__bar' : 'tl-picker tl-range-picker'}>
      {(!disabled || select) && <div className="tl-picker__times" role="group" aria-label={t('viewfinder.tlapse.adjustAim')}>
        {mode === 'range' && cameraButton}
        {endpoint('start')}
        <svg width="30" height="12" viewBox="0 0 30 12" fill="none" stroke="currentColor" aria-hidden="true">
          <circle cx="3" cy="6" r="2" /><path d="M5 6h23m-4-4 4 4-4 4" />
        </svg>
        {endpoint('end')}
      </div>}
      {mode === 'range' ? children : <button type="button" className="tl-picker__toggle"
        aria-expanded={expanded} aria-controls={detailsId}
        title={t('viewfinder.tlapse.aimSettings')} aria-label={t('viewfinder.tlapse.aimSettings')}
        onClick={() => { setCameraOpen(false); setDetailsOpen(!expanded) }}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
          strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m3 6 5 5 5-5" />
        </svg>
      </button>}
      <div className="tl-picker__actions">
        <button type="button" className="tl-picker__confirm" disabled={disabled} onClick={confirm}
          aria-label={action} title={action}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={next ? 'M3 10h14m-6-6 6 6-6 6' : 'm3 10 4.5 4.5L17 5'} />
          </svg>
        </button>
        <button type="button" className="tl-picker__cancel" onClick={cancel}
          title={t('common.cancel')} aria-label={t('common.cancel')}><CompactCloseIcon size={18} /></button>
      </div>
    </div>
    {mode === 'aim' && <div id={detailsId} className="tl-picker tl-picker__details" hidden={!expanded}>
      {children}
    </div>}
    {showCamera && cameraOpen && cameraPanel(true, setCameraOpen)}
  </div>
}
