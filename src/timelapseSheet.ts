import { getActiveLocale, t } from './i18n'
import { timeZoneAt } from './timeZone'
import {
  formatTimelapseVideoSeconds, timelapsePanDeg, timelapseShotCount, timelapseShotUtcMs,
  timelapseSupportLabel, timelapseVideoSeconds, type TimelapseAim, type TimelapsePlan,
} from './timelapse'

export type TimelapseSite = TimelapseAim & {
  lat: number
  lon: number
  eyeHeightM: number
  utcMs: number
}

export type TimelapseCamera = {
  focalMm: number
  sensor: string
  orientation: 'landscape' | 'portrait'
  frameRollDeg: number
}

export function timelapseSheet(
  plan: TimelapsePlan, site: TimelapseSite, camera: TimelapseCamera, trailHint: string,
  target?: string,
) {
  const count = timelapseShotCount(plan.durationMin, plan.intervalS)
  const last = timelapseShotUtcMs(site.utcMs, plan.intervalS, count - 1)
  const zone = timeZoneAt(site.lat, site.lon) ?? 'UTC'
  const locale = getActiveLocale()
  const clock = new Intl.DateTimeFormat(locale, {
    timeZone: zone, dateStyle: 'medium', timeStyle: 'long',
  })
  const motion = plan.support === 'motorized' ? plan.motion : undefined
  const aim = (a: TimelapseAim) =>
    t('viewfinder.tlapse.az') + ' ' + a.yaw.toFixed(2) + '° · ' +
    t('viewfinder.tlapse.alt') + ' ' + a.pitch.toFixed(2) + '°'
  const lines = [
    'SPHERE  /  TIMELAPSE',
    site.lat.toFixed(6) + ', ' + site.lon.toFixed(6) + '   ·   ' + zone,
    '',
    t('viewfinder.tlapse.first') + '   ' + clock.format(site.utcMs),
    t('viewfinder.tlapse.last') + '   ' + clock.format(last),
    t('viewfinder.tlapse.finish') + '   ' + clock.format(last + plan.poseS * 1000),
    '',
    camera.focalMm + ' mm · ' + camera.sensor + ' · ' + t('common.' + camera.orientation) +
      ' · ' + t('viewfinder.tlapse.roll') + ' ' + camera.frameRollDeg + '°',
    (plan.cameraModel ? plan.cameraModel + ' · ' : '') + plan.megapixels + ' MP · f/' + plan.aperture,
    t('viewfinder.tlapse.height') + ' ' + site.eyeHeightM.toFixed(2) + ' m',
    timelapseSupportLabel(plan.support),
    t('viewfinder.tlapse.start') + '   ' + aim(motion?.start ?? site),
  ]
  if (motion && count > 1) {
    lines.push(t('viewfinder.tlapse.end') + '   ' + aim(motion.end))
    const pan = timelapsePanDeg(motion)
    lines.push(t('viewfinder.tlapse.pan') + '   ' + (pan > 0 ? '+' : '') + pan.toFixed(2) + '°')
    if (motion.railCm) {
      lines.push(t('viewfinder.tlapse.rail') + '   ' + motion.railCm + ' cm · ' +
        t('viewfinder.tlapse.az') + ' ' + motion.railAz + '° · ' + t('viewfinder.tlapse.railRise') + ' ' +
        ((motion.railRiseCm ?? 0) > 0 ? '+' : '') + (motion.railRiseCm ?? 0) + ' cm')
    }
    lines.push(t('viewfinder.tlapse.steps', {
      pan: (pan / (count - 1)).toFixed(4),
      tilt: ((motion.end.pitch - motion.start.pitch) / (count - 1)).toFixed(4),
      mm: (motion.railCm * 10 / (count - 1)).toFixed(3),
    }), t('viewfinder.tlapse.motorHint', { gap: plan.intervalS - plan.poseS }))
  }
  if (plan.support === 'equatorial') {
    lines.push(target ? t('viewfinder.tlapse.eqLockedTarget', { name: target }) :
      t('viewfinder.tlapse.eqLockedCenter'))
  }
  lines.push('',
    t('viewfinder.tlapse.pose') + '  ' + plan.poseS + '   ·   ' +
    t('viewfinder.tlapse.interval') + '  ' + plan.intervalS,
    t('viewfinder.tlapse.intervalHint'),
    plan.durationMin + ' min · ' + count + ' ' + t('viewfinder.tlapse.imagesUnit') +
      ' · ' + plan.playbackFps + ' fps · ' +
      t('viewfinder.tlapse.videoOf', { s: formatTimelapseVideoSeconds(timelapseVideoSeconds(count, plan.playbackFps)) }),
    trailHint, '', t('viewfinder.tlapse.checklist'),
  )
  return lines.join('\r\n')
}

export function downloadTimelapseSheet(text: string, utcMs: number) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/plain;charset=utf-8' }))
  link.download = 'Timelapse-' + new Date(utcMs).toISOString().slice(0, 16).replace(':', '-') + 'Z.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
