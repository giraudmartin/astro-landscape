import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useT } from './i18n'
import { CompactCloseIcon, CompactPauseIcon, CompactPlayIcon, CompactReplayIcon } from './psIcons'
import { downloadSimulation, stampSimulation, videoSize, type RenderSequenceFrame } from './simulationExport'
import type { TimelapsePreviewPhase } from './useTimelapsePreview'

type Props = {
  mode: 'full' | 'export'
  close: () => void
  renderFrame: RenderSequenceFrame
  fps: number
  aspect: number
  phase: TimelapsePreviewPhase
  shotIndex: number
  shotCount: number
  onSeek: (index: number) => void
  onPause: () => void
  onResume: () => void
  onReplay: () => void
}

export function SequenceDialog({ mode, close, renderFrame, fps, aspect, phase, shotIndex, shotCount,
  onSeek, onPause, onResume, onReplay }: Props) {
  const t = useT()
  const full = mode === 'full'
  const dialog = useRef<HTMLDialogElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const job = useRef<AbortController | null>(null)
  const [height, setHeight] = useState(1080)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const [hidden, setHidden] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const size = videoSize(aspect, height)
  const busy = progress !== null
  const playing = phase === 'playing'
  const ended = phase === 'ended'
  const label = t(full ? 'immersive.tlapse.full' : 'immersive.tlapse.exportVideo')
  const reveal = () => {
    window.clearTimeout(timer.current)
    setHidden(false)
    timer.current = window.setTimeout(() => setHidden(true), 2200)
  }
  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    if (full) {
      reveal()
      // The dialog already covers the viewport on browsers without native fullscreen.
      void screen.current?.requestFullscreen?.().catch(() => {})
    }
    return () => {
      job.current?.abort()
      window.clearTimeout(timer.current)
      node.close()
    }
  }, [full])
  useEffect(() => {
    if (!full) return
    const controller = new AbortController()
    const frame = canvas.current!
    renderFrame(frame, null, controller.signal).then(() => {
      if (!controller.signal.aborted) stampSimulation(frame)
    }).catch(() => {
      if (!controller.signal.aborted) setError(true)
    })
    return () => controller.abort()
  }, [full, shotIndex, renderFrame])

  async function save() {
    if (job.current) return
    const controller = new AbortController()
    job.current = controller
    setProgress(0)
    setError(false)
    try {
      const { encodeSequence } = await import('./encodeSequence')
      const video = await encodeSequence(size, fps, shotCount, renderFrame, controller.signal, setProgress)
      controller.signal.throwIfAborted()
      downloadSimulation(video, 'Sphere-Simulation-' + size.width + 'x' + size.height + '.mp4')
      close()
    } catch (reason) {
      if (!controller.signal.aborted) {
        console.error('Video export failed', reason)
        setError(true)
      }
    } finally {
      if (dialog.current?.open) {
        onSeek(shotIndex)
        setProgress(null)
      }
      job.current = null
    }
  }

  const cancel = () => busy ? job.current?.abort() : close()
  const toggle = ended ? onReplay : playing ? onPause : onResume
  return <dialog ref={dialog} className={'tl-modal ' + (full ? 'tl-full' : 'tl-export')} aria-label={label}
    onCancel={e => { e.preventDefault(); cancel() }} onKeyDown={e => e.stopPropagation()}>
    {full ? <div ref={screen} className="tl-screen" onPointerMove={reveal} onPointerDown={reveal}>
      <canvas ref={canvas} {...videoSize(aspect, 1080)} onClick={toggle} />
      <div className="tl-screen-controls" data-hidden={playing && hidden}>
        <button type="button" onClick={toggle} aria-label={t(ended ? 'immersive.tlapse.replay' : playing ? 'immersive.tlapse.pause' : 'immersive.tlapse.resume')}>
          {ended ? <CompactReplayIcon /> : playing ? <CompactPauseIcon /> : <CompactPlayIcon />}
        </button>
        <input type="range" min={0} max={shotCount-1} value={shotIndex} aria-label={t('immersive.tlapse.seekAria')}
          onChange={e => onSeek(e.currentTarget.valueAsNumber)} />
        <button type="button" onClick={close} aria-label={t('common.close')}><CompactCloseIcon /></button>
      </div>
      {error && <p role="alert">{t('immersive.tlapse.previewError')}</p>}
    </div> : <>
      <h2>{label}</h2>
      <p>MP4 · {size.width} × {size.height} · {fps} fps · {(shotCount/fps).toFixed(1)} s</p>
      <div className="tl-sizes" role="group" aria-label={t('immersive.tlapse.resolution')}>
        {[720,1080,2160].map(h => <button key={h} type="button" disabled={busy}
          aria-pressed={height===h} onClick={() => setHeight(h)}>{h===2160 ? '4K · 2160p' : h+'p'}</button>)}
      </div>
      <p>{t('immersive.tlapse.watermark')}</p>
      {busy && <div role="status">{t('immersive.tlapse.rendering')} · {progress} / {shotCount}
        <progress value={progress} max={shotCount} /></div>}
      <footer>
        <button type="button" onClick={cancel}>{t('common.cancel')}</button>
        {!busy && <button type="button" className="tl-save" onClick={save}>{label}</button>}
      </footer>
    </>}
    {!full && error && <p role="alert">{t('immersive.tlapse.encodeError')}</p>}
  </dialog>
}
