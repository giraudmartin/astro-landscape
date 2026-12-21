import { useId, useRef, useState } from 'react'
import { cameraProfiles } from './cameraProfiles'
import { useT } from './i18n'
import { SENSOR_FORMAT_SHORT } from './lensFov'
import { ChevronDownIcon } from './psIcons'

function searchKey(name: string) {
  return name.toLowerCase().replace(/α/g, 'a').replace(/mark|eos|lumix|[\s-]/g, '')
}

export function CameraPicker({ value, choose }: {
  value?: string
  choose: (name?: string) => void
}) {
  const t = useT()
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [query, setQuery] = useState<string | null>(null)
  const [index, setIndex] = useState(0)
  const filter = searchKey(query ?? '')
  const results = cameraProfiles.filter(profile => searchKey(profile.name).includes(filter))
  if (filter) results.sort((a, b) =>
    Number(searchKey(b.name).endsWith(filter)) - Number(searchKey(a.name).endsWith(filter)))
  const options = filter ? results : [undefined, ...results]
  const close = () => {
    setQuery(null)
    trigger.current?.focus()
  }
  const select = (name?: string) => {
    choose(name)
    close()
  }
  return (
    <div className="camera-picker" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setQuery(null)
    }}>
      <label htmlFor={id} className="vf-camera-pop__label">{t('viewfinder.tlapse.body')}</label>
      <button ref={trigger} id={id} type="button" className="moon-preview-select-trigger"
        aria-haspopup="listbox" aria-expanded={query !== null}
        onClick={() => { setIndex(0); setQuery(query === null ? '' : null) }}>
        <span>{value ?? t('viewfinder.tlapse.manual')}</span>
        <ChevronDownIcon size={14} />
      </button>
      {query !== null && (
        <div className="camera-picker__menu moon-preview-select-menu">
          <input autoFocus role="combobox" aria-expanded="true" aria-controls={id + '-models'}
            aria-label={t('viewfinder.tlapse.search')} placeholder={t('viewfinder.tlapse.search')}
            aria-activedescendant={options.length ? id + '-' + index : undefined}
            value={query} onChange={event => {
              setQuery(event.target.value)
              setIndex(0)
              event.target.nextElementSibling?.scrollTo(0, 0)
            }}
            onKeyDown={event => {
              event.stopPropagation()
              if (event.key === 'Escape') close()
              if (!options.length) return
              if (event.key === 'Enter') {
                event.preventDefault()
                select(options[index]?.name)
              }
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
                setIndex(next)
                document.getElementById(id + '-' + next)?.scrollIntoView({ block: 'nearest' })
              }
            }} />
          <div id={id + '-models'} role="listbox" aria-label={t('viewfinder.tlapse.body')}>
            {options.map((profile, i) => (
              <button type="button" tabIndex={-1} key={profile?.name ?? 'manual'} id={id + '-' + i}
                role="option" aria-selected={value === profile?.name}
                className={'moon-preview-select-option' + (i === index ? ' is-highlighted' : '')}
                onMouseDown={event => event.preventDefault()} onClick={() => select(profile?.name)}>
                {profile?.name ?? t('viewfinder.tlapse.manual')}
                {profile && <small>{SENSOR_FORMAT_SHORT[profile.format]} · {profile.megapixels} MP</small>}
              </button>
            ))}
          </div>
          {!options.length && <p className="vf-camera-pop__hint">{t('viewfinder.tlapse.notFound')}</p>}
        </div>
      )}
    </div>
  )
}
