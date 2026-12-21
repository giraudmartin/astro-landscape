import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocale } from './i18n'
import { CaptureInput, useNpfText, type NpfResult } from './NpfInputs'
import { FocusPanel } from './FocusPanel'
import { focusTargets, initialFocus, nearestTerrainDepth, type FocusPass } from './terrainFocus'
import { PhotoViewport, type StackPreview } from './PhotoViewport'
import { CompactCloseIcon, SaveIcon } from './psIcons'
import { stackPlan, stackMask, focusPlan, type SkyFrame } from './photoPlanning'
import { SIDEREAL_DEG_PER_S, TIMELAPSE_POSE_MAX_S, TIMELAPSE_INTERVAL_MAX_S, timelapseRuleOf500PoseS } from './timelapse'
import type { TimelapsePlan } from './timelapse'

export function TimelapsePhoto({ source, plan, index, focal, close, standalone, npf, onPoseChange, onApertureChange,
  crop, trails, onTrailsChange, skyFrame, onTracking, terrainDepth, onFocus, focused }: {
  terrainDepth: (u: number, v: number) => number
  focused: HTMLCanvasElement | null
  onFocus: (pass: FocusPass | null) => void
  onTracking: (tracked: boolean) => void
  crop: number
  trails: boolean
  onTrailsChange: (value: boolean) => void
  skyFrame: SkyFrame
  onPoseChange: (seconds: number) => void
  onApertureChange: (aperture: number) => void
  standalone: boolean
  source: HTMLCanvasElement | null | undefined
  plan: TimelapsePlan
  index: number
  focal: number
  npf: NpfResult
  close: () => void
}) {
  const { t, locale } = useLocale()
  const modal = useRef<HTMLDialogElement>(null)
  const [clean, setClean] = useState(false)
  const [tab, setTab] = useState<'single' | 'stack' | 'focus'>('single')
  const restoreTrails = useRef(false)
  function selectTab(next: typeof tab) {
    if (tab === next) return
    if (next === 'stack') {
      restoreTrails.current = trails
      onTrailsChange(false)
    } else if (tab === 'stack') onTrailsChange(restoreTrails.current)
    setTab(next)
  }
  const [count, setCount] = useState(16)
  const [gap, setGap] = useState(2)
  const info = useNpfText(npf)
  const title = t('viewfinder.tlapse.review') + (standalone ? '' : ' · ' + (index + 1))
  const { poseS, aperture } = plan
  const fmt = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 3 })
  const duration = (s: number) => (s >= 60 ? Math.floor(s/60) + ' min ' : '') + fmt(s % 60) + ' s'
  const interval = Math.min(TIMELAPSE_INTERVAL_MAX_S, poseS + gap)
  const stack = stackPlan(count, poseS, interval)
  const { lat, yaw, pitch, roll, vfov, stereo } = skyFrame
  const [state, setSettings] = useState(initialFocus)
  const analyzing = tab === 'focus'
  const pass = useMemo(() => {
    if (!analyzing) return null
    const plan = focusPlan(focal, aperture, crop, state.nearest)
    const targets = focusTargets(state, plan)
    return targets.length && targets[0]! > focal/1000
      ? { focal, hyper:plan.hyper, targets, yaw, pitch } : null
  }, [analyzing, state, focal, aperture, crop, yaw, pitch])
  useLayoutEffect(() => { onFocus(pass) }, [pass, onFocus])

  function changeAperture(value: number) {
    onApertureChange(value)
    setSettings(old => ({ ...old, step:'all' }))
  }
  function measure(depth: number) {
    if (!(depth > 0 && Number.isFinite(depth))) {
      setSettings(old => ({ ...old, missed:true }))
      return
    }
    const metres = Math.round(depth * 1000)/1000
    setSettings(old => ({ ...old, missed:false, step:'all',
      mode:'manual', manual:metres }))
  }
  function changeFocus(patch: Partial<typeof state>) {
    const nearest = patch.mode === 'stack' ? nearestTerrainDepth(terrainDepth) : state.nearest
    setSettings(old => ({ ...old, nearest, missed:false, ...patch }))
  }
  const aspect = source ? source.width / source.height : 0
  const tracked = !npf
  const limit500 = timelapseRuleOf500PoseS(focal,crop)
  const within500 = poseS <= limit500 && info?.level === 'over'
  const [preview, setPreview] = useState<StackPreview>('crop')
  const mask = useMemo(() => tab === 'stack' && !tracked && aspect
    ? stackMask({ lat, yaw, pitch, roll, vfov, stereo }, aspect, count, stack.span) : null,
    [tab, tracked, lat, yaw, pitch, roll, vfov, stereo, aspect, count, stack.span])
  const area = mask ? mask.crop.scale ** 2 : 1
  const kept = Math.round(area * 1000) / 10
  useLayoutEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  function download() {
    if (!source) return
    const link = document.createElement('a')
    link.download = 'Sphere-' + focal + 'mm-' + plan.poseS + 's-' + (index + 1) + '.png'
    link.href = source.toDataURL('image/png')
    link.click()
  }

  return (
    <dialog ref={modal} className={'tl-photo' + (clean ? ' is-clean' : '')} aria-label={title}
      onCancel={event => { event.preventDefault(); close() }}
      onKeyDown={event => event.stopPropagation()}>
      {!clean && <header>
        <div className="review-body">
          <strong>{plan.cameraModel || plan.megapixels + ' MP'} · {focal} mm</strong>
          <small>{source && source.width + ' × ' + source.height + ' px'}</small>
        </div>
        {standalone && <nav>
          {(['single','focus','stack'] as const).map(id => <button key={id} type="button"
            className="tl-sheet" disabled={!source} aria-pressed={tab === id} onClick={() => selectTab(id)}>
            {t(`viewfinder.tlapse.${id}`)}
          </button>)}
        </nav>}
        <div className="review-actions">
          <button type="button" className="tl-photo__action" disabled={!source} onClick={download}
            aria-label={t('viewfinder.tlapse.downloadPhoto')} title={t('viewfinder.tlapse.downloadPhoto')}>
            <SaveIcon size={17} />
          </button>
          <button type="button" className="tl-photo__action tl-photo__close" onClick={close}
            aria-label={t('common.close')} title={t('common.close')}>
            <CompactCloseIcon size={20} />
          </button>
        </div>
      </header>}
      <PhotoViewport source={pass && focused ? focused : source} preview={mask ? preview : 'original'}
        depthAt={analyzing && !clean ? terrainDepth : undefined}
        pick={analyzing && state.mode !== 'stack' && !clean ? (u,v) => measure(terrainDepth(u,v)) : undefined} mask={clean ? null : mask} toggle={() => setClean(value => !value)} />
      {!clean && <aside key={tab} className="review-panel" data-mode={tab}>
        {analyzing ? <FocusPanel state={state} focal={focal} crop={crop} aperture={aperture}
          setAperture={changeAperture}
          change={changeFocus} /> : <>
        <section>
          <h3>{standalone ? t('viewfinder.tlapse.settingsGroup') : title}</h3>
          {standalone ? <>
            {tab === 'stack' && <div className="focus-options">
              <button type="button" aria-pressed={!tracked} onClick={() => onTracking(false)}>{t('viewfinder.tlapse.shortFixed')}</button>
              <button type="button" aria-pressed={tracked} onClick={() => onTracking(true)}>{t('viewfinder.tlapse.shortEq')}</button>
            </div>}
            <div className="tl-photo__settings">
              {tab === 'single' && <CaptureInput label={t('viewfinder.tlapse.aperture')} prefix="f/" min={0.5} max={64}
                value={aperture} onChange={changeAperture} />}
              <CaptureInput label={t('viewfinder.tlapse.pose')} min={0.001} max={TIMELAPSE_POSE_MAX_S}
                value={poseS} onChange={onPoseChange} />
              {tab === 'stack' && <>
                <CaptureInput label={t('viewfinder.tlapse.poses')} min={2} max={999} step={1}
                  value={count} onChange={setCount} />
                <CaptureInput label={t('viewfinder.tlapse.spacing')} min={poseS} max={TIMELAPSE_INTERVAL_MAX_S}
                  value={interval} onChange={value => setGap(value - poseS)} />
              </>}
            </div>
            {tab === 'stack' && <small>{t('viewfinder.tlapse.effectiveGap', { gap:fmt(Math.round((interval-poseS)*1000)/1000) })}</small>}
            {tab === 'single' && !tracked && <label className="review-trails">
              <input type="checkbox" checked={trails} onChange={e => onTrailsChange(e.target.checked)} />
              {t('viewfinder.tlapse.trailToggle')}
            </label>}
            {tab === 'single' && !tracked && trails && <>
              <div className="focus-options">
                {[1800, 3600, 10800, TIMELAPSE_POSE_MAX_S].map(seconds =>
                  <button type="button" key={seconds} aria-pressed={poseS === seconds}
                    onClick={() => onPoseChange(seconds)}>
                    {seconds < 3600 ? seconds / 60 + ' min' : seconds / 3600 + ' h'}
                  </button>)}
              </div>
              <small>{t('viewfinder.tlapse.skyRotation')} · {fmt(poseS * SIDEREAL_DEG_PER_S)}°</small>
            </>}
            {tab === 'single' && tracked && <button className="tl-sheet" onClick={() => onTracking(false)}>
              {t('viewfinder.tlapse.shortFixed')}</button>}
            {!stereo && <small>{t('viewfinder.tlapse.fallback')}</small>}
          </> : <span>f/{fmt(aperture)} · {fmt(poseS)} s · ISO {plan.iso}</span>}
        </section>
          {tab === 'stack' && <>
            <section className="stack-preview">
              <h3>{t('viewfinder.tlapse.alignedFrame')}</h3>
              {tracked ? <>
                <strong>{t('viewfinder.tlapse.fullSky')}</strong>
                <small>{t('viewfinder.tlapse.eqStack')}</small>
              </> : mask && <>
                <div className="stack-views">
                  {(['original','shift','crop'] as const).map(id =>
                    <button type="button" key={id} aria-pressed={preview===id} onClick={() => setPreview(id)}>
                      {t(`viewfinder.tlapse.stackView.${id}`)}
                    </button>)}
                </div>
                {preview === 'original' && <small>{t('viewfinder.tlapse.firstGuide')}</small>}
                {preview === 'shift' && <>
                  <div className="stack-legend">
                    <span>{t('viewfinder.tlapse.firstOutline')}</span>
                    <span>{t('viewfinder.tlapse.lastOutline')}</span>
                  </div>
                  <small className="review-loss">{t('viewfinder.tlapse.loss')}</small>
                </>}
                {preview === 'crop' && area > 0 && <small className="review-crop">{t('viewfinder.tlapse.cropGuide')}</small>}
                <div className="stack-result" aria-live="polite">
                  {area > 0 ? <>
                    <strong>{t('viewfinder.tlapse.keptArea',{value:fmt(kept)})}</strong>
                    <small>{t('viewfinder.tlapse.lostArea',{value:fmt(100-kept)})}</small>
                    <small>{t('viewfinder.tlapse.remainingMp',{left:fmt(Math.round(plan.megapixels*area*10)/10),total:fmt(plan.megapixels)})}</small>
                  </> : <strong>{t('viewfinder.tlapse.noCrop')}</strong>}
                </div>
              </>}
            </section>
            <section>
              <h3>{t('viewfinder.tlapse.stackGroup')}</h3>
              <div className="review-stats">
                <span>{t('viewfinder.tlapse.integration')} <b>{duration(stack.integration)}</b></span>
                <span>{t('viewfinder.tlapse.elapsed')} <b>{duration(stack.duration)}</b></span>
                <span>{t('viewfinder.tlapse.snr')} <b>×{fmt(stack.gain)}</b></span>
                <span>{t('viewfinder.tlapse.skyRotation')}<b>{fmt(Math.round(stack.span * SIDEREAL_DEG_PER_S * 100)/100)}°</b></span>
              </div>
            </section>
          </>}
          {tab === 'single' && <section>
            {tab === 'single' && npf && <>
              <h3>{t('viewfinder.tlapse.rulesGroup')}</h3>
              <div className="review-list review-rules">
                {([['rule500',limit500],['standardRule',npf.standard],['strictRule',npf.strict]] as const).map(([rule,limit]) => {
                  const seconds = Math.floor(limit * 1000) / 1000
                  return <button type="button" key={rule} disabled={!standalone || seconds > TIMELAPSE_POSE_MAX_S || seconds < 0.001}
                    title={standalone ? t('viewfinder.tlapse.applyPose') : undefined}
                    aria-pressed={poseS === seconds} onClick={() => onPoseChange(seconds)}>
                    <span>{t(`viewfinder.tlapse.${rule}`)}</span><b>{fmt(seconds)} s</b>
                  </button>
                })}
              </div>
            </>}
            <div className="npf-output" data-level={within500 ? 'standard' : info?.level}>
              <strong>{within500 ? t('viewfinder.tlapse.within500')
                : info ? 'NPF · ' + info.status : t('viewfinder.tlapse.tracked')}</strong>
              {tab === 'single' && info && !within500 && <small>{t('viewfinder.tlapse.tolerance')}</small>}
            </div>
          </section>}
        </>}
      </aside>}
    </dialog>
  )
}
