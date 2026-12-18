import * as THREE from 'three'

export const TARGET_RADIUS = 5000
export const TARGET_INNER = 1500
export const TARGET_CORE = 500
export const TARGET_DETAIL = 3000

// Keep at least half the fine core in every direction around a moved target.
export function coversTarget(center: { east: number; north: number }, point: { east: number; north: number }) {
  return Math.hypot(center.east - point.east, center.north - point.north) <= TARGET_CORE / 2
}

export function targetWeight(distance: number) {
  const t = Math.max(0, Math.min(1, (distance - TARGET_DETAIL) / (TARGET_RADIUS - TARGET_DETAIL)))
  return 1 - t * t * (3 - 2 * t)
}

// Interpolate the actual two triangles of a terrain cell, including their
// curvature drop. The cached DEM alone does not give the rendered silhouette.
type Grid = THREE.BufferAttribute | THREE.InterleavedBufferAttribute
function triangleHeight(grid: Grid, size: number, x: number, y: number, missing?: Uint8Array) {
  const i = Math.min(size - 2, Math.floor(x))
  const j = Math.min(size - 2, Math.floor(y))
  const a = i + j * size
  const u = x - i, v = y - j
  if (missing && (missing[a + 1] || missing[a + size] || missing[u + v <= 1 ? a : a + size + 1])) return NaN
  const b = grid.getY(a + 1), c = grid.getY(a + size)
  return u + v <= 1
    ? grid.getY(a) * (1 - u - v) + b * u + c * v
    : grid.getY(a + size + 1) * (u + v - 1) + b * (1 - v) + c * (1 - u)
}

export function gridHeight(grid: Grid, radius: number, east: number, north: number, missing?: Uint8Array) {
  const size = Math.sqrt(grid.count)
  return triangleHeight(grid, size, (east / radius + 1) * (size - 1) / 2, (north / radius + 1) * (size - 1) / 2, missing)
}

// One extra pair of cells beyond the cut keeps every intersecting triangle
// covered. Use the same breakpoints for rendering and ground queries.
const tiers = [
  [TARGET_CORE, 5], [TARGET_INNER, 20], [TARGET_DETAIL, 50], [TARGET_RADIUS + 200, 100],
] as const
const axis = [0]
for (const [end, step] of tiers) {
  while (axis[axis.length - 1]! < end) axis.push(axis[axis.length - 1]! + step)
}
const half = axis.length - 1
const size = 2 * half + 1
function gridCoordinate(m: number) {
  let prev = 0, index = 0
  for (const [end, step] of tiers) {
    if (Math.abs(m) <= end) return half + Math.sign(m) * (index + (Math.abs(m) - prev) / step)
    index += (end - prev) / step
    prev = end
  }
  return NaN
}

// Sample the rendered patch directly. No decoded target tiles are needed
// after baking, including for repeated Find Spot scans.
export function targetHeight(grid: Grid, x: number, y: number) {
  return triangleHeight(grid, size, gridCoordinate(x), gridCoordinate(y))
}

export async function targetGeometry(east: number, north: number,
  height: (e: number, n: number) => number, signal: AbortSignal, yieldFrame: () => Promise<void>) {
  const offset = (i: number) => Math.sign(i - half) * axis[Math.abs(i - half)]!
  const positions = new Float32Array(size * size * 3)
  const uvs = new Float32Array(size * size * 2)
  const indices = new Uint32Array(6 * (size - 1) ** 2)
  let count = 0
  let start = performance.now()
  for (let j = 0; j < size; j++) {
    if (performance.now() - start > 5) {
      await yieldFrame()
      start = performance.now()
    }
    signal.throwIfAborted()
    for (let i = 0; i < size; i++) {
      const a = j * size + i
      const x = offset(i), y = offset(j)
      const r = Math.hypot(x, y)
      positions[3 * a] = east + x
      positions[3 * a + 1] = r > TARGET_RADIUS + 300 ? 0 : height(east + x, north + y)
      positions[3 * a + 2] = -north - y
      uvs[2 * a] = 0.5 + x / (2 * TARGET_RADIUS)
      uvs[2 * a + 1] = 0.5 - y / (2 * TARGET_RADIUS)
      if (i && j && r <= TARGET_RADIUS + 150) {
        indices[count++] = a - size - 1
        indices[count++] = a - size
        indices[count++] = a - 1
        indices[count++] = a - size
        indices[count++] = a
        indices[count++] = a - 1
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.setIndex(new THREE.BufferAttribute(indices.subarray(0, count), 1))
  geometry.computeVertexNormals()
  return geometry
}
