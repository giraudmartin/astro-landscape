// Scalar kernels shared by the CPU overlays and both GPU shader stages.
// Inputs and outputs are radians or normalized projection-plane coordinates.
export function planeHeight(mode: number, alt: number): number {
  if (mode === 0.0) return Math.asinh(Math.tan(alt))
  if (mode === 2.0) return Math.tan(alt)
  return alt
}

export function sphereHeight(mode: number, y: number): number {
  if (mode === 0.0) return Math.atan(Math.sinh(y))
  if (mode === 2.0) return Math.atan(y)
  return y
}

export function forward(mode: number, lon: number, lat: number, center: number, horizontal: boolean): number {
  if (mode < 3.0) return horizontal ? lon : planeHeight(mode, lat) - center
  const side = Math.cos(lat) * Math.sin(lon)
  const north = Math.cos(lat) * Math.cos(lon)
  const up = Math.sin(lat) * Math.cos(center) - north * Math.sin(center)
  const depth = north * Math.cos(center) + Math.sin(lat) * Math.sin(center)
  if (mode >= 6.0) {
    const latitude = Math.atan2(up, Math.sqrt(side * side + depth * depth))
    return horizontal ? Math.atan2(side, depth) : planeHeight(mode - 6.0, latitude)
  }
  if (mode === 3.0) return (horizontal ? side : up) / Math.max(0.000001, depth)
  if (mode === 4.0) {
    const radius = Math.sqrt(side * side + depth * depth)
    return 2.0 * (horizontal ? side : up) / Math.max(0.000001, radius + depth)
  }
  return 2.0 * (horizontal ? side : up) / Math.max(0.000001, 1.0 + depth)
}

export function stripInverse(mode: number, x: number, y: number, center: number, horizontal: boolean): number {
  if (mode < 3.0) return horizontal ? x : sphereHeight(mode, y + center)
  let side = x
  let up = y
  let depth = 1.0
  if (mode >= 6.0) {
    const latitude = sphereHeight(mode - 6.0, y)
    side = Math.cos(latitude) * Math.sin(x)
    depth = Math.cos(latitude) * Math.cos(x)
    up = Math.sin(latitude)
  }
  if (mode === 4.0) {
    const lon = 2.0 * Math.atan(x / 2.0)
    side = Math.sin(lon)
    depth = Math.cos(lon)
    up = y * (1.0 + depth) / 2.0
  }
  if (mode === 5.0) {
    depth = 1.0 - (x * x + y * y) / 4.0
  }
  const north = depth * Math.cos(center) - up * Math.sin(center)
  const vertical = depth * Math.sin(center) + up * Math.cos(center)
  return horizontal ? Math.atan2(side, north) : Math.atan2(vertical, Math.sqrt(side * side + north * north))
}
