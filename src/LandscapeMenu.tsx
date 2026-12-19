import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from './i18n'
import { CalendarIcon, CompactCloseIcon, FrameLockIcon, FramingsFocusIcon } from './psIcons'
import { celestialObjectDisplayName, loadCelestialCatalog, SOLAR_SYSTEM_OBJECTS, type CelestialObject } from './celestialObjects'
import { nearbyObjects, pickedSkyPoint } from './celestialObjects/skyPick'
import { useMatchMedia } from './useMatchMedia'
import { useSwipeToDismiss } from './useSwipeToDismiss'
import {
  getLandscapeTarget, landscapeMenus, setLandscapeTarget, type LandscapeMenuRequest,
} from './landscapeTarget'

export function LandscapeMenu({ onFind, onSelectSky }: {
  onFind?: () => void
  onSelectSky: (object: CelestialObject) => void
}) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  const [menu, setMenu] = useState<LandscapeMenuRequest | null>(null)
  const sheet = useMatchMedia('(max-width: 720px), (pointer: coarse) and (max-width: 1400px)')
  const close = () => setMenu(null)
  const swipe = useSwipeToDismiss(close, sheet)
  useEffect(() => {
    const open = (event: Event) => setMenu((event as CustomEvent<LandscapeMenuRequest>).detail)
    landscapeMenus.addEventListener('open', open)
    return () => landscapeMenus.removeEventListener('open', open)
  }, [])
  const sky = menu?.sky
  const [catalog, setCatalog] = useState<readonly CelestialObject[]>(SOLAR_SYSTEM_OBJECTS)
  const matches = useMemo(() => sky ? nearbyObjects(sky, catalog) : [], [sky, catalog])
  useEffect(() => {
    if (sky) void loadCelestialCatalog().then(setCatalog, () => setCatalog(SOLAR_SYSTEM_OBJECTS))
  }, [sky])
  useLayoutEffect(() => {
    const el = ref.current
    if (!menu || !el) return
    if (sheet) el.showModal()
    else {
      el.show()
      const left = menu.x + 10 + el.offsetWidth <= innerWidth - 8 ? menu.x + 10 : menu.x - el.offsetWidth - 10
      el.style.left = Math.max(8, left) + 'px'
      el.style.top = Math.max(8, Math.min(menu.y + 8, innerHeight - el.offsetHeight - 8)) + 'px'
      el.focus({ preventScroll: true })
    }
    const outside = (e: Event) => {
      if (!el.contains(e.target as Node)) close()
      else if (e.target === el && e instanceof PointerEvent) {
        const r = el.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
      }
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        close()
      }
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('wheel', outside, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('resize', close)
    return () => {
      el.close()
      el.style.removeProperty('left')
      el.style.removeProperty('top')
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('wheel', outside, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', close)
    }
  }, [menu, sheet, matches.length])
  if (!menu) return null
  const { point, moveTripod } = menu
  const current = getLandscapeTarget()
  const title = sky ? t('landscape.sky') : t(menu.existing || !point ? 'landscape.title' : 'landscape.point')
  const detail = sky ? `Az ${sky.az.toFixed(2)}° · Alt ${sky.alt.toFixed(2)}°` : menu.info ?? (point
    ? point.lat.toFixed(5) + '°, ' + point.lon.toFixed(5) + '°'
    : t('landscape.miss'))
  const action = (icon: ReactNode, label: string, run: () => void, variant = '') => (
    <button type="button" className={'landscape-menu__action ' + variant}
      onClick={() => { close(); run() }}>{icon}{label}</button>
  )
  return createPortal(
    <dialog className={sheet ? 'landscape-menu is-sheet' : 'landscape-menu'} aria-label={title} ref={ref}
      style={swipe.sheetStyle} onCancel={close} onContextMenu={e => e.preventDefault()}>
      {sheet && <div className="landscape-menu__grip" aria-hidden="true"
        onPointerDown={swipe.onHandlePointerDown} onPointerMove={swipe.onHandlePointerMove}
        onPointerUp={swipe.onHandlePointerUp} onPointerCancel={swipe.onHandlePointerCancel} />}
      <header>
        <div><strong>{title}</strong><p>{detail}</p></div>
        <button type="button" aria-label={t('landscape.close')} onClick={close}><CompactCloseIcon /></button>
      </header>
      {sky && action(<FramingsFocusIcon />, t('landscape.selectSky'), () => onSelectSky(pickedSkyPoint(sky)))}
      {matches.map(({ object, distance }) => (
        <button type="button" className="landscape-menu__action" key={object.id}
          onClick={() => { close(); onSelectSky(object) }}>
          <span aria-hidden="true">✦</span>
          {celestialObjectDisplayName(object)} · {distance.toFixed(2)}°
        </button>
      ))}
      {point && !menu.existing && action(
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M2 19 10 4l5 9 3-5 5 11H2Zm5-9 3 2 3-2" />
        </svg>,
        t(current ? 'landscape.replace' : 'landscape.place'), () =>
          setLandscapeTarget({ ...point, scenePick: menu.scenePick, locked: current?.locked ?? false }))}
      {moveTripod && action(
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 10c0 5-5.5 10-7.4 11.7a.9.9 0 0 1-1.2 0C9.5 20 4 15 4 10a8 8 0 1 1 16 0Z" />
          <circle cx="12" cy="10" r="3" />
        </svg>,
        t('landscape.move'), moveTripod)}
      {current && menu.existing && action(<FrameLockIcon size={18} open={current.locked} />,
        t(current.locked ? 'landscape.unlock' : 'landscape.lock'),
        () => setLandscapeTarget({ ...current, locked: !current.locked }), current.locked ? 'is-locked' : '')}
      {menu.existing && onFind && action(<CalendarIcon />, t('alignment.title'), onFind)}
      {!sky && current && action(
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M9 6V3h6v3m-9 0 1 14h10l1-14m-8 4v6m4-6v6" /></svg>,
        t('landscape.clear'), () => setLandscapeTarget(null), 'is-remove')}
    </dialog>, document.body,
  )
}
