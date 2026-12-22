import {
  useEffect,
  useId,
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
  type SearchHit,
} from './celestialObjects'
import { readRecentCelestialIds, rememberCelestialId } from './celestialObjects/recent'
import { useLocale } from './i18n'
import { SkyEventsPanel } from './SkyEventsPanel'
import type { MeteorControl } from './useMeteorShowers'
import './skySearch.css'
import { OPERATE_PHONE_MQ, useMatchMedia } from './useMatchMedia'
import { MobileRailChrome } from './MobileRailChrome'
import { CalendarIcon, CompactCloseIcon, ConstellationsIcon, ChevronRightIcon } from './psIcons'

type CelestialSearchPanelProps = {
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
  meteors, onEvent,
  open,
  onOpenChange,
  onSelect,
  selectedId,
}: CelestialSearchPanelProps) {
  const { t,locale } = useLocale()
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

  useEffect(() => {
    if (!open) return
    setRecentIds(readRecentCelestialIds())
    const onKey = (event:globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onOpenChange(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  useEffect(() => {
    if (open && !isPhone && !events) inputRef.current?.focus({preventScroll:true})
  }, [open,isPhone,events])

  useEffect(() => {
    if (!open) {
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
  const hits = useMemo<Pick<SearchHit, 'object' | 'matchedOn'>[]>(() => {
    if (!index) return []
    if (!showRecent) return searchCelestialObjects(index, query, 12)
    const ids = recentIds.length ? recentIds : ['body:moon','body:venus','body:mars','body:jupiter','body:saturn','body:sun']
    return ids.flatMap((id) => {
      const entry = index.find(({ object }) => object.id === id)
      return entry ? [{ object: entry.object, matchedOn: '' }] : []
    })
  }, [index, query, recentIds, showRecent])

  useEffect(() => {
    setActiveIndex(hits.length ? 0 : -1)
  }, [hits])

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
      const hit = hits[activeIndex] ?? hits[0]
      if (hit) pick(hit.object)
    }
  }

  const objects: ReactNode = (
    <>
      <form
        className="library-filters sky-search-form"
        onSubmit={(event) => {
          event.preventDefault()
          const hit = hits[activeIndex] ?? hits[0]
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
      </form>

      {status === 'loading' ? (
        <p className="celestial-search__hint">{t('celestial.search.loading')}</p>
      ) : null}
      {status === 'error' ? (
        <p className="celestial-search__hint celestial-search__hint--error">
          {t('celestial.search.error')}
        </p>
      ) : null}
      {status === 'ready' && query.trim() && !hits.length ? (
        <p className="celestial-search__hint">{t('common.searchNoResultsDot')}</p>
      ) : null}

      {hits.length ? (
        <div className="framings-panel__scroll sky-results">
          <section className="framings-night">
            {showRecent ? (
              <header className="framings-night__header"><h3 id={`${listId}-recent`}>
                {recentIds.length ? t('map.searchRecent') : locale==='fr'?'Système solaire':'Solar system'}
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
                      onClick={() => pick(hit.object)}
                    >
                      <span className="framings-item__details">
                        <span className="framings-item__name">
                          {celestialObjectDisplayName(hit.object)}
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
                      <ChevronRightIcon />
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        </div>
      ) : null}
    </>
  )

  const searchBody = <>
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
        <div className="my-events-rail__body"><div className="framings-panel">{searchBody}</div></div>
      </MobileRailChrome>
    </aside>, document.querySelector('.app') ?? document.body
  )
}

function normalizeLoose(value: string): string {
  return value.trim().toLowerCase()
}
