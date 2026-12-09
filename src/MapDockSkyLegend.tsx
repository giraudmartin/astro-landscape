import { useMemo, type CSSProperties } from 'react'
import { useT } from './i18n'
import {
  groupSkyLegend,
  type DockSkyOverlay,
  type LegendBodyGroup,
  type LegendEventRow,
} from './immersiveMapDock'
import { CompactCloseIcon } from './psIcons'

function clockOrEmpty(line: string | null | undefined): string {
  if (!line) return '-'
  const m = line.match(/\b(\d{2}:\d{2})\b/)
  if (m) return m[1]!
  return '…'
}

function eventOf(group: LegendBodyGroup, kind: 'rise' | 'set'): LegendEventRow | null {
  return group.events.find((e) => e.kind === kind) ?? null
}

export function MapDockSkyLegend({
  sky,
  open,
  onClose,
}: {
  sky: DockSkyOverlay | null
  open: boolean
  onClose: () => void
}) {
  const t = useT()
  const model = useMemo(() => (sky ? groupSkyLegend(sky) : null), [sky])

  if (!open || !model || model.groups.length === 0) return null

  const rise = t('immersive.mapDock.legendRise')
  const set = t('immersive.mapDock.legendSet')
  const flat = t('immersive.mapDock.legendFlat')
  const relief = t('immersive.mapDock.legendRelief')
  const arrow = '→'

  return (
    <section
      className="map-dock-sky-legend"
      aria-label={t('immersive.mapDock.legendTitle')}
    >
      <header className="map-dock-sky-legend__bar">
        <h2 className="map-dock-sky-legend__title">{t('immersive.mapDock.legendTitle')}</h2>
        <button
          type="button"
          className="map-dock-sky-legend__collapse"
          aria-label={t('immersive.mapDock.legendCollapse')}
          title={t('immersive.mapDock.legendCollapse')}
          onClick={onClose}
        >
          <CompactCloseIcon size={14} />
        </button>
      </header>

      <div className="mdsl-propal mdsl-propal--5">
        <div className="mdsl-table-head" aria-hidden="true">
          <span />
          <span>
            {rise}
            <small>
              {flat} {arrow} {relief}
            </small>
          </span>
          <span>
            {set}
            <small>
              {flat} {arrow} {relief}
            </small>
          </span>
        </div>
        {model.groups.map((group) => {
          const riseEv = eventOf(group, 'rise')
          const setEv = eventOf(group, 'set')
          return (
            <div
              key={group.body}
              className="mdsl-table-row"
              style={{ '--ray-color': group.color } as CSSProperties}
            >
              <div className="mdsl-who">
                <span className="mdsl-who__dot" aria-hidden="true" />
                <b className="mdsl-who__name">{group.name}</b>
                {group.live ? (
                  <em
                    className={
                      group.liveFaded ? 'mdsl-who__live is-faded' : 'mdsl-who__live'
                    }
                  >
                    {group.live}
                  </em>
                ) : null}
              </div>
              <div className="mdsl-table-cell">
                <small className="mdsl-table-cell__label">{rise}</small>
                <b>{clockOrEmpty(riseEv?.flatLine)}</b>
                <span aria-hidden="true">{arrow}</span>
                <b className="is-relief">{clockOrEmpty(riseEv?.reliefLine)}</b>
              </div>
              <div className="mdsl-table-cell">
                <small className="mdsl-table-cell__label">{set}</small>
                <b>{clockOrEmpty(setEv?.flatLine)}</b>
                <span aria-hidden="true">{arrow}</span>
                <b className="is-relief">{clockOrEmpty(setEv?.reliefLine)}</b>
              </div>
            </div>
          )
        })}
      </div>

      {model.hasReliefClock || model.reliefPending ? (
        <footer className="map-dock-sky-legend__foot">
          {model.hasReliefClock
            ? t('immersive.mapDock.legendKeyFlatRelief', { flat, relief })
            : t('immersive.mapDock.reliefPending')}
        </footer>
      ) : null}
    </section>
  )
}
