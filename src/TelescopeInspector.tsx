import { useEffect, useRef, useState } from 'react'
import { PerspectiveCamera, WebGLRenderer } from 'three'
import { useLocale, useT } from './i18n'
import { createSunDisc } from './sunDisc'
import { visibleSolarFraction } from './solarEclipse'
import { createSkyBodies } from './skyBodies'
import { sunDirectionFromAltAz } from './skyDome'
import type { SkySample } from './skySamples'
import './moonInspector.css'

export type TelescopeObservation = {
  body: 'sun' | 'moon'
  lat: number
  lon: number
  elevationM: number
  utcMs: number
  sample: SkySample
}

export function TelescopeInspector({ observation, onClose }: {
  observation: TelescopeObservation
  onClose: () => void
}) {
  const t = useT()
  const { locale } = useLocale()
  const modal = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const { sample, utcMs } = observation
  const solar = observation.body === 'sun'
  const altitude = solar ? sample.sunAltitudeDeg : sample.altitudeApparentDeg
  const caption = t(solar ? 'viewfinder.sky.solarInspection' : 'viewfinder.sky.inspection')
  const separation = sample.separationDeg / sample.sunRadiusDeg
  const radiusRatio = sample.angularDiameterDeg / (2 * sample.sunRadiusDeg)
  const light = visibleSolarFraction(separation, radiusRatio)
  const percent = (fraction: number) => fraction.toLocaleString(locale, {
    style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1,
  })

  useEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  useEffect(() => {
    // One exposure at the instant of opening. Keep no extra GPU context
    // alive once the snapshot has been copied to the dialog.
    const dest = canvas.current!
    const diameter = solar ? 2 * sample.sunRadiusDeg : sample.angularDiameterDeg
    const camera = new PerspectiveCamera(diameter * 1.16, 1, .1, 450000)
    const moon = sunDirectionFromAltAz(sample.altitudeApparentDeg, sample.azimuthDeg)
    const sun = sunDirectionFromAltAz(sample.sunAltitudeDeg, sample.sunAzimuthDeg)
    camera.lookAt(solar ? sun : moon)
    camera.updateMatrixWorld()
    const expose = (root: Parameters<WebGLRenderer['render']>[0]) => {
      let renderer: WebGLRenderer | undefined
      try {
        renderer = new WebGLRenderer({ antialias: true })
        renderer.setSize(dest.width, dest.height, false)
        renderer.setClearColor('#080c14')
        renderer.render(root, camera)
        dest.getContext('2d')!.drawImage(renderer.domElement, 0, 0)
        setStatus('ready')
      } catch {
        setStatus('error')
      } finally {
        renderer?.dispose()
        renderer?.forceContextLoss()
      }
    }
    if (solar) {
      const disc = createSunDisc(true)
      const distance = 10000
      disc.root.position.copy(sun).multiplyScalar(distance)
      disc.root.scale.setScalar(distance * Math.tan(sample.sunRadiusDeg * Math.PI / 180))
      disc.setAltitudeDeg(altitude, utcMs)
      disc.faceCamera(camera, false, moon.multiplyScalar(distance), light, separation, radiusRatio)
      expose(disc.root)
      disc.dispose()
      return
    }
    const frame = { ...observation, camera, showTrajectories: false }
    const bodies = createSkyBodies({
      onReady(loaded) {
        if (!loaded) return setStatus('error')
        bodies.update(frame)
        expose(bodies.root)
      },
    })
    bodies.update(frame)
    return () => bodies.dispose()
  }, [observation, sample, solar, altitude, utcMs, light, separation, radiusRatio])

  return <dialog className="moon-inspector" ref={modal} aria-labelledby="moon-inspector-title"
    onKeyDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}
    onCancel={onClose} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <section>
      <header><strong id="moon-inspector-title">{t('viewfinder.sky.examine')}</strong>
        <button type="button" aria-label={t('viewfinder.sky.moonClose')} onClick={onClose}>×</button>
      </header>
      <div className="moon-inspector__image">
        <canvas width={1024} height={1024} ref={canvas} aria-label={caption} />
        {status !== 'ready' && <span role="status">{status === 'loading' ? '…' : t(solar ? 'viewfinder.sky.solarError' : 'viewfinder.sky.moonError')}</span>}
        {solar && light === 0 && status === 'ready' &&
          <span className="solar-totality">{t('viewfinder.sky.solarTotality')}</span>}
      </div>
      <footer>{caption}
        {solar && light > 0 && <div>{t('viewfinder.sky.solarFeatures')}</div>}
        {altitude < 0 && <div>{t('celestial.target.belowHorizon')}</div>}
        <div>{new Date(utcMs).toISOString().slice(0,19).replace('T',' ')} UTC
          {solar ? light < 1 && <> · {t('viewfinder.sky.solarCovered')} {percent(1-light)}</> : <> · {percent(sample.illuminationFraction)}</>}
        </div>
      </footer>
    </section>
  </dialog>
}
