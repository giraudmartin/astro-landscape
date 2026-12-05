import * as THREE from 'three'

/**
 * `BufferGeometry.computeVertexNormals` on raw typed arrays: same face order,
 * same float32 rounding on every accumulation, same normalisation, so the
 * result is bit-identical, roughly 8x faster on multi-million-face terrain
 * meshes. Falls back to three.js for layouts it does not cover.
 */
export function computeVertexNormalsExact(geometry: THREE.BufferGeometry): void {
  const index = geometry.index
  const position = geometry.getAttribute('position')
  if (
    !index ||
    !position ||
    !(position instanceof THREE.BufferAttribute) ||
    !(position.array instanceof Float32Array) ||
    position.itemSize !== 3 ||
    position.normalized
  ) {
    geometry.computeVertexNormals()
    return
  }
  let normal = geometry.getAttribute('normal')
  if (!normal || normal.count !== position.count) {
    normal = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3)
    geometry.setAttribute('normal', normal)
  } else if (
    !(normal instanceof THREE.BufferAttribute) ||
    !(normal.array instanceof Float32Array) ||
    normal.itemSize !== 3 ||
    normal.normalized
  ) {
    geometry.computeVertexNormals()
    return
  } else {
    normal.array.fill(0)
  }
  const p = position.array
  const n = normal.array as Float32Array
  const idx = index.array
  for (let i = 0, il = index.count; i < il; i += 3) {
    const a = idx[i]! * 3
    const b = idx[i + 1]! * 3
    const c = idx[i + 2]! * 3
    const ax = p[a]!, ay = p[a + 1]!, az = p[a + 2]!
    const bx = p[b]!, by = p[b + 1]!, bz = p[b + 2]!
    const cbx = p[c]! - bx, cby = p[c + 1]! - by, cbz = p[c + 2]! - bz
    const abx = ax - bx, aby = ay - by, abz = az - bz
    const x = cby * abz - cbz * aby
    const y = cbz * abx - cbx * abz
    const z = cbx * aby - cby * abx
    // Read all three before writing: a degenerate face (shared corner) adds once.
    const nax = n[a]! + x, nay = n[a + 1]! + y, naz = n[a + 2]! + z
    const nbx = n[b]! + x, nby = n[b + 1]! + y, nbz = n[b + 2]! + z
    const ncx = n[c]! + x, ncy = n[c + 1]! + y, ncz = n[c + 2]! + z
    n[a] = nax; n[a + 1] = nay; n[a + 2] = naz
    n[b] = nbx; n[b + 1] = nby; n[b + 2] = nbz
    n[c] = ncx; n[c + 1] = ncy; n[c + 2] = ncz
  }
  for (let k = 0; k < n.length; k += 3) {
    const x = n[k]!, y = n[k + 1]!, z = n[k + 2]!
    const s = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
    n[k] = x * s
    n[k + 1] = y * s
    n[k + 2] = z * s
  }
  normal.needsUpdate = true
}
