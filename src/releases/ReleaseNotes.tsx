import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { APP_VERSION } from '../appMeta'
import { useLocale } from '../i18n'
import { CompactCloseIcon } from '../psIcons'
import { acknowledge, history, lastSeen, unseen, versionKey } from './history'
import './releaseNotes.css'

const openEvent = 'astro-planner:release-notes'
const copy = {
  fr: {
    title: 'Quoi de neuf dans Sphere ?', history: 'Historique des versions',
    features: 'Nouveautés', improvements: 'Améliorations', fixes: 'Correctifs',
    done: 'C’est compris',
  },
  en: {
    title: 'What’s new in Sphere?', history: 'Version history',
    features: 'New features', improvements: 'Improvements', fixes: 'Bug fixes',
    done: 'Got it',
  },
}

export function ReleaseHistoryButton({ closeSettings }: { closeSettings: () => void }) {
  const { locale } = useLocale()
  return (
    <button type="button" className="settings-panel__intro-action" onClick={() => {
      closeSettings()
      window.dispatchEvent(new Event(openEvent))
    }}>
      {copy[locale].history}
    </button>
  )
}

export function ReleaseNotes({ skipAutoOpen }: { skipAutoOpen: boolean }) {
  const { locale, t } = useLocale()
  const labels = copy[locale]
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState<'news' | 'history' | null>(() =>
    !skipAutoOpen && unseen(history, lastSeen()).length ? 'news' : null,
  )
  const entries = mode === 'history' ? history : mode === 'news' ? unseen(history, lastSeen()) : []
  const visible = !!mode && entries.length > 0

  useEffect(() => {
    const show = () => setMode('history')
    const sync = (event: StorageEvent) => {
      if (event.key === versionKey && !unseen(history, lastSeen()).length) {
        setMode(current => current === 'news' ? null : current)
      }
    }
    window.addEventListener(openEvent, show)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(openEvent, show)
      window.removeEventListener('storage', sync)
    }
  }, [])

  useEffect(() => {
    const node = dialog.current
    if (!node || !visible) return
    node.showModal()
    return () => node.close()
  }, [visible])

  if (!visible) return null
  function dismiss() {
    acknowledge(APP_VERSION)
    setMode(null)
  }

  return createPortal(
    <dialog ref={dialog} className="release-notes" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); dismiss() }}
      onKeyDown={event => event.stopPropagation()}>
      <header className="settings-panel__header">
        <h2 className="settings-panel__title" id={titleId}>{mode === 'news' ? labels.title : labels.history}</h2>
        <button type="button" className="settings-panel__close" aria-label={t('common.close')}
          onClick={dismiss}><CompactCloseIcon size={14} /></button>
      </header>
      <div className="release-notes__body" tabIndex={0}>
        {entries.map(entry => (
          <article key={entry.version}>
            <h3>v{entry.version}</h3>
            {(['features', 'improvements', 'fixes'] as const).map(group =>
              entry[group].length > 0 && (
                <section key={group}>
                  <h4>{labels[group]}</h4>
                  <ul>{entry[group].map(item => <li key={item.en}>{item[locale]}</li>)}</ul>
                </section>
              ),
            )}
          </article>
        ))}
      </div>
      <footer>
        <button type="button" onClick={dismiss}>
          {mode === 'news' ? labels.done : t('common.close')}
        </button>
      </footer>
    </dialog>, document.body,
  )
}
