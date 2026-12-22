import { useRef, useState } from 'react'
import { useLocale } from './i18n'
import './PhotoShutter.css'

type Position = { x: number; y: number }

function readPosition(key: string) {
  try {
    const point = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (Number.isFinite(point?.x) && Number.isFinite(point?.y)) return point as Position
  } catch { /* Storage is optional. */ }
}

type BarProps = {
  focal: number
  aperture?: number
  pose?: number
  capture: () => void
}

export function PhotoShutter({ width, height, ...props }: BarProps & { width: number; height: number }) {
  const format = width < height ? 'portrait' : height < 520 ? 'landscape' : 'desktop'
  return <ShutterButton key={format} format={format} {...props} />
}

function ShutterButton({ format, focal, aperture, pose, capture }: BarProps & { format: string }) {
  const { t, locale } = useLocale()
  const number = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 3 })
  const values = [number(focal) + ' mm']
  if (aperture !== undefined) values.push('f/' + number(aperture))
  if (pose !== undefined) values.push(number(pose) + ' s')
  const key = 'astro-landscape.shutter.v1.' + format
  const [position, setPosition] = useState(() => readPosition(key))
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)

  function move(button: HTMLButtonElement, left: number, top: number, save: boolean) {
    const parent = button.offsetParent as HTMLElement
    const point = {
      x: Math.max(0, Math.min(1, left / Math.max(1, parent.clientWidth - button.offsetWidth))),
      y: Math.max(0, Math.min(1, top / Math.max(1, parent.clientHeight - button.offsetHeight))),
    }
    setPosition(point)
    if (save) {
      try { localStorage.setItem(key, JSON.stringify(point)) } catch { /* Keep in memory. */ }
    }
  }

  function track(event: React.PointerEvent<HTMLButtonElement>, end: boolean) {
    const start = drag.current
    if (!start || event.pointerId !== start.id) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (start.moved || Math.hypot(dx, dy) >= 5) {
      start.moved = suppressClick.current = true
      move(event.currentTarget, start.left + dx, start.top + dy, end)
    }
    if (end) drag.current = null
  }

  return (
    <div className={'photo-shutter-area photo-shutter-area--' + format}>
      <button type="button" className="photo-shutter"
        title={t('viewfinder.tlapse.shutterHint')}
        aria-label={[t('viewfinder.tlapse.shutter'), ...values].join(' · ')}
        style={position && {
          left: position.x * 100 + '%', top: position.y * 100 + '%',
          transform: 'translate(' + (-100 * position.x) + '%, ' + (-100 * position.y) + '%)',
        }}
        onPointerDown={event => {
          if (event.button !== 0 || drag.current) return
          const button = event.currentTarget
          const rect = button.getBoundingClientRect()
          const parent = button.offsetParent!.getBoundingClientRect()
          suppressClick.current = false
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY,
            left: rect.left - parent.left, top: rect.top - parent.top, moved: false }
          button.setPointerCapture(event.pointerId)
        }}
        onPointerMove={event => track(event, false)}
        onPointerUp={event => track(event, true)}
        onLostPointerCapture={event => {
          if (drag.current?.id === event.pointerId) drag.current = null
        }}
        onClick={event => {
          if (!suppressClick.current || event.detail === 0) capture()
        }}
        onKeyDown={event => {
          const delta = ({ ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] } as Record<string, number[]>)[event.key]
          if (!delta) return
          event.preventDefault()
          event.stopPropagation()
          const button = event.currentTarget
          const rect = button.getBoundingClientRect()
          const parent = button.offsetParent!.getBoundingClientRect()
          const step = event.shiftKey ? 10 : 1
          move(button, rect.left - parent.left + delta[0] * step, rect.top - parent.top + delta[1] * step, true)
        }}>
        <span className="photo-shutter__readout">
          <span className="photo-shutter__label">
            {format === 'portrait' ? t('viewfinder.tlapse.shutter') : t('immersive.toolbar.framing')}
          </span>
          <span className="photo-shutter__values">
            {values.map(value => <span key={value}>{value}</span>)}
          </span>
        </span>
        <span className="photo-shutter__release">
          <span className="photo-shutter__led" />
          <span className="photo-shutter__housing" />
        </span>
      </button>
    </div>
  )
}
