import { PerspectiveCamera, Vector3 } from 'three'
import { onRenderRequest } from './renderInvalidation'
import { createRailRig, type RailScene } from './railScene'
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { CompactCloseIcon } from './psIcons'
import { useT } from './i18n'
import { EYE_HEIGHT_MIN_M } from './presets'
import { adjustRail, motionAtShot, type TimelapseMotion } from './timelapse'
import './railEditor.css'

const signedCm = (n: number) => (n > 0 ? '+' : '') + n + ' cm'
const rad = Math.PI / 180
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
type Drag = { x: number; y: number; id: number } & (
  { mode: 'orbit' } | { mode: 'move'; up: number } | { mode: 'rise'; east: number; north: number }
)
type Point = { x: number; y: number }

function RailField({ label, value, min, max, degrees, change }: {
  label: string; value: number; min?: number; max?: number; degrees?: boolean
  change: (n: number) => void
}) {
  const [text, setText] = useState<string | null>(null)
  return <label>
    <span>{label}</span>
    <input type="number" aria-label={label} min={min} max={max} step={degrees ? .01 : 1}
      value={text ?? Number(value.toFixed(degrees ? 2 : 0))}
      onFocus={e => e.currentTarget.select()}
      onChange={e => {
        setText(e.target.value)
      }}
      onBlur={e => {
        const n = e.target.valueAsNumber
        if (text !== null && Number.isFinite(n)) change(n)
        setText(null)
      }}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
    <small>{degrees ? '°' : 'cm'}</small>
  </label>
}

