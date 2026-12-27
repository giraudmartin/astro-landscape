import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref, type RefObject } from 'react'
import { Quaternion, Vector3, type PerspectiveCamera } from 'three'
import { useLocale } from './i18n'
import { CompactCloseIcon } from './psIcons'
import { horizonAltitudeAt } from './terrainHorizonProfile'
import { polarStars } from './polarPositions'
import { PolarLandmarks, projectLandmarks } from './polarLandmarks'
import { loadScopeCatalogue, polarField, type ScopeCatalogue } from './polarField'
import plate from './polar-dial.svg?raw'
import { j2000ToNasaMapDirection } from './celestialVectors'
import { refractSkyRay } from './skyRefraction'
import { stelProjectEye } from './stelProjector'
import { landscapeEyeRay } from './landscapeTarget'
import './polar.css'

export type PolarCamera = {
  sync: (camera: PerspectiveCamera, sky: Quaternion, fov: number) => void
}

type Props = {
  ref: Ref<PolarCamera>
  host: RefObject<HTMLDivElement | null>
  lat: number
  flat: boolean
  showLandmarks: boolean
  toggleLandmarks: () => void
  profile: Float32Array | null
  center: () => void
  close: () => void
}

type Point = { x: number; y: number }
const octansLetters = ['σ','χ','','τ']
// The open ends stay on χ and τ regardless of the orientation of the sky.
const octansPath = (p:Point[]) => [p[1],p[0],p[2],p[3]].map(({x,y}) => x+','+y).join(' ')

function OctansOverlay({ aim, guides, stars, aligned }: {
  aim: Point | null
  guides: (Point | null)[]
  stars: (Point | null)[]
  aligned: boolean
}) {
  const distance = (a:Point,b:Point) => Math.hypot(a.x-b.x,a.y-b.y)
  const template = guides.filter(p => p !== null)
  const actual = stars.filter(p => p !== null)
  const center = {
    x: actual.reduce((sum,p) => sum+p.x,0)/Math.max(1,actual.length),
    y: actual.reduce((sum,p) => sum+p.y,0)/Math.max(1,actual.length),
  }
  const radius = aim && template.length === 4 ? Math.max(...template.map(p => distance(p,aim)))*1.18 : 0
  return <>
    {aim && radius > 0 && <g className="polar-octans-dial" stroke="currentColor"
      transform={`translate(${aim.x} ${aim.y})`}>
      <circle r={radius} opacity=".68"/>
      {radius > 65 && Array.from({length:36},(_,i) =>
        <path key={i} transform={`rotate(${i*10})`} d={`M0 ${-radius}v${i%9===0?9:4}`} opacity={i%9===0?1:.5}/>)}
    </g>}
    {!aligned && template.length === 4 && <g stroke="currentColor">
      <polyline points={octansPath(template)}/>
      {template.map(({x,y},i) => <circle key={i} cx={x} cy={y} r="7"/>)}
    </g>}
    <g className="polar-octans-stars" stroke="var(--ui-primary)">
      {actual.length === 4 && <polyline points={octansPath(actual)} opacity=".65"/>}
      {stars.map((p,i) => {
        if (!p) return null
        const spaced = octansLetters[i] && stars.every((q,j) => !q || !octansLetters[j] || q===p || distance(p,q)>18)
        // Prefer side labels so the upper pair clears the mobile status pill.
        const side = p.x < center.x ? -1 : 1
        const label = [[16*side,0],[0,p.y<center.y?-17:17],[-16*side,0],[0,p.y<center.y?17:-17]]
          .map(([dx,dy]) => ({x:p.x+dx,y:p.y+dy}))
          .find(q => (!aim || distance(aim,q)>23) && actual.every(s => distance(s,q)>13))
        return <g key={i}>
          <circle className="polar-star" cx={p.x} cy={p.y} r={aligned?6:5}/>
          {spaced && label && <text x={label.x} y={label.y}>{octansLetters[i]}</text>}
        </g>
      })}
    </g>
  </>
}
const northBounds = '-274 -274 548 548'
const scopePlate = plate.replace('-250 -250 500 500', northBounds)

// Keep the pole and the whole Octans pattern in view as it turns.
function octansBounds(points: Point[]) {
  const xs = [0, ...points.map(p => p.x)]
  const ys = [0, ...points.map(p => p.y)]
  const left = Math.min(...xs), top = Math.min(...ys)
  const right = Math.max(...xs), bottom = Math.max(...ys)
  const x = (left+right)/2, y = (top+bottom)/2
  const radius = Math.max(170, Math.hypot(x,y)+32, ...points.map(p => Math.hypot(p.x-x,p.y-y)+54))
  return {x, y, radius, viewBox:[x-radius, y-radius, radius*2, radius*2].join(' ')}
}

