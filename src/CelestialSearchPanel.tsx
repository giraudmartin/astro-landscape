import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import {
  buildSearchIndex,
  celestialObjectDisplayName,
  loadCelestialCatalog,
  searchCelestialObjects,
  typeLabel,
  type CelestialObject,
  constellationLabel,
  computeDayVisibility,
} from './celestialObjects'
import { readRecentCelestialIds, rememberCelestialId } from './celestialObjects/recent'
import { useLocale } from './i18n'
import { SkyEventsPanel } from './SkyEventsPanel'
import { CelestialTargetCard } from './CelestialTargetCard'
import type { MeteorControl } from './useMeteorShowers'
import './skySearch.css'
import { OPERATE_PHONE_MQ, useMatchMedia } from './useMatchMedia'
import { MobileRailChrome } from './MobileRailChrome'
import { CalendarIcon, CompactCloseIcon, ConstellationsIcon } from './psIcons'

import { AltitudeCurve, DirectionFilter, SkyBearing } from './SkySearchPreview'
import { searchPreview } from './skySearch'
import { civilClockFromUtc, civilDateFromUtc } from './timeZone'

const defaults = [
  'body:moon','body:venus','body:mars','body:jupiter','body:saturn','body:sun',
  'dso:NGC0224','dso:NGC1976','dso:NGC6523','dso:NGC6611','dso:Mel022','gc:sgr-a',
]
const commonNames: Record<string,[string,string]> = {
  M8:['Lagune','Lagoon'], M16:['Aigle','Eagle'], M31:['Andromède','Andromeda'],
  M42:['Orion','Orion'], M45:['Pléiades','Pleiades'],
}

function resultName(object:CelestialObject,fr:boolean) {
  const name = celestialObjectDisplayName(object)
  const common = commonNames[name]
  return common ? name+' · '+common[fr?0:1] : name
}

type CelestialSearchPanelProps = {
  horizon: Float32Array | null
  elevationM: number
  railWidthPx: number
  onRailWidthChange: (width:number)=>void
  startWithEvents: boolean
  meteors: MeteorControl
  onEvent: () => void
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (object: CelestialObject) => void
  selectedId: string | null
}