export function RailEditor({ motion, railScene, tripodM, originM, finish }: {
  motion: TimelapseMotion
  railScene: RailScene
  tripodM: number
  originM: number
  finish: (next?: TimelapseMotion, heightM?: number) => void
}) {
  const t = useT()
  const [height, setHeight] = useState(tripodM)
  const heightOffset = height - originM
  const ground = useMemo(() => (east: number, north: number) =>
    railScene.ground(east, north) - heightOffset, [railScene, heightOffset])
  const canvas = useRef<HTMLCanvasElement>(null)
  const rig = useRef<ReturnType<typeof createRailRig> | null>(null)
  const modal = useRef<HTMLDialogElement>(null)
  const drag = useRef<Drag | null>(null)
  const pointers = useRef(new Map<number, Point>())
  const [lens, setLens] = useState({ zoom: 1, east: 0, north: 0, up: 0 })
  const [draft, setDraft] = useState(motion)
  const initialView = { az: motion.start.yaw - 18, tilt: 16 }
  const [view, setView] = useState(initialView)
  const [size, setSize] = useState({ w: 680, h: 400, controlsBottom: 0 })
  useLayoutEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    const model = createRailRig(canvas.current!)
    rig.current = model
    const scene = dialog.querySelector('.rail-scene')!
    const zoom = dialog.querySelector('.rail-zoom')!
    const header = dialog.querySelector('.rail-capsule')!
    const observer = new ResizeObserver(() => {
      const { width, height, top } = scene.getBoundingClientRect()
      const controlsBottom = Math.max(zoom.getBoundingClientRect().bottom, header.getBoundingClientRect().bottom) - top
      if (width && height) setSize({ w: width, h: height, controlsBottom })
    })
    for (const element of [scene, zoom, header]) observer.observe(element)
    return () => { observer.disconnect(); model.dispose(); dialog.close() }
  }, [])

  const end = motionAtShot(draft, 1, 2)
  function zoomBy(factor: number) {
    setLens(prev => ({
      zoom: clamp(prev.zoom * factor, .55, 5),
      east: end.east, north: end.north, up: end.up,
    }))
  }
  useLayoutEffect(() => {
    const dialog = modal.current!
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (drag.current || pointers.current.size) return
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.h : 1
      zoomBy(Math.exp(clamp(-event.deltaY * unit * .002, -.5, .5)))
    }
    dialog.addEventListener('wheel', wheel, { passive: false })
    return () => dialog.removeEventListener('wheel', wheel)
  })
  const rise = draft.railRiseCm ?? 0
  const flat = Math.hypot(end.east, end.north)
  const floor = ground(end.east, end.north)
  const clearanceCm = Math.round((end.up - floor) * 100)
  // Match the exact perspective of the offscreen camera in the immersive scene.
  const camera = useMemo(() => {
    const aspect = size.w / size.h
    const cam = new PerspectiveCamera(55, aspect, .08, 450000)
    const halfAngle = Math.atan(Math.tan(cam.fov * rad / 2) *
      Math.min(aspect * (1 - 52 / size.w), 1 - 92 / size.h))
    const distance = 2.05 / Math.sin(halfAngle)
    const reach = distance * Math.cos(view.tilt * rad)
    const east = -Math.sin(view.az * rad) * reach
    const north = -Math.cos(view.az * rad) * reach
    const y = Math.max(ground(east, north) + .3, .15 + distance * Math.sin(view.tilt * rad))
    cam.position.set(east, y, -north)
    // Magnify around the arrival handle. Freeze the focus during a drag so
    // the horizontal ray intersection stays under the pointer.
    const focus = Math.max(0, 1 - 1 / lens.zoom)
    cam.fov = 2 * Math.atan(Math.tan(cam.fov * rad / 2) / lens.zoom) / rad
    cam.updateProjectionMatrix()
    cam.lookAt(lens.east * focus, .15 + (lens.up - .15) * focus, -lens.north * focus)
    cam.updateMatrixWorld()
    return cam
  }, [size, view, ground, lens])
  useLayoutEffect(() => {
    let frame = 0
    const draw = () => {
      frame = 0
      const output = canvas.current, model = rig.current
      if (!output || !model) return
      model.update(new Vector3(end.east, end.up, -end.north), draft.railAz * rad, ground)
      railScene.render({camera, rig: model.root, heightOffset}, output)
    }
    const queue = () => { if (!frame) frame = requestAnimationFrame(draw) }
    const stop = onRenderRequest(queue)
    queue()
    return () => { stop(); cancelAnimationFrame(frame) }
  }, [camera, draft.railAz, end.east, end.north, end.up, ground, railScene, heightOffset])
  const project = (e: number, n: number, up: number): Point => {
    const p = new Vector3(e, up, -n).project(camera)
    return { x: (1 + p.x) * size.w / 2, y: (1 - p.y) * size.h / 2 }
  }
  const ratio = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(2_100_000 / (size.w * size.h)))
  const a = project(0, 0, 0)
  const b = project(end.east, end.north, end.up)
  const plane = project(end.east, end.north, 0)
  const groundA = project(0, 0, ground(0, 0))
  const groundB = project(end.east, end.north, floor)
  const gripSide = b.y - 46 < size.controlsBottom + 24 ? -1 : 1
  const gripY = b.y - gripSide * 46
  const separateStart = Math.hypot(a.x - b.x, a.y - b.y) < 38 ||
    Math.hypot(a.x - b.x, a.y - gripY) < 36
  const markerA = separateStart ? { x: a.x + (b.x >= a.x ? -45 : 45), y: a.y } : a
  const reset = () => {
    setView(initialView)
    setLens({ zoom: 1, east: 0, north: 0, up: 0 })
  }
  function changeRail(patch: Parameters<typeof adjustRail>[1]) {
    setDraft(prev => adjustRail(prev, patch))
  }
  function lift(cm: number) {
    if (Number.isFinite(cm)) changeRail({ railRiseCm: cm })
  }
  function pointerDown(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || pointers.current.size >= 2) return
    const mode = (e.target as Element).closest('[data-drag]')?.getAttribute('data-drag')
    const box = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - box.left, y = e.clientY - box.top
    const id = e.pointerId
    e.currentTarget.setPointerCapture(id)
    pointers.current.set(id, { x, y })
    if (pointers.current.size === 2) {
      drag.current = null
      return
    }
    if (mode === 'move') drag.current = { mode, x: x - b.x, y: y - b.y, id, up: end.up }
    else if (mode === 'rise') drag.current = { mode, x: rise, y, id, east: end.east, north: end.north }
    else drag.current = { mode: 'orbit', x: view.az + x * .55, y: view.tilt - y * .3, id }
  }
  function pointerMove(e: PointerEvent<SVGSVGElement>) {
    const previous = pointers.current.get(e.pointerId)
    if (!previous) return
    const box = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - box.left, y = e.clientY - box.top
    pointers.current.set(e.pointerId, { x, y })
    if (pointers.current.size === 2) {
      const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)![1]
      const before = Math.hypot(previous.x - other.x, previous.y - other.y)
      const after = Math.hypot(x - other.x, y - other.y)
      if (before > 5 && after > 5) zoomBy(after / before)
      return
    }
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    if (d.mode === 'orbit') setView({ az: d.x - x * .55, tilt: clamp(d.y + y * .3, 15, 75) })
    else if (d.mode === 'rise') {
      // Height changes project along a vertical line at fixed horizontal depth.
      const base = project(d.east, d.north, d.x / 100)
      const ndcY = 1 - 2 * (base.y + y - d.y) / size.h
      const p = new Vector3(d.east, 0, -d.north).applyMatrix4(camera.matrixWorldInverse)
      const m = camera.matrixWorldInverse.elements
      const slope = ndcY * Math.tan(camera.fov * rad / 2)
      lift(-100 * (p.y + slope * p.z) / (m[5] + slope * m[6]))
    } else {
      const ray = new Vector3(2 * (x - d.x) / size.w - 1, 1 - 2 * (y - d.y) / size.h, 0)
        .unproject(camera).sub(camera.position).normalize()
      const distance = (d.up - camera.position.y) / ray.y
      if (!Number.isFinite(distance) || distance <= 0) return
      const point = ray.multiplyScalar(distance).add(camera.position)
      if (Math.hypot(point.x, point.z) > .001) changeRail({ railAz: Math.atan2(point.x, -point.z) / rad })
    }
  }
  function release(e: PointerEvent<SVGSVGElement>) {
    pointers.current.delete(e.pointerId)
    if (drag.current?.id === e.pointerId) drag.current = null
  }
  const line = (p: Point, q: Point) => <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
  const yaw = draft.start.yaw * rad
  const forward = project(Math.sin(yaw) * 2.5, Math.cos(yaw) * 2.5, 0)
  const showForward = Math.abs(forward.x - b.x) > 48 || forward.y < gripY - 18 || forward.y > b.y + 35
  const label = t('viewfinder.tlapse.railRise')
  return <dialog className="rail-editor" ref={modal} aria-label={t('viewfinder.tlapse.railScene')}
    onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); finish() }}>
    <header className="rail-capsule">
      <div className="rail-stats">
        <RailField label={t('viewfinder.tlapse.railLength')} value={draft.railCm}
          min={1} max={200} change={railCm => changeRail({ railCm })} />
        <RailField label={t('viewfinder.tlapse.az')} value={draft.railAz}
          degrees change={railAz => changeRail({ railAz })} />
        <RailField label={label} value={rise} min={-draft.railCm} max={draft.railCm} change={lift} />
        <RailField label={t('viewfinder.tlapse.railTripod')} value={height * 100} min={EYE_HEIGHT_MIN_M * 100}
          change={cm => setHeight(Math.max(EYE_HEIGHT_MIN_M, Math.round(cm) / 100))} />
      </div>
      <button type="button" title={t('common.cancel')} aria-label={t('common.cancel')}
        onClick={() => finish()}><CompactCloseIcon size={18}/></button>
    </header>
    <div className="rail-zoom">
      <button type="button" title={t('viewfinder.tlapse.railZoomIn')} aria-label={t('viewfinder.tlapse.railZoomIn')}
        disabled={lens.zoom >= 5} onClick={() => zoomBy(1.25)}>+</button>
      <button type="button" className="rail-reset" title={t('viewfinder.tlapse.railReset')}
        aria-label={t('viewfinder.tlapse.railReset')} onClick={reset}>{Number(lens.zoom.toFixed(2))}×</button>
      <button type="button" title={t('viewfinder.tlapse.railZoomOut')} aria-label={t('viewfinder.tlapse.railZoomOut')}
        disabled={lens.zoom <= .55} onClick={() => zoomBy(.8)}>−</button>
    </div>
    <div className="rail-viewport">
    <canvas ref={canvas} width={Math.round(size.w * ratio)} height={Math.round(size.h * ratio)} aria-hidden="true" />
    <svg className="rail-scene" aria-label={t('viewfinder.tlapse.railScene')}
      onPointerDown={pointerDown} onPointerMove={pointerMove}
      onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>
      <g stroke="var(--ui-text-muted)" strokeDasharray="4 4">
        {line(a, groundA)}{line(b, groundB)}{showForward && line(a, forward)}
      </g>
      <g stroke="var(--ui-primary)" strokeDasharray="5 4" opacity=".8">
        {line(a, plane)}{line(plane, b)}
      </g>
      {showForward && <text x={forward.x} y={forward.y - 8} className="rail-forward">{t('viewfinder.tlapse.forward')}</text>}
      {separateStart && <g stroke="var(--ui-text)">{line(markerA, a)}</g>}
      <g transform={'translate('+markerA.x+','+markerA.y+')'}>
        <circle r="14" fill="#89bdff" /><text y="5">A</text>
      </g>
      <g data-drag="rise" transform={'translate('+b.x+','+gripY+')'}>
        <line y1={14 * gripSide} y2={34 * gripSide} stroke="var(--ui-primary)" strokeWidth="2"/>
        <circle r="21" fill="transparent" /><circle r="15" fill="var(--ui-card)" stroke="var(--ui-primary)" />
        <path d="M0 -9V9 M-5 -4L0 -9L5 -4 M-5 4L0 9L5 4" stroke="var(--ui-primary)" strokeWidth="2" fill="none"/>
      </g>
      <g data-drag="move" transform={'translate('+b.x+','+b.y+')'}>
        <circle r="23" fill="var(--ui-primary-soft)" stroke="var(--ui-primary-border)" />
        <circle r="16" fill="#ffc477" /><text y="5">B</text>
      </g>
    </svg>
    </div>
    <div className="rail-options">
      <p>{t('viewfinder.tlapse.railHint')}</p>
      <label>{label} <input type="range" min={-draft.railCm} max={draft.railCm} value={rise}
        onChange={e => lift(Number(e.target.value))} /><output>{signedCm(rise)}</output></label>
      <div>{t('viewfinder.tlapse.railFlat')} · {Math.round(flat * 100)} cm
        <span className="rail-heights">{t('viewfinder.tlapse.railClearance')}
          <b>A · {Math.round(-ground(0, 0) * 100)} cm</b>
          <b className="rail-clearance" data-negative={clearanceCm < 0}>B · {clearanceCm} cm</b>
        </span></div>
      {draft.railCm === 200 && <small>{t('viewfinder.tlapse.railLimit')}</small>}
      <div className="rail-actions">
        <button type="button" onClick={() => changeRail({ railRiseCm: -rise, railAz: draft.railAz + 180 })}>⇄ {t('viewfinder.tlapse.reverse')}</button>
        <button type="button" className="rail-save" onClick={() => finish(draft, height)}>
          {t('viewfinder.tlapse.railNext')}
          <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 10h14m-6-6 6 6-6 6" />
          </svg>
        </button>
      </div>
    </div>
  </dialog>
}
