import type { ReactNode } from 'react'
import { useT } from './i18n'
import { CompactCloseIcon } from './psIcons'
import './timelapsePicker.css'

type PickerProps = {
  mode: 'range' | 'aim'
  children: ReactNode
  action: string
  next?: boolean
  disabled?: boolean
  confirm: () => void
  cancel: () => void
}

export function TimelapsePicker({ mode, children, action, next, disabled, confirm, cancel }: PickerProps) {
  const t = useT()
  return <div className="vf-capture-capsule is-expanded">
    <div className={'tl-picker tl-' + mode + '-picker'}>
      {children}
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
  </div>
}