export function CelestialSearchPanel({
  railWidthPx, onRailWidthChange,
  startWithEvents,
  meteors, onEvent, horizon, elevationM,
  open,
  onOpenChange,
  onSelect,
  selectedId,
}: CelestialSearchPanelProps) {
  const { t,locale } = useLocale()
  const [sector,setSector] = useState(0)
  const [events,setEvents] = useState(startWithEvents)
  const isPhone = useMatchMedia(OPERATE_PHONE_MQ)
  const listId = useId()
  const titleId = useId()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [query, setQuery] = useState('')
  const [recentIds, setRecentIds] = useState<string[]>([])
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    'idle',
  )
  const [index, setIndex] = useState<ReturnType<typeof buildSearchIndex> | null>(
    null,
  )
  const [activeIndex, setActiveIndex] = useState(-1)
  const [preview,setPreview] = useState<CelestialObject|null>(null)
  const resultsRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const returnTo = useRef<{buttonId:string; list:number; body:number}|null>(null)

  function showDetails(object:CelestialObject,button:HTMLButtonElement) {
    returnTo.current = {buttonId:button.id,list:resultsRef.current?.scrollTop ?? 0,body:bodyRef.current?.scrollTop ?? 0}
    setPreview(object)
  }

  useLayoutEffect(()=>{
    if (!open) { returnTo.current = null; return }
    if (preview) {
      bodyRef.current?.scrollTo(0,0)
    } else if (returnTo.current) {
      const {buttonId,list,body} = returnTo.current
      resultsRef.current?.scrollTo(0,list)
      bodyRef.current?.scrollTo(0,body)
      document.getElementById(buttonId)?.focus({preventScroll:true})
      returnTo.current = null
    }
  },[open,preview])

  useEffect(() => {
    if (!open) return
    setRecentIds(readRecentCelestialIds())
  },[open])

  useEffect(() => {
    if (!open) return
    const onKey = (event:globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (preview) setPreview(null)
      else onOpenChange(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onOpenChange, preview])

  useEffect(() => {
    if (open && !isPhone && !events) inputRef.current?.focus({preventScroll:true})
  }, [open,isPhone,events])

  useEffect(() => {
    if (!open) {
      setPreview(null)
      setSector(0)
      setQuery('')
      setActiveIndex(-1)
      return
    }
    if (index) {
      setStatus('ready')
      return
    }
    let cancelled = false
    setStatus('loading')
    void loadCelestialCatalog()
      .then((catalog) => {
        if (cancelled) return
        setIndex(buildSearchIndex(catalog))
        setStatus('ready')
      })
      .catch(() => {
        if (cancelled) return
        setStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [open, index])

  const showRecent = !query.trim()
  const {utc,lat,lon} = meteors
  const site = {lat,lon,elevationM}
  const fr = locale==='fr'
  const candidates = useMemo(()=>{
    if (!index || !open || events) return []
    if (!showRecent) return searchCelestialObjects(index,query,sector ? index.length : 12)
    const entries = index.filter(({object})=>recentIds.includes(object.id) || defaults.includes(object.id))
    return entries.map(({object})=>({object,matchedOn:''}))
  },[index,open,events,query,showRecent,recentIds,sector])

  const ids = showRecent ? recentIds : null
  const {hits,featured} = useMemo(()=>searchPreview(candidates,ids,{lat,lon,elevationM},utc,sector,horizon),
    [candidates,ids,lat,lon,elevationM,utc,sector,horizon])

  const target = featured?.object
  const date = target ? civilDateFromUtc(utc,site) : ''
  const culmination = useMemo(()=>target
    ? computeDayVisibility(target,date,lat,lon,elevationM).culmination?.datetimeLocal
    : null,[target,date,lat,lon,elevationM])
  useEffect(() => {
    setActiveIndex(!showRecent && hits.length ? 0 : -1)
  }, [candidates,hits.length,showRecent])

  const pick = (object: CelestialObject) => {
    rememberCelestialId(object.id)
    onSelect(object)
    onOpenChange(false)
    setQuery('')
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!hits.length) return
      const next = event.key === 'ArrowDown'
        ? (activeIndex + 1) % hits.length
        : activeIndex <= 0 ? hits.length - 1 : activeIndex - 1
      setActiveIndex(next)
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({block:'nearest'})
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const hit = hits[activeIndex] ?? featured ?? hits[0]
      if (hit) pick(hit.object)
    }
  }

  const objects: ReactNode = (
    <>
      <form
        className="library-filters sky-search-form"
        onSubmit={(event) => {
          event.preventDefault()
          const hit = hits[activeIndex] ?? featured ?? hits[0]
          if (hit) pick(hit.object)
        }}
      >
        <input
          ref={inputRef}
          className="celestial-search__input"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={t('celestial.search.placeholder')}
          aria-label={t('celestial.search.aria')}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined
          }
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <DirectionFilter value={sector} onChange={setSector}/>
      </form>

      {status === 'loading' ? (
        <p className="celestial-search__hint">{t('celestial.search.loading')}</p>
      ) : null}
      {status === 'error' ? (
        <p className="celestial-search__hint celestial-search__hint--error">
          {t('celestial.search.error')}
        </p>
      ) : null}
      {status === 'ready' && !featured && !hits.length ? (
        <p className="celestial-search__hint">{t('common.searchNoResultsDot')}</p>
      ) : null}

      {hits.length || featured ? (
        <div ref={resultsRef} className="framings-panel__scroll sky-results">
          {featured?.position && <button id={listId+'-featured'} className="sky-feature" type="button" onClick={e=>showDetails(featured.object,e.currentTarget)}>
            <span className="sky-kicker"><strong>{fr?'À la une':'Featured'}</strong>{civilClockFromUtc(utc,site).slice(0,5)}</span>
            <span className="sky-heading">
              <span><strong className="framings-item__name">{resultName(featured.object,fr)}</strong>
                <span className="sky-caption">{[typeLabel(featured.object.type),constellationLabel(featured.object.constellation?.replace(/^Se[12]$/,'Ser'))].filter(Boolean).join(' · ')}</span>
              </span>
              <SkyBearing alt={featured.position.altitudeDeg} az={featured.position.azimuthDeg}/>
            </span>
            <AltitudeCurve target={featured.object} utc={utc} {...site} large/>
            <span className="sky-foot"><span>{culmination && (fr?'Culmination':'Transit')+' · '+culmination}</span>
              <strong>{fr?'Voir la fiche':'Details'} ›</strong></span>
          </button>}
          {!!hits.length && <section className="framings-night">
            {showRecent ? (
              <header className="framings-night__header"><h3 id={`${listId}-recent`}>
                {recentIds.length ? t('map.searchRecent') : fr?'Autres cibles':'Other targets'}
              </h3><small>{hits.length}</small></header>
            ) : null}
            <ul
              id={listId}
              className="framings-list"
              role="listbox"
              aria-label={t('celestial.search.resultsAria')}
              aria-labelledby={showRecent ? `${listId}-recent` : undefined}
            >
              {hits.map((hit, i) => {
                const active = i === activeIndex
                const selected = hit.object.id === selectedId
                return (
                  <li key={hit.object.id} role="presentation" className={active || selected ? 'framings-item is-active' : 'framings-item'}>
                    <button
                      type="button"
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={active}
                      className="framings-item__row sky-object"
                      onMouseEnter={() => setActiveIndex(i)}
                      onClick={e => showDetails(hit.object,e.currentTarget)}
                    >
                      <span className="framings-item__details">
                        <span className="framings-item__name">
                          {resultName(hit.object,fr)}
                        </span>
                        <span className="framings-item__meta">
                          <span className="framings-item__type">
                            {typeLabel(hit.object.type)}
                          </span>
                          {hit.matchedOn &&
                          normalizeLoose(hit.matchedOn) !==
                            normalizeLoose(hit.object.name) &&
                          normalizeLoose(hit.matchedOn) !==
                            normalizeLoose(celestialObjectDisplayName(hit.object)) ? (
                            <span className="framings-item__focal">
                              {hit.matchedOn}
                            </span>
                          ) : hit.object.mag != null ? (
                            <span className="framings-item__focal">
                              {t('celestial.search.mag', {
                                mag: hit.object.mag.toFixed(1),
                              })}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      {hit.position && <>
                        <AltitudeCurve target={hit.object} utc={utc} {...site}/>
                        <SkyBearing az={hit.position.azimuthDeg} alt={hit.position.altitudeDeg} blocked={hit.blocked}/>
                      </>}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>}
        </div>
      ) : null}
    </>
  )

  const searchBody = preview ? <>
    <button className="sky-back" type="button" autoFocus onClick={()=>setPreview(null)}>
      ‹ {t('celestial.target.backToResults')}
    </button>
    <div className="framings-panel__scroll">
      <CelestialTargetCard object={preview} date={civilDateFromUtc(utc,site)} playheadUtcMs={utc}
        {...site} onPick={()=>pick(preview)}/>
    </div>
  </> : <>
    <nav className="framings-panel__display sky-search-tabs" aria-label={t('immersive.searchCelestial')}>
      <button className={events?'framings-panel__display-btn':'framings-panel__display-btn is-active'}
        aria-pressed={!events} onClick={()=>setEvents(false)}>
        <ConstellationsIcon /> {locale==='fr'?'Objets célestes':'Sky objects'}
      </button>
      <button className={events?'framings-panel__display-btn is-active':'framings-panel__display-btn'}
        aria-pressed={events} onClick={()=>setEvents(true)}>
        <CalendarIcon /> {locale==='fr'?'Événements':'Events'}
      </button>
    </nav>
    {events ? <SkyEventsPanel control={meteors} onChoose={()=>{
      onEvent()
      if (isPhone) onOpenChange(false)
    }}/> : objects}
  </>

  if (!open) return null
  const close = () => onOpenChange(false)
  return createPortal(
    <aside className="my-events-rail sky-search-rail" aria-labelledby={titleId}>
      <MobileRailChrome onClose={close} sheetClassName="my-events-rail__sheet"
        desktopWidthPx={railWidthPx} onDesktopWidthChange={onRailWidthChange}>
        <header className="my-events-rail__header">
          <h2 className="my-events-rail__title" id={titleId}>
            {locale==='fr'?'Explorer le ciel':'Explore the sky'}
          </h2>
          <button type="button" className="my-events-rail__close" aria-label={t('common.close')} onClick={close}>
            <CompactCloseIcon size={16}/>
          </button>
        </header>
        <div className="my-events-rail__body" ref={bodyRef}><div className="framings-panel">{searchBody}</div></div>
      </MobileRailChrome>
    </aside>, document.querySelector('.app') ?? document.body
  )
}

function normalizeLoose(value: string): string {
  return value.trim().toLowerCase()
}
