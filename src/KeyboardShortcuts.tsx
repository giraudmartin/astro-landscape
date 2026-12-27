import { useLocale } from './i18n'

const groups = [
  {
    title: 'view',
    rows: [
      ['move', [['arrows']]],
      ['speed', [['X']]],
      ['dock', [['esc']]],
      ['resize', [['horizontal']]],
    ],
  },
  {
    title: 'time',
    rows: [
      ['minute', [['horizontal']]],
      ['quarter', [['shift', 'horizontal']]],
      ['range', [['horizontal']]],
      ['ten', [['shift', 'horizontal']]],
      ['play', [['esc']]],
    ],
  },
  {
    title: 'objects',
    rows: [
      ['copy', [['D']]],
      ['remove', [['del']]],
      ['finish', [['enter']]],
      ['rotate', [['horizontal']]],
    ],
  },
  {
    title: 'photo',
    rows: [
      ['shutter', [['arrows']]],
      ['fast', [['shift', 'arrows']]],
      ['fit', [['0']]],
      ['clean', [['enter']]],
      ['pan', [['space']]],
      ['undo', [['ctrl', 'Z']]],
      ['redo', [['ctrl', 'shift', 'Z'], ['ctrl', 'Y']]],
    ],
  },
  {
    title: 'general',
    rows: [
      ['focus', [['Tab']]],
      ['previous', [['shift', 'Tab']]],
      ['search', [['vertical']]],
      ['select', [['enter']]],
      ['close', [['esc']]],
      ['opacity', [['arrows']]],
      ['limits', [['home'], ['end']]],
      ['intro', [['horizontal']]],
    ],
  },
] as const

export function KeyboardShortcuts() {
  const { t } = useLocale()
  const labels: Record<string, string> = {
    arrows: '← ↑ ↓ →', horizontal: '← →', vertical: '↑ ↓', ctrl: 'Ctrl',
    shift: t('settings.shortcuts.shift'),
    enter: t('settings.shortcuts.enter'),
    del: t('settings.shortcuts.del'),
    esc: t('settings.shortcuts.esc'),
    space: t('settings.shortcuts.space'),
    home: t('settings.shortcuts.home'),
    end: t('settings.shortcuts.end'),
  }

  return (
    <div className="settings-shortcuts">
      <p className="settings-panel__hint">{t('settings.shortcuts.hint')}</p>
      {groups.map(({ title, rows }) => (
        <section key={title}>
          <h4>{t(`settings.shortcuts.${title}`)}</h4>
          <dl>
            {rows.map(([action, alternatives]) => (
              <div key={action}>
                <dt>{t(`settings.shortcuts.${action}`)}</dt>
                <dd>
                  {alternatives.map((keys, index) => (
                    <span key={keys.join('+')}>
                      {index > 0 && t('settings.shortcuts.or')}
                      {keys.map((key, i) => (
                        <span key={key}>
                          {i > 0 && '+'}
                          <kbd>{labels[key] ?? key}</kbd>
                        </span>
                      ))}
                    </span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}
