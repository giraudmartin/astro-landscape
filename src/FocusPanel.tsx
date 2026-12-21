import { useLocale } from './i18n'
import { CaptureInput } from './NpfInputs'
import { blurCoefficients, focusTargets, skyFocus, type FocusState } from './terrainFocus'
import { focusPlan } from './photoPlanning'

export function FocusPanel({ state, change, focal, crop, aperture, setAperture }: {
  state: FocusState
  change: (patch: Partial<FocusState>) => void
  focal: number
  crop: number
  aperture: number
  setAperture: (n: number) => void
}) {
  const { t, locale } = useLocale()
  const plan = focusPlan(focal, aperture, crop, state.nearest)
  const stack = state.mode === 'stack'
  const targets = focusTargets(state, plan)
  const distance = (n: number) => n === Infinity ? '∞' :
    n.toLocaleString(locale, { maximumFractionDigits: n < 1 ? 3 : 2 }) + ' m'
  const valid = targets.length > 0 && targets[0]! > focal/1000
  const sky = valid ? skyFocus({ focal, hyper:plan.hyper, targets }) : null
  const [a,b] = blurCoefficients(focal, plan.hyper, targets[0] ?? Infinity)
  const near = b / (a + 1)
  const far = targets.length > 1 || a <= 1 + 1e-8 ? Infinity : b / (a - 1)
  const modeHelp = {
    hyper: t('viewfinder.tlapse.hyperHelp', { target: distance(plan.hyper), near: distance(plan.hyper / 2) }),
    infinity: t('viewfinder.tlapse.infinityHelp', { near: distance(plan.hyper - focal / 1000) }),
    manual: t('viewfinder.tlapse.manualHelp'),
    stack: t(plan.complete && !plan.distances.length ? 'viewfinder.tlapse.stackEnough' : 'viewfinder.tlapse.focusStackHelp'),
  }
  return <>
    <section className="focus-panel">
      <h3>{t('viewfinder.tlapse.focusMode')}</h3>
      <div className="focus-options">
        {(['hyper','infinity','manual','stack'] as const).map((mode,i) =>
          <button type="button" key={mode} aria-pressed={state.mode === mode}
            onClick={() => change({ mode, missed:false, step:'all' })}>
            {[t('viewfinder.tlapse.hyper'),t('viewfinder.tlapse.focusInfinity'),
              t('viewfinder.tlapse.focusManual'),t('viewfinder.tlapse.focusStack')][i]}
          </button>)}
      </div>
      <p className="focus-mode-help" aria-live="polite">{modeHelp[state.mode]}</p>
      <div className="focus-options">
        <CaptureInput label={t('viewfinder.tlapse.aperture')} prefix="f/" min={0.5} max={64}
          value={aperture} onChange={setAperture} />
        {stack ? <div>
          <span className="vf-camera-pop__label">{t('viewfinder.tlapse.foreground')}</span>
          <output>{state.nearest ? distance(state.nearest) : '—'}</output>
        </div> : state.mode === 'manual' ?
          <CaptureInput label={t('viewfinder.tlapse.focusDistance')}
            min={0.01} max={300000} value={state.manual}
            onChange={manual => change({manual})} />
          : <div><span className="vf-camera-pop__label">{t('viewfinder.tlapse.focusMode')}</span>
            <b>{distance(targets[0]!)}</b></div>}
      </div>
      {stack ? <small>{t(state.nearest ? 'viewfinder.tlapse.autoTerrain' : 'viewfinder.tlapse.noTerrain')}</small>
        : state.mode !== 'manual' && <small>{t('viewfinder.tlapse.focusPick')}</small>}
      {state.missed && <small role="status">{t('viewfinder.tlapse.pickMiss')}</small>}
    </section>
    {(!stack || state.nearest > 0) && <section className="focus-panel">
      <h3>{t('viewfinder.tlapse.depthGroup')}</h3>
      {stack && plan.complete && <div className="focus-options">
        {plan.distances.map((d,i) => <button key={i} type="button" aria-pressed={state.step===i}
          onClick={() => change({step:i})}>{i+1} · {distance(d)}</button>)}
        <button type="button" aria-pressed={state.step==='stars'} onClick={() => change({step:'stars'})}>
          {t('viewfinder.tlapse.infinity')}</button>
        <button type="button" aria-pressed={state.step==='all'} onClick={() => change({step:'all'})}>
          {t('viewfinder.tlapse.coverage')}</button>
      </div>}
      {valid ? <div className="review-stats">
        <span>{t('viewfinder.tlapse.focusNear')}<b>{distance(near)}</b></span>
        <span>{t('viewfinder.tlapse.focusFar')}<b>{distance(far)}</b></span>
      </div> : <small>{t(stack ? 'viewfinder.tlapse.focusLimit' : 'viewfinder.tlapse.focusInvalid')}</small>}
      {sky && <div className="focus-sky" data-level={sky.level} role="status">
        <span>{t('viewfinder.tlapse.skyFocus')}</span>
        <strong>{t(`viewfinder.tlapse.${sky.level}`)}</strong>
      </div>}
      <div className="focus-key">
        <span>{t('viewfinder.tlapse.sharp')}</span><span>{t('viewfinder.tlapse.borderline')}</span>
        <span>{t('viewfinder.tlapse.soft')}</span>
      </div>
      <small>{t('viewfinder.tlapse.focusHelp')} {Math.round(plan.coc*1000)}&nbsp;µm</small>
      {!stack && <small>{t('viewfinder.tlapse.reliefHint')}</small>}
    </section>}
  </>
}
