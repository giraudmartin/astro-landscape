import { useLayoutEffect, useRef, useState } from 'react'
import { useLocale } from './i18n'
import type { stackMask } from './photoPlanning'

type Point = { x: number; y: number }
const fit = { x: 0, y: 0, scale: 1 }

export type StackPreview = 'original' | 'shift' | 'crop'

export function PhotoViewport({ source, mask, preview, toggle, pick, depthAt }: {
  source: HTMLCanvasElement | null | undefined
  mask: ReturnType<typeof stackMask> | null
  preview: StackPreview
  toggle: () => void
  pick?: (u: number, v: number) => void
  depthAt?: (u: number, v: number) => number
}) {
  const { t, locale } = useLocale()
  const [view, setView] = useState(fit)
  const [reading, setReading] = useState<(Point & { depth: number }) | null>(null)
  const frame = useRef(0)
  function clearReading() {
    cancelAnimationFrame(frame.current)
    setReading(null)
  }
  useLayoutEffect(() => {
    clearReading()
    return () => cancelAnimationFrame(frame.current)
  }, [!!depthAt, view])
  const viewport = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const pointers = useRef(new Map<number, Point>())
  const moved = useRef(false)
  const lastTap = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  useLayoutEffect(() => () => window.clearTimeout(timer.current), [])
  const fitted = view.scale === 1
  useLayoutEffect(() => {
    if (!source || !canvas.current) return
    const ctx = canvas.current.getContext('2d')!
    const {width:w, height:h} = source
    const target = canvas.current
    // CSS minification can skip entire rows of a one-pixel trail. Filter in
    // two-to-one steps at fit, keeping the full source for zoom and export.
    if (fitted && !mask && viewport.current) {
      const area = viewport.current
      let lastScale = 0
      const draw = () => {
        const scale = Math.min(1, devicePixelRatio * Math.min(area.clientWidth / w, area.clientHeight / h))
        if (scale <= 0 || scale === lastScale) return
        lastScale = scale
        target.width = Math.round(w * scale)
        target.height = Math.round(h * scale)
        let input = source
        while (input.width > 2 * target.width && target.width > 0) {
          const half = document.createElement('canvas')
          half.width = Math.ceil(input.width / 2)
          half.height = Math.ceil(input.height / 2)
          half.getContext('2d')!.drawImage(input, 0, 0, half.width, half.height)
          input = half
        }
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(input, 0, 0, target.width, target.height)
      }
      const observer = new ResizeObserver(draw)
      observer.observe(area)
      draw()
      return () => observer.disconnect()
    }
    target.width = w
    target.height = h
    ctx.save()
    ctx.clearRect(0,0,w,h)
    if (mask && preview === 'shift') {
      // Leave space for the last frame outside the original photo.
      const extent = mask.outline.reduce((r,p) => p ? Math.max(r, Math.abs(p.x-.5), Math.abs(p.y-.5)) : r, .5)
      const fitScale = .47 / Math.min(.85, extent)
      ctx.translate(w*(1-fitScale)/2,h*(1-fitScale)/2)
      ctx.scale(fitScale,fitScale)
    }
    ctx.drawImage(source, 0, 0)
    const line = Math.max(1.5, Math.min(w,h)/550)
    ctx.lineWidth = line
    if (mask && preview === 'shift') {
      const overlay = document.createElement('canvas')
      overlay.width = mask.width
      overlay.height = mask.height
      overlay.getContext('2d')!.putImageData(new ImageData(mask.pixels, mask.width, mask.height), 0, 0)
      ctx.drawImage(overlay, 0, 0, source.width, source.height)
      ctx.strokeStyle = '#fff'
      ctx.strokeRect(0,0,w,h)
      ctx.beginPath()
      let start = true
      for (const point of mask.outline) {
        if (!point || Math.abs(point.x) > 10 || Math.abs(point.y) > 10) { start = true; continue }
        if (start) ctx.moveTo(point.x*w,point.y*h)
        else ctx.lineTo(point.x*w,point.y*h)
        start = false
      }
      ctx.setLineDash([5*line,3*line])
      ctx.strokeStyle = '#65dfff'
      ctx.lineWidth = line*1.5
      ctx.stroke()
    } else if (mask && preview === 'crop') {
      const {x, y, scale} = mask.crop
      ctx.fillStyle = 'rgba(0,0,0,.76)'
      ctx.beginPath()
      ctx.rect(0,0,w,h)
      ctx.rect(x*w,y*h,scale*w,scale*h)
      ctx.fill('evenodd')
      if (scale > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,.9)'
        ctx.strokeRect(x * source.width, y * source.height, scale * source.width, scale * source.height)
      }
    }
    ctx.restore()
  }, [source, mask, preview, fitted])

  // Both hover and click use the transformed image, excluding letterboxing.
  function imagePoint(x: number, y: number) {
    if (!source || !canvas.current) return
    const box = canvas.current.getBoundingClientRect()
    const scale = Math.min(box.width/source.width, box.height/source.height)
    const u = (x - box.left - box.width/2)/(source.width*scale) + 0.5
    const v = (y - box.top - box.height/2)/(source.height*scale) + 0.5
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return {u,v}
  }
  function adjust(anchor: Point, factor: number, dx = 0, dy = 0) {
    const rect = viewport.current!.getBoundingClientRect()
    if (!source) return
    const ratio = Math.min(rect.width / source.width, rect.height / source.height)
    setView(old => {
      const scale = Math.min(20, Math.max(1, old.scale * factor))
      function axis(prev: number, offset: number, size: number, pixels: number, delta: number) {
        const bound = Math.max(0, (pixels * ratio * scale - size) / 2)
        const next = prev + delta + (offset - size/2 - prev) * (1 - scale/old.scale)
        return Math.max(-bound, Math.min(bound, next))
      }
      return { scale,
        x: axis(old.x, anchor.x - rect.left, rect.width, source.width, dx),
        y: axis(old.y, anchor.y - rect.top, rect.height, source.height, dy) }
    })
  }
  return <div ref={viewport} className="tl-photo__viewport" tabIndex={0} data-picking={!!pick}
    title={depthAt ? undefined : t('viewfinder.tlapse.gesture')}
    onPointerLeave={clearReading}
    onKeyDown={e => {
      if (e.key === 'Enter') toggle()
      if (e.key === '0') setView(fit)
    }}
    onWheel={e => { moved.current = true; adjust({ x: e.clientX, y: e.clientY }, Math.exp(-e.deltaY * 0.002)) }}
    onPointerDown={e => {
      clearReading()
      if (e.button !== 0) return
      window.clearTimeout(timer.current)
      e.currentTarget.setPointerCapture(e.pointerId)
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      moved.current = pointers.current.size > 1
    }}
    onPointerMove={e => {
      const previous = pointers.current.get(e.pointerId)
      if (!previous) {
        if (!depthAt || e.pointerType === 'touch' || e.buttons) return
        const {clientX, clientY} = e
        cancelAnimationFrame(frame.current)
        frame.current = requestAnimationFrame(() => {
          const point = imagePoint(clientX, clientY)
          const depth = point ? depthAt(point.u, point.v) : 0
          if (!(depth > 0 && Number.isFinite(depth))) return setReading(null)
          const box = viewport.current!.getBoundingClientRect()
          const x = clientX - box.left, y = clientY - box.top
          setReading({depth, x: x + 120 > box.width ? x - 116 : x + 14, y: y < 42 ? y + 14 : y - 38})
        })
        return
      }
      const dx = e.clientX - previous.x, dy = e.clientY - previous.y
      if (!moved.current && Math.hypot(dx, dy) < 4) return
      moved.current = true
      const other = [...pointers.current.values()].find(point => point !== previous)
      const next = { x: e.clientX, y: e.clientY }
      if (other) {
        const distance = (p: Point) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y))
        adjust(other, distance(next) / distance(previous))
      } else adjust(previous, 1, dx, dy)
      pointers.current.set(e.pointerId, next)
    }}
    onLostPointerCapture={e => pointers.current.delete(e.pointerId)}
    onPointerUp={e => {
      if (!pointers.current.delete(e.pointerId) || moved.current) return
      if (lastTap.current && e.timeStamp - lastTap.current < 300) {
        setView(fit)
        lastTap.current = 0
      } else {
        lastTap.current = e.timeStamp
        const point = pick && imagePoint(e.clientX, e.clientY)
        if (pick && point) return pick(point.u, point.v)
        timer.current = window.setTimeout(toggle, 300)
      }
    }}>
    {source ? <canvas ref={canvas}
      style={{ transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')' }} />
      : <p>{source === null ? t('viewfinder.tlapse.failed') : '…'}</p>}
    {depthAt && reading && <span className="tl-photo__distance" style={{left:reading.x, top:reading.y}}>
      ≈ {reading.depth.toLocaleString(locale, {maximumFractionDigits:reading.depth < 1 ? 3 : 2})} m
    </span>}
  </div>
}
