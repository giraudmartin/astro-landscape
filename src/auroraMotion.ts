// Bounded cycles keep shader inputs precise across dates and continuous at midnight.
// Artistic motion envelope only: it does not predict the onset of a substorm.
const cycle = (utc: number, minutes: number) => (utc % (minutes*60000))/(minutes*60000)
const wave = (utc: number, minutes: number) => Math.sin(2*Math.PI*cycle(utc,minutes))

export function sceneMotion(utc: number, mlt: number, activity: number) {
  const phase = (1.2+activity)*(1.3*wave(utc,73)+.65*wave(utc,19)+.17*wave(utc,5))
  const sector = mlt*Math.PI/12
  const drift = -.16*Math.sin(sector)*wave(utc,43)
  // Short onset followed by a longer recovery, strongest near magnetic midnight.
  const part = cycle(utc,83)
  const ramp = Math.max(0, Math.min(part/.12, (1-part)/.88))
  const pulse = ramp*ramp*(3-2*ramp)*(.5+.5*Math.cos(sector))
  return {phase, drift, pulse}
}

// Keep the animated preview independent of the frame rate. A seek resets the
// preview offset. Timelapses and panorama slices sample the UTC pose directly.
export function previewClock() {
  let anchor = NaN
  let last = 0
  let elapsed = 0
  return (utc: number, now: number, still: boolean) => {
    if (still || utc !== anchor) {
      anchor = utc
      elapsed = 0
      last = now+350
    } else if (now > last) {
      elapsed += (now-last)/1000
      last = now
    }
    return elapsed
  }
}

export function forecastTransition(previous: number, next: number, elapsedMs: number) {
  if (next <= previous || next-previous > 15*60000) return 1
  const t = Math.max(0, Math.min(1,elapsedMs/2000))
  return t*t*(3-2*t)
}