type Frame = {
  landmarks: ReturnType<typeof projectLandmarks> | null
  pole: Point | null
  target: Point | null
  stars: (Point | null)[]
  reference: Point[]
  viewBox: string
  field: ReturnType<typeof polarField>
  guides: (Point | null)[]
  error: number
}

// The target is a direction in the local sky. Panning only changes its projection.
export function PolarAlignment({ ref, host, lat, profile, flat, showLandmarks, toggleLandmarks, center, close }: Props) {
  const { t, locale } = useLocale()
  const [scope, setScope] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [catalogue, setCatalogue] = useState<ScopeCatalogue>()
  useEffect(() => {
    if (!scope || !expanded || catalogue) return
    let active = true
    loadScopeCatalogue().then(rows => {
      if (active) setCatalogue(rows)
    }).catch(() => { /* Keep the bundled HYG field if the supplement is unavailable. */ })
    return () => { active = false }
  }, [scope, expanded, catalogue])
  const [frame, setFrame] = useState<Frame | null>(null)
  const target = useRef<Vector3 | null>(null)
  const place = useRef<(x: number,y: number) => void>(() => {})
  const south = lat < 0
  const ridge = profile && horizonAltitudeAt(profile, south ? 180 : 0)
  const clearance = !flat && ridge !== null && Number.isFinite(ridge) && ridge > -90 ? Math.abs(lat) - ridge : null
  const blocked = clearance !== null && clearance <= 0
  const degrees = (v: number) => v.toLocaleString(locale, { maximumFractionDigits: 2 }) + '°'
  const directions = useMemo(() => polarStars(south).map(star =>
    j2000ToNasaMapDirection(star.raHours, star.decDeg)), [south])

  useImperativeHandle(ref, () => {
    const latitude = lat * Math.PI / 180
    const axis = new Vector3(0, Math.abs(Math.sin(latitude)), (south ? 1 : -1) * Math.cos(latitude))
    // Direct view facing the pole, independent of the camera and manual aim.
    const right = new Vector3(south ? -1 : 1, 0, 0)
    const up = right.clone().cross(axis)
    let previous = ''
    return {
      sync(camera, sky, fov) {
        const canvas = host.current
        if (!canvas) return
        const { clientWidth: width, clientHeight: height } = canvas
        if (!width || !height) return
        const key = [width, height, fov, ...camera.quaternion.toArray(), ...sky.toArray()].join()
        if (key === previous) return
        previous = key
        const rotation = camera.quaternion.clone()
        const inverse = rotation.clone().invert()
        const aspect = width / height
        function project(ray: Vector3): Point | null {
          const eye = ray.clone().applyQuaternion(inverse)
          const p = stelProjectEye({ x: eye.x, y: eye.y, z: -eye.z }, fov, aspect)
          if (!p || Math.abs(p.ndcX)>2 || Math.abs(p.ndcY)>2) return null
          return { x: (1 + p.ndcX) * width / 2, y: (1 - p.ndcY) * height / 2 }
        }
        const rays = directions.map(ray => refractSkyRay(ray.clone().applyQuaternion(sky)))
        const reference = rays.map(ray => {
          const angle = Math.atan2(ray.dot(right), ray.dot(up))
          const radius = south ? ray.angleTo(axis)*180/Math.PI*47 : 168
          return { x: radius*Math.sin(angle), y: -radius*Math.cos(angle) }
        })
        const stars = rays.map(project)
        const aperture = south ? octansBounds(reference) : {x:0, y:0, radius:274, viewBox:northBounds}
        const pole = project(axis)
        const landmarks = showLandmarks ? projectLandmarks(south, sky, axis, project,
          flat ? null : profile, width, height) : null
        function update(aim: Vector3) {
          // Transport the true star offsets to the user's aim. Moving the dial
          // never resizes it to force a match with the star.
          const offset = new Quaternion().setFromUnitVectors(axis, aim)
          const guides = rays.map(ray => project(ray.clone().applyQuaternion(offset)))
          const field = scope && expanded ? polarField(aim, sky,
            right.clone().applyQuaternion(offset), up.clone().applyQuaternion(offset),
            south ? 47*180/Math.PI : 168/Math.max(1e-6, rays[0].angleTo(axis)), catalogue, aperture) : []
          setFrame({ landmarks, pole, target: project(aim), reference, viewBox:aperture.viewBox, field, stars, guides, error: aim.angleTo(axis)*180/Math.PI })
        }
        target.current ??= new Vector3(0,0,-1).applyQuaternion(rotation)
        update(target.current)
        place.current = (x,y) => {
          const ray = landscapeEyeRay(2*x/width-1, 1-2*y/height, fov, aspect)
          if (!ray) return
          target.current = ray.applyQuaternion(rotation)
          update(target.current)
        }
      },
    }
  }, [host, lat, south, directions, scope, expanded, catalogue, showLandmarks, flat, profile])

  useEffect(() => {
    const canvas = host.current
    if (!canvas) return
    let start: Point | null = null
    function down(e: PointerEvent) {
      start = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null
    }
    function up(e: PointerEvent) {
      if (!start || Math.hypot(start.x-e.clientX, start.y-e.clientY)>5) return
      start = null
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
      place.current(e.clientX-rect.left,e.clientY-rect.top)
    }
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointerup', up)
    return () => {
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointerup', up)
    }
  }, [host])

  const aim = frame?.target
  const guide = frame?.guides[0]
  const diameter = aim && guide ? Math.hypot(guide.x-aim.x,guide.y-aim.y)*500/168 : 0
  const aligned = frame && !blocked && frame.error <= 0.1
  const star = frame?.reference[0]
  const minutes = star ? Math.round(Math.atan2(star.x,-star.y)*360/Math.PI + 720)%720 : 0
  const offsetText = frame ? (frame.error < 1 ? (frame.error*60).toLocaleString(locale,{maximumFractionDigits:1})+'′' : degrees(frame.error)) : '—'
  const terrain = flat ? t('polar.flat') : clearance === null ? t('polar.unknown') :
    t(blocked ? 'polar.blocked' : 'polar.clear')
  return <>
    {scope && !south && aim && diameter > 0 &&
      <div className={'polar-dial'+(aligned?' is-aligned':'')+(diameter<150?' is-small':'')} style={{ left:aim.x, top:aim.y, width:diameter }} />}
    <svg className={(scope?'polar-sky':'polar-laser')+(aligned?' is-aligned':'')} fill="none">
      {showLandmarks && frame?.landmarks && <PolarLandmarks map={frame.landmarks} south={south}/>}
      {frame?.pole && <g className="polar-reference" transform={'translate('+frame.pole.x+' '+frame.pole.y+')'}>
        <circle r="8"/><path d="M-13 0H-5M5 0H13M0 -13V-5M0 5V13"/>
      </g>}
      {scope && south && frame && <OctansOverlay aim={frame.target} guides={frame.guides}
        stars={frame.stars} aligned={!!aligned}/>}
      {scope && !south && frame?.stars[0] && <circle className="polar-star"
        cx={frame.stars[0].x} cy={frame.stars[0].y} r="5" stroke="var(--ui-primary)"/>}
      {!scope && aim && <g stroke="currentColor" className="polar-beam">
        <line x1="50%" y1="100%" x2={aim.x} y2={aim.y} strokeWidth="5" opacity=".45" style={{filter:'blur(5px)'}}/>
        <line x1="50%" y1="100%" x2={aim.x} y2={aim.y} strokeWidth="1.25"/>
      </g>}
      {aim && <g className="polar-target" transform={'translate('+aim.x+' '+aim.y+')'} stroke="currentColor">
        <circle r="3" fill="currentColor"/>
        <path d="M-17 0H-7M7 0H17M0 -17V-7M0 7V17" strokeWidth="1.5"/>
      </g>}
    </svg>
    {aim && <button className="polar-handle" type="button" aria-label={t('polar.aim')} title={t('polar.aim')}
      style={{left:aim.x,top:aim.y}}
      onWheel={e => host.current?.dispatchEvent(new WheelEvent('wheel', {deltaY:e.deltaY, cancelable:true}))}
      onPointerDown={e => {
        const rect = host.current?.getBoundingClientRect()
        if (!rect || !e.isPrimary || e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        place.current(e.clientX-rect.left,e.clientY-rect.top)
      }}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const rect = host.current?.getBoundingClientRect()
        if (rect) place.current(e.clientX-rect.left,e.clientY-rect.top)
      }}
      onKeyDown={e => {
        const dx = Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft')
        const dy = Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp')
        if (!dx && !dy) return
        e.preventDefault()
        e.stopPropagation()
        place.current(aim.x+dx,aim.y+dy)
      }}/>}
    <div className="polar-tools">
      <div className="polar-bar">
        <button type="button" aria-pressed={!scope} onClick={() => { setScope(false); setExpanded(false) }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="14" cy="5" r="3"/><path d="M3 17l9-10"/></svg>{t('polar.laser')}
        </button>
        <button type="button" aria-pressed={scope} onClick={() => { setScope(true); setExpanded(true) }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M1 10h5m8 0h5M10 1v5m0 8v5"/></svg>{t('polar.scope')}
        </button>
        <button type="button" aria-pressed={showLandmarks} onClick={toggleLandmarks}>{t('polar.landmarks')}</button>
        <button type="button" onClick={center} title={t(south?'polar.south':'polar.north')}>{t('polar.center')}</button>
        <button type="button" aria-label={t('common.close')} onClick={close}><CompactCloseIcon size={16}/></button>
      </div>
      {showLandmarks && frame?.landmarks && <div className="polar-tip">
        {t(south?'polar.southTip':'polar.northTip')}
        {frame.landmarks.hidden ? <span>{t('polar.hidden')}</span> :
          !frame.landmarks.inView && <span>{t('polar.outside')}</span>}
      </div>}
      <div className="polar-instrument">
        {scope && expanded && frame && star && <div className="polar-loupe" aria-hidden="true">
          {!south && <div className="polar-plate" dangerouslySetInnerHTML={{__html:scopePlate}}/>}
          <svg viewBox={frame.viewBox} fill="none" stroke="currentColor" strokeWidth="2">
            <defs>
              <radialGradient id="polar-glow">
                <stop stopColor="#fff"/>
                <stop offset=".19" stopColor="#f4faff" stopOpacity=".94"/>
                <stop offset=".38" stopColor="#dde9ff" stopOpacity=".34"/>
                <stop offset=".6" stopColor="#bcd5ff" stopOpacity=".09"/>
                <stop offset="1" stopColor="#93bbff" stopOpacity="0"/>
              </radialGradient>
            </defs>
            {south && <>
              <path d="M-25 0H25M0 -25V25"/>
              <polyline opacity=".5" points={octansPath(frame.reference)}/>
              {frame.reference.map(({x,y},i) => <g key={i}>
                <circle cx={x} cy={y} r={i===2?6:10}/>
                {octansLetters[i] && <text x={x+16} y={y-12} fontSize="30" fill="currentColor" stroke="none">{octansLetters[i]}</text>}
              </g>)}
            </>}
            <path d={`M0 0L${star.x} ${star.y}`} stroke="var(--ui-primary)" strokeDasharray="9 8"/>
            <circle cx={star.x} cy={star.y} r={south?14:17} stroke="var(--ui-primary)" strokeWidth="3"/>
            <g className="polar-field" stroke="none" fill="url(#polar-glow)">
              {frame.field.map(({id,x,y,r,opacity}) =>
                <circle key={id} cx={x} cy={y} r={r} opacity={opacity}/>)}
            </g>
          </svg>
        </div>}
        <button type="button" className="polar-summary" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <span role="status" className={aligned?'is-aligned':''}>
            {aligned && <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="10" cy="10" r="8"/><path d="m6 10 3 3 5-6"/></svg>}
            {aligned ? t('polar.aligned') : blocked ? t('polar.blocked') : t(south?'polar.south':'polar.north')}
          </span>
          {!expanded && <span>{t('polar.offset')} <b>{offsetText}</b></span>}
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>
        </button>
        {expanded && frame && <div className="polar-readings">
          <div className="polar-primary">
            {scope ? <div>
              <span>{south ? 'σ Octantis' : t('polar.polaris')} · {t('polar.direct')}</span>
              <strong>{Math.floor(minutes/60)||12} h {String(minutes%60).padStart(2,'0')}</strong>
            </div> : <strong>{t(south?'polar.south':'polar.north')}</strong>}
            <div>{t('polar.offset')} <b className={aligned?'is-aligned':''}>{offsetText}</b></div>
          </div>
          <div className="polar-secondary">
            <div>{t('polar.azimuth')} <b>{south?'180°':'0°'}</b></div>
            <div>{t('polar.altitude')} <b>{degrees(Math.abs(lat))}</b></div>
            <div>{terrain}{clearance !== null && <b>{clearance>0?'+':''}{degrees(clearance)}</b>}</div>
          </div>
        </div>}
      </div>
    </div>
  </>
}
