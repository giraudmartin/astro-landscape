import { stelProjectEye } from './stelProjector'

type Props = {
  pitchDeg: number
  yawDeg: number
  lockedYawDeg: number | null
  stageVfovDeg: number
}

const rad = Math.PI / 180
const sizePx = 104
const orbit = 23
const tip = 'M-6 -25 Q0 -23.5 6 -25 Q8 -25.5 6.5 -28 L1.5 -35 Q0 -37 -1.5 -35 L-6.5 -28 Q-8 -25.5 -6 -25Z'
const accent = '#62e6c1'

export function TripodMarker({ pitchDeg, yawDeg, lockedYawDeg, stageVfovDeg }: Props) {
  // The camera is directly above the tripod. Project the nadir with the
  // same lens as the scene, keeping the symbol at a fixed screen width.
  const angle = (-90 - pitchDeg) * rad
  const p = stelProjectEye({ x: 0, y: Math.sin(angle), z: Math.cos(angle) }, stageVfovDeg, 1)
  if (!p || Math.abs(p.ndcX) > 1 || Math.abs(p.ndcY) > 1) return null
  const top = (1 - p.ndcY) * 50

  // Foreshorten the whole dial together so both tips stay on the orbit.
  // Limit compression at wide fields of view to keep the arrows legible.
  const heightScale = Math.max(0.6, Math.cos(angle))
  const height = sizePx * heightScale
  const delta = lockedYawDeg == null ? 0 : (lockedYawDeg - yawDeg) % 360
  const turn = delta > 180 ? delta - 360 : delta < -180 ? delta + 360 : delta
  const x = orbit * Math.sin(turn * rad)
  const y = -orbit * Math.cos(turn * rad)
  const arc = `M0 -${orbit} A${orbit} ${orbit} 0 0 ${turn > 0 ? 1 : 0} ${x} ${y}`

  return (
    <svg
      className="immersive__tripod"
      aria-hidden="true"
      viewBox="-42 -42 84 84"
      preserveAspectRatio="none"
      width={sizePx} height={height}
      style={{ top: `${top}%` }}
    >
      <circle r={orbit} fill="#0e2235" fillOpacity=".2" stroke="white" strokeOpacity=".65" />
      {lockedYawDeg != null && (
        <g fill={accent}>
          {turn !== 0 && <>
            <path d={arc + ' L0 0Z'} fillOpacity=".12" />
            <path d={arc} fill="none" stroke={accent} strokeWidth="1.6" />
          </>}
          <path d={tip} transform={`rotate(${turn})`} />
        </g>
      )}
      <circle r="11" fill="white" />
      <path d={tip} fill={lockedYawDeg != null && turn === 0 ? '#74ffbb' : 'white'} />
    </svg>
  )
}
