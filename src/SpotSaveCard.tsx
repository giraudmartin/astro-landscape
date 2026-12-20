import { useT } from './i18n'
import { OPERATE_PHONE_MQ, useMatchMedia } from './useMatchMedia'

type SpotSaveCardProps = {
  mode: 'save' | 'edit'
  name: string
  lat: number
  lon: number
  /** Let map clicks through so the pin can be relocated under the card. */
  mapPass?: boolean
  /** What relocates the spot: a map click (globe) or the docked tripod (3D). */
  moveWith?: 'map' | 'tripod'
  onNameChange: (name: string) => void
  onClose: () => void
  onSubmit: () => void
  framingCount?: number
  onFramings?: () => void
  onDelete?: () => void
}

export function SpotSaveCard({
  mode,
  name,
  lat,
  lon,
  mapPass = false,
  moveWith = 'map',
  onNameChange,
  onClose,
  onSubmit,
  framingCount,
  onFramings,
  onDelete,
}: SpotSaveCardProps) {
  const t = useT()
  const isPhone = useMatchMedia(OPERATE_PHONE_MQ)
  const title =
    mode === 'save' ? t('spots.save.title') : t('spots.save.editTitle')
  const intro =
    mode === 'save'
      ? t('spots.save.introSave')
      : !mapPass
        ? t('spots.save.introEdit')
        : moveWith === 'tripod'
          ? t('spots.save.introEditMoveTripod')
          : t('spots.save.introEditMove')

  return (
    <div
      className={
        mapPass
          ? 'spot-save-card-backdrop spot-save-card-backdrop--map-pass'
          : 'spot-save-card-backdrop'
      }
      role="presentation"
      onMouseDown={(event) => {
        if (mapPass) return
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <form
        className="spot-save-card"
        role="dialog"
        aria-modal={!mapPass}
        aria-labelledby="spot-save-card-title"
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <div className="map-card map-card--spot-save">
          <header className="map-card__header">
            <h2 className="map-card__title" id="spot-save-card-title">
              {title}
            </h2>
            <button
              type="button"
              className="spot-save-card__close"
              aria-label={t('common.close')}
              onClick={onClose}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </header>
          <div className="map-card__body">
            <p className="spot-save-card__intro">{intro}</p>
            <label className="spot-save-card__field">
              <span>{t('spots.save.nameLabel')}</span>
              <input
                autoFocus
                value={name}
                onChange={(event) => onNameChange(event.target.value)}
                placeholder={t('spots.save.placeholder')}
                maxLength={80}
              />
            </label>
            <p className="spot-save-card__coordinates">
              {Math.abs(lat).toFixed(5)}°{lat >= 0 ? 'N' : 'S'} ·{' '}
              {Math.abs(lon).toFixed(5)}°{lon >= 0 ? 'E' : 'W'}
              {mapPass ? (
                <span className="spot-save-card__coordinates-hint">
                  {' '}
                  {t(
                    moveWith === 'tripod'
                      ? 'spots.save.moveHintTripod'
                      : isPhone
                        ? 'spots.save.moveHintTouch'
                        : 'spots.save.moveHint',
                  )}
                </span>
              ) : null}
            </p>
            {!!framingCount && <button type="button" className="spot-framing-count" onClick={onFramings}>
              {t('framings.titleImmersive')} ({framingCount})
            </button>}
            <div
              className={
                mode === 'edit'
                  ? 'spot-save-card__actions spot-save-card__actions--edit'
                  : 'spot-save-card__actions'
              }
            >
              {mode === 'edit' && onDelete ? (
                <button
                  type="button"
                  className="spot-save-card__delete"
                  onClick={onDelete}
                >
                  {t('common.delete')}
                </button>
              ) : null}
              <button type="submit" className="control-panel__primary">
                {t('common.save')}
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  )
}
