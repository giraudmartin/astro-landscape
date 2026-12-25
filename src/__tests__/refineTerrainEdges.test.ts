import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import {
  ADAPT_CHUNK_TRIS,
  ADAPT_STATIC_BEYOND_M,
  canReuseTripodTerrain,
  createAdaptiveRefine,
  EDGE_PHASES_DEG,
  gridFacesOutsideSpot,
  refineGridAroundSpot,
  refineTerrainEdges,
  terrainEdgeNeedsSplit,
} from '../localTerrainMesh'
import { TRIPOD_HEIGHT_M } from '../presets'

it('keeps a map drop on loaded terrain while protecting the outer DEM boundary', () => {
  const terrain = { ready: true, cachedElevationMslAt: (east: number, north: number) =>
    east === 0 && north > 0 ? 0 : NaN }
  expect(canReuseTripodTerrain(terrain, 0, 2672)).toBe(true)
  expect(canReuseTripodTerrain(terrain, 0, 4499)).toBe(true)
  expect(canReuseTripodTerrain(terrain, 0, 4500)).toBe(false)
  expect(canReuseTripodTerrain(terrain, 0, -2672)).toBe(false)
  expect(canReuseTripodTerrain({ ...terrain, ready: false }, 0, 2672)).toBe(false)
  expect(canReuseTripodTerrain({ ready: false }, 1000, 500)).toBe(true)
})

/** Verbatim copy of the pre-typed-array synchronous implementation. */
function referenceRefine(
  srcPos: Float32Array,
  srcUv: Float32Array,
  srcIdx: number[],
  sampleY: (east: number, north: number) => number,
) {
  const edgeCos = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
  ) => {
    const la = Math.hypot(ax, ay, az)
    const lb = Math.hypot(bx, by, bz)
    if (la < 1e-8 || lb < 1e-8) return 1
    return Math.min(1, Math.max(-1, (ax * bx + ay * by + az * bz) / (la * lb)))
  }
  const pos = Array.from(srcPos)
  const uv = Array.from(srcUv)
  let indices = srcIdx
  const vertCap = srcPos.length / 3 + 750_000
  let phaseDeg = EDGE_PHASES_DEG[0]!
  const rel = (i: number) =>
    [pos[i * 3]!, pos[i * 3 + 1]! - TRIPOD_HEIGHT_M, pos[i * 3 + 2]!] as const
  const wide = (i: number, j: number): boolean => {
    const [ax, ay, az] = rel(i)
    const [bx, by, bz] = rel(j)
    const dy = Math.abs(pos[i * 3 + 1]! - pos[j * 3 + 1]!)
    return terrainEdgeNeedsSplit(ax, ay, az, bx, by, bz, phaseDeg, dy)
  }
  const bisectT = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
  ): number => {
    let lo = 0.04
    let hi = 0.96
    for (let step = 0; step < 8; step += 1) {
      const t = (lo + hi) * 0.5
      const mx = ax + (bx - ax) * t
      const my = ay + (by - ay) * t
      const mz = az + (bz - az) * t
      const ca = edgeCos(ax, ay, az, mx, my, mz)
      const cb = edgeCos(mx, my, mz, bx, by, bz)
      if (ca < cb) hi = t
      else lo = t
    }
    return (lo + hi) * 0.5
  }
  for (const nextPhase of EDGE_PHASES_DEG) {
    if (pos.length / 3 >= vertCap) break
    phaseDeg = nextPhase
    for (let pass = 0; pass < 6; pass += 1) {
      if (pos.length / 3 >= vertCap) break
      const mid = new Map<string, number>()
      const midpoint = (i: number, j: number): number => {
        const key = i < j ? `${i},${j}` : `${j},${i}`
        const found = mid.get(key)
        if (found != null) return found
        const [ax, ay, az] = rel(i)
        const [bx, by, bz] = rel(j)
        const t = bisectT(ax, ay, az, bx, by, bz)
        const east = ax + (bx - ax) * t
        const z = az + (bz - az) * t
        const north = -z
        const y0 = pos[i * 3 + 1]!
        const y1 = pos[j * 3 + 1]!
        const yLin = y0 + (y1 - y0) * t
        const yDem = sampleY(east, north)
        const parent = Math.acos(edgeCos(ax, ay, az, bx, by, bz))
        let y = yLin
        let lo = 0
        let hi = 1
        for (let step = 0; step < 6; step += 1) {
          const k = (lo + hi) * 0.5
          const yt = yLin + (yDem - yLin) * k
          const my = yt - TRIPOD_HEIGHT_M
          const ca = Math.acos(edgeCos(ax, ay, az, east, my, z))
          const cb = Math.acos(edgeCos(bx, by, bz, east, my, z))
          if (ca < parent * 0.72 && cb < parent * 0.72) {
            y = yt
            lo = k
          } else {
            hi = k
          }
        }
        const n = pos.length / 3
        pos.push(east, y, z)
        uv.push(
          uv[i * 2]! + (uv[j * 2]! - uv[i * 2]!) * t,
          uv[i * 2 + 1]! + (uv[j * 2 + 1]! - uv[i * 2 + 1]!) * t,
        )
        mid.set(key, n)
        return n
      }
      const next: number[] = []
      let grew = false
      for (let t = 0; t < indices.length; t += 3) {
        const a = indices[t]!
        const b = indices[t + 1]!
        const c = indices[t + 2]!
        const room = pos.length / 3 < vertCap
        const ab = room && wide(a, b) ? midpoint(a, b) : -1
        const bc = room && wide(b, c) ? midpoint(b, c) : -1
        const ca = room && wide(c, a) ? midpoint(c, a) : -1
        const mask = (ab >= 0 ? 1 : 0) | (bc >= 0 ? 2 : 0) | (ca >= 0 ? 4 : 0)
        if (mask === 0) {
          next.push(a, b, c)
          continue
        }
        grew = true
        if (mask === 7) next.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca)
        else if (mask === 1) next.push(a, ab, c, ab, b, c)
        else if (mask === 2) next.push(a, b, bc, a, bc, c)
        else if (mask === 4) next.push(a, b, ca, ca, b, c)
        else if (mask === 3) next.push(a, ab, c, ab, b, bc, ab, bc, c)
        else if (mask === 5) next.push(a, ab, ca, ab, b, c, ab, c, ca)
        else next.push(a, b, bc, a, bc, ca, bc, c, ca)
      }
      indices = next
      if (!grew) break
    }
  }
  return {
    positions: Float32Array.from(pos),
    uvs: Float32Array.from(uv),
    indices,
  }
}

/** Polar-ish grid around the tripod with cliffs, like the near disc. */
function syntheticDisc(cells: number, radiusM: number) {
  const sampleY = (east: number, north: number) =>
    40 * Math.sin(east / 37) * Math.cos(north / 53) +
    (east > 120 ? 180 : 0) -
    Math.hypot(east, north) * 0.02
  const pos: number[] = []
  const uv: number[] = []
  for (let r = 0; r <= cells; r += 1) {
    for (let c = 0; c <= cells; c += 1) {
      const east = (c / cells - 0.5) * 2 * radiusM
      const north = (r / cells - 0.5) * 2 * radiusM
      pos.push(east, sampleY(east, north), -north)
      uv.push(c / cells, r / cells)
    }
  }
  const idx: number[] = []
  const w = cells + 1
  for (let r = 0; r < cells; r += 1) {
    for (let c = 0; c < cells; c += 1) {
      const a = r * w + c
      idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1)
    }
  }
  return {
    positions: new Float32Array(pos),
    uvs: new Float32Array(uv),
    indices: idx,
    sampleY,
  }
}

describe('refineTerrainEdges', () => {
  it.each([[1.5, -4], [4, 6], [0, 3]])(
    'keeps a summit at (%s, %s) even with only one spare vertex',
    async (east, north) => {
      const sample = (x: number, n: number) => 200 - 2 * Math.hypot(x - east, n - 1200 - north)
      const pos: number[] = [], uv: number[] = [], idx: number[] = []
      for (let j = 0; j <= 4; j++) {
        for (let i = 0; i <= 4; i++) {
          const x = i * 10 - 20, n = 1180 + j * 10, a = j * 5 + i
          pos.push(x, sample(x, n), -n)
          uv.push(i / 4, 1 - j / 4)
          if (i < 4 && j < 4) idx.push(a, a + 1, a + 5, a + 1, a + 6, a + 5)
        }
      }
      const mesh = await refineTerrainEdges(Float32Array.from(pos), Float32Array.from(uv),
        idx, sample, () => false, 1, { gridResolution: 4 })
      const { positions, indices, uvs } = mesh!
      expect(positions.length).toBe(26 * 3)
      expect(positions[76]).toBeGreaterThan(199.8)
      expect(positions[76]).toBeCloseTo(sample(positions[75]!, -positions[77]!), 3)
      expect(uvs[50]).toBeCloseTo((positions[75]! + 20) / 40)
      expect(uvs[51]).toBeCloseTo((positions[77]! + 1220) / 40)
      let area = 0
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3
        const twice = (positions[b + 2]! - positions[a + 2]!) * (positions[c]! - positions[a]!)
          - (positions[b]! - positions[a]!) * (positions[c + 2]! - positions[a + 2]!)
        expect(twice).toBeGreaterThan(0)
        area += twice / 2
      }
      expect(area).toBeCloseTo(40 * 40)
    },
  )

  it('keeps distant faces in order when they first split in different phases', async () => {
    const disc = syntheticDisc(12, 72)
    for (let i = 0; i < disc.positions.length; i += 3) {
      disc.positions[i] = disc.positions[i]! + 2800
      disc.positions[i + 1] = i % 9 === 0 ? 6 : 0
    }
    const sample = () => 0
    const ref = referenceRefine(disc.positions, disc.uvs, disc.indices, sample)
    const out = await refineTerrainEdges(disc.positions, disc.uvs, disc.indices, sample)
    expect(ref.indices.length).toBeGreaterThan(disc.indices.length)
    expect(Array.from(out!.indices)).toEqual(ref.indices)
    expect(out!.positions).toEqual(ref.positions)
    expect(out!.uvs).toEqual(ref.uvs)
  })

  it('matches the reference implementation bit-for-bit below the vertex cap', async () => {
    const disc = syntheticDisc(24, 45)
    const t0 = performance.now()
    const ref = referenceRefine(
      disc.positions,
      disc.uvs,
      disc.indices,
      disc.sampleY,
    )
    const t1 = performance.now()
    const out = await refineTerrainEdges(
      disc.positions,
      disc.uvs,
      disc.indices,
      disc.sampleY,
    )
    const t2 = performance.now()
    console.info(
      `refine: ${ref.positions.length / 3} verts, reference ${Math.round(t1 - t0)} ms, typed ${Math.round(t2 - t1)} ms`,
    )
    expect(out).not.toBeNull()
    expect(ref.positions.length).toBeGreaterThan(disc.positions.length * 2)
    expect(Array.from(out!.indices)).toEqual(ref.indices)
    expect(out!.positions).toEqual(ref.positions)
    expect(out!.uvs).toEqual(ref.uvs)
  }, 120_000)

  it('shares the last available midpoint across both sides of a diagonal', async () => {
    const pos = Float32Array.of(-5, 0, -5, 5, 0, -5, -5, 0, 5, 5, 0, 5)
    const mesh = await refineTerrainEdges(pos, new Float32Array(8),
      [0, 3, 1, 3, 0, 2], () => 0, () => false, 1)
    expect(mesh!.positions.length / 3).toBe(5)
    expect(Array.from(mesh!.indices)).toEqual([0, 4, 1, 4, 3, 1, 3, 4, 2, 4, 0, 2])
  })

  it('stops when cancelled during a yield', async () => {
    const disc = syntheticDisc(160, 2000)
    const out = await refineTerrainEdges(
      disc.positions,
      disc.uvs,
      disc.indices,
      (e, n) => {
        // Burn time so the slice budget expires and the loop yields.
        const end = performance.now() + 0.05
        while (performance.now() < end) {
          /* spin */
        }
        return disc.sampleY(e, n)
      },
      () => true,
    )
    expect(out).toBeNull()
  })
})

/** Near-grid layout of buildLocalTerrainMesh: row-major cells, (a, b, c, b, d, c). */
function nearGrid(resolution: number, radiusM: number) {
  const sampleY = (east: number, north: number) =>
    30 * Math.sin(east / 41) * Math.cos(north / 29) + (east > 60 ? 90 : 0)
  const row = resolution + 1
  const positions = new Float32Array(row * row * 3)
  const uvs = new Float32Array(row * row * 2)
  for (let j = 0; j <= resolution; j++) {
    for (let i = 0; i <= resolution; i++) {
      const east = -radiusM + (i / resolution) * radiusM * 2
      const north = -radiusM + (j / resolution) * radiusM * 2
      const v = j * row + i
      positions.set([east, sampleY(east, north) - sampleY(0, 0), -north], v * 3)
      uvs.set([i / resolution, 1 - j / resolution], v * 2)
    }
  }
  const indices = new Uint32Array(resolution * resolution * 6)
  for (let j = 0; j < resolution; j++) {
    for (let i = 0; i < resolution; i++) {
      const a = j * row + i
      indices.set([a, a + 1, a + row, a + 1, a + row + 1, a + row], (j * resolution + i) * 6)
    }
  }
  return { positions, uvs, indices, sampleY: (e: number, n: number) => sampleY(e, n) - sampleY(0, 0) }
}

const edgeAngleDeg = (p: Float32Array, i: number, j: number) => {
  const a = [p[i * 3]!, p[i * 3 + 1]! - TRIPOD_HEIGHT_M, p[i * 3 + 2]!]
  const b = [p[j * 3]!, p[j * 3 + 1]! - TRIPOD_HEIGHT_M, p[j * 3 + 2]!]
  const dot = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
  const c = dot / (Math.hypot(a[0]!, a[1]!, a[2]!) * Math.hypot(b[0]!, b[1]!, b[2]!))
  return (Math.acos(Math.min(1, Math.max(-1, c))) * 180) / Math.PI
}

describe('refineGridAroundSpot', () => {
  it('densifies the tripod faces, keeps the mesh watertight and leaves outer faces alone', async () => {
    const res = 120
    const grid = nearGrid(res, 600)
    const rawMax = Math.max(...Array.from(grid.indices).map((v, n, idx) =>
      edgeAngleDeg(grid.positions, v, idx[n % 3 === 2 ? n - 2 : n + 1]!)))
    expect(rawMax).toBeGreaterThan(90)

    const outer = gridFacesOutsideSpot(grid.indices, res, 20)
    const spot = await refineGridAroundSpot(grid.positions, grid.uvs, res, grid.sampleY, () => false, 20)
    expect(spot).not.toBeNull()
    const { gridVertex } = spot!
    for (let v = 0; v < gridVertex.length; v++) {
      expect(spot!.positions.subarray(v * 3, v * 3 + 3))
        .toEqual(grid.positions.subarray(gridVertex[v]! * 3, gridVertex[v]! * 3 + 3))
    }
    // Both meshes as drawn, on one vertex numbering: grid vertices, then midpoints.
    const baseVerts = grid.positions.length / 3
    const positions = new Float32Array(grid.positions.length + spot!.positions.length - gridVertex.length * 3)
    positions.set(grid.positions)
    positions.set(spot!.positions.subarray(gridVertex.length * 3), grid.positions.length)
    const indices = new Uint32Array(outer.length + spot!.indices.length)
    indices.set(outer)
    spot!.indices.forEach((v, n) => {
      indices[outer.length + n] = v < gridVertex.length ? gridVertex[v]! : baseVerts + v - gridVertex.length
    })

    /** Widest edge seen from the tripod among faces well inside the window. */
    const widestNearDeg = (p: Float32Array, idx: Uint32Array) => {
      let max = 0
      for (let n = 0; n < idx.length; n++) {
        const a = idx[n]!
        const b = idx[n % 3 === 2 ? n - 2 : n + 1]!
        const inside = [a, b].every((v) => Math.hypot(p[v * 3]!, p[v * 3 + 2]!) < 180)
        if (inside) max = Math.max(max, edgeAngleDeg(p, a, b))
      }
      return max
    }
    const full = await refineTerrainEdges(grid.positions, grid.uvs, grid.indices, grid.sampleY,
      () => false, undefined, { minPhaseDeg: 2.5 })
    expect(widestNearDeg(positions, indices)).toBeLessThanOrEqual(widestNearDeg(full!.positions, full!.indices))

    const edges = new Map<string, number>()
    for (let n = 0; n < indices.length; n += 3) {
      for (let e = 0; e < 3; e++) {
        const a = indices[n + e]!
        const b = indices[n + ((e + 1) % 3)]!
        const key = a < b ? `${a},${b}` : `${b},${a}`
        edges.set(key, (edges.get(key) ?? 0) + 1)
      }
    }
    const row = res + 1
    const rimSide = (v: number): number => {
      if (v >= row * row) return 0
      const i = v % row
      const j = (v - i) / row
      return (i === 0 ? 1 : 0) | (i === res ? 2 : 0) | (j === 0 ? 4 : 0) | (j === res ? 8 : 0)
    }
    const cracks = [...edges].filter(([key, count]) => {
      const [a, b] = key.split(',').map(Number)
      return count !== (rimSide(a!) & rimSide(b!) ? 1 : 2)
    })
    expect(cracks).toEqual([])

    const faceKey = (idx: Uint32Array, n: number) => `${idx[n]},${idx[n + 1]},${idx[n + 2]}`
    const outFaces = new Set<string>()
    for (let n = 0; n < indices.length; n += 3) outFaces.add(faceKey(indices, n))
    const c0 = res / 2 - 20
    const missing: number[] = []
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        if (i >= c0 && i < c0 + 40 && j >= c0 && j < c0 + 40) continue
        const n = (j * res + i) * 6
        if (!outFaces.has(faceKey(grid.indices, n))) missing.push(n)
        if (!outFaces.has(faceKey(grid.indices, n + 3))) missing.push(n + 3)
      }
    }
    expect(missing).toEqual([])
  }, 60_000)
})

const planeMesh = (size: number, segments: number) => {
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments)
  geometry.rotateX(-Math.PI / 2)
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
}

/** Live faces drawn by the host and its chunk / patch children, as world corners. */
const drawnFaces = (host: THREE.Mesh) => {
  const faces: Array<Array<[number, number, number]>> = []
  for (const mesh of [host, ...host.children as THREE.Mesh[]]) {
    const g = mesh.geometry
    const index = g.getIndex()!
    const pos = g.getAttribute('position')
    const end = Math.min(index.count, g.drawRange.start + g.drawRange.count)
    for (let i = g.drawRange.start; i < end; i += 3) {
      if (index.getX(i) === index.getX(i + 1)) continue // retired face
      faces.push([0, 1, 2].map((j) => {
        const v = index.getX(i + j)
        return [pos.getX(v), pos.getY(v), pos.getZ(v)] as [number, number, number]
      }))
    }
  }
  return faces
}

it('preserves a steep ridge and tripod height on a round trip', async () => {
  const host = planeMesh(40, 4)
  const pos = host.geometry.getAttribute('position')
  const height = (x: number, z: number) => 8 - Math.abs(x) + 0.4 * z
  for (let i = 0; i < pos.count; i++) pos.setY(i, height(pos.getX(i), pos.getZ(i)))
  const refine = await createAdaptiveRefine(host, 20)
  expect(refine.surfaceY(25, 0)).toBeUndefined()
  let added = 0
  for (const x of [-7, -3, 0, 4, 9, 4, 0, -3, -7]) {
    const y = height(x, -2)
    expect(refine.surfaceY(x, 2)).toBeCloseTo(y, 4)
    refine.adapt(x, y + 1.7, -2)
    added += refine.lastAdded()
    expect(refine.surfaceY(x, 2)).toBeCloseTo(y, 4)
  }
  expect(added).toBeGreaterThan(0)
  let error = 0
  for (const face of drawnFaces(host)) {
    for (const [x, y, z] of face) error = Math.max(error, Math.abs(y - height(x, z)))
  }
  expect(error).toBeLessThan(1e-5)
  refine.dispose()
  host.geometry.dispose()
})

it.each([0, 3, -3, null])('transfers only local DEM detail (%s m) after a round trip', async (amplitude) => {
  const host = planeMesh(8, 8)
  host.geometry.translate(0, 0, -70)
  // A narrow feature between grid vertices on a shifted, tilted DEM.
  const feature = (x: number, north: number) =>
    (amplitude ?? 0) * Math.max(0, 1 - 2 * Math.hypot(x - 0.5, north - 70.5))
  const refine = await createAdaptiveRefine(host, 100, (x, north) => {
    if (amplitude === null && x < 0) return NaN
    return 2 + 0.3 * x + 0.2 * (north - 70) + feature(x, north)
  })
  let now = 1000
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
  try {
    for (const z of [0, -48, 0]) {
      for (let frame = 0; frame < 30; frame++) {
        now += 60
        refine.adapt(0, 1.7, z)
      }
    }
    let error = 0, peak = 0
    for (const face of drawnFaces(host)) {
      for (const [x, y, z] of face) {
        error = Math.max(error, Math.abs(y - feature(x, -z)))
        peak = Math.max(peak, Math.abs(y))
      }
    }
    expect(peak).toBeGreaterThanOrEqual(Math.abs(amplitude ?? 0) * 0.9)
    expect(error).toBeLessThan(0.001)
  } finally {
    clock.mockRestore()
    refine.dispose()
    host.geometry.dispose()
  }
})

it('blends distant DEM heights but freezes the nearby surface on approach and return', async () => {
  const host = planeMesh(200, 20)
  const samples: [number, number][] = []
  const refine = await createAdaptiveRefine(host, 100, (x, north) => {
    samples.push([x, north])
    // Two metres of fine detail between the original 10 m grid vertices.
    return x % 10 === 0 && north % 10 === 0 ? 0 : 2
  })
  let now = 1000
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
  try {
    const step = (x = 0, north = 0) => {
      now += 60
      return refine.adapt(x, 1.7, -north)
    }
    for (let i = 0; i < 80 && samples.length === 0; i++) step()
    expect(samples.length).toBeGreaterThan(0)
    const [x, north] = samples[0]!
    const height = () => refine.surfaceY(x, north)!
    expect(height()).toBeCloseTo(0)
    for (let i = 0; i < 5; i++) step()
    expect(height()).toBeCloseTo(1)
    expect(refine.surfaceY(3, -4)).toBeCloseTo(0)
    const patch = host.children.find(m => m.name === 'local-terrain-patch') as THREE.Mesh
    const pos = patch.geometry.getAttribute('position')
    const vertex = Array.from({ length: pos.count }, (_, i) => i)
      .find(i => pos.getX(i) === x && pos.getZ(i) === -north)!
    expect(pos.getY(vertex)).toBeCloseTo(1)
    step(x, north)
    for (let i = 0; i < 12; i++) step()
    expect(samples.some(([e, n]) => refine.surfaceY(e, n)! > 1.99)).toBe(true)
    step(x, north)
    expect(height()).toBeCloseTo(1)
    expect(pos.getY(vertex)).toBeCloseTo(1)
  } finally {
    clock.mockRestore()
    refine.dispose()
    host.geometry.dispose()
  }
})

it('keeps both triangles joined across each interior edge as the eye moves', async () => {
  const host = planeMesh(40, 4)
  const refine = await createAdaptiveRefine(host, 20)
  const key = (p: [number, number, number]) => p.map((c) => c.toFixed(4)).join(',')
  for (const x of [0, 5, -4]) {
    refine.adapt(x, 2, 0)
    const edges = new Map<string, { count: number; a: [number, number, number]; b: [number, number, number] }>()
    for (const face of drawnFaces(host)) {
      for (let j = 0; j < 3; j++) {
        const a = face[j]!
        const b = face[(j + 1) % 3]!
        const k = [key(a), key(b)].sort().join('|')
        const e = edges.get(k)
        if (e) e.count += 1
        else edges.set(k, { count: 1, a, b })
      }
    }
    expect(edges.size).toBeGreaterThan(56)
    for (const { count, a, b } of edges.values()) {
      const onBoundary = [0, 2].some((c) => Math.abs(a[c]!) === 20 && a[c] === b[c])
      expect(count).toBe(onBoundary ? 1 : 2)
    }
  }
  refine.dispose()
  expect(host.children).toHaveLength(0)
  host.geometry.dispose()
})

it('limits new vertices per frame while refining a continuous walk', async () => {
  const host = planeMesh(1200, 256)
  const refine = await createAdaptiveRefine(host, 600)
  let total = 0
  for (let frame = 0; frame < 60; frame++) {
    refine.adapt(frame * 1.5, 1.7, 0)
    expect(refine.lastAdded()).toBeLessThanOrEqual(64)
    total += refine.lastAdded()
  }
  expect(total).toBeGreaterThan(0)
  refine.dispose()
  host.geometry.dispose()
})

it('never re-uploads base vertices and keeps touched index buffers chunk-sized', async () => {
  const host = planeMesh(1200, 320)
  const baseVerts = host.geometry.getAttribute('position').count
  const refine = await createAdaptiveRefine(host, 600)
  const base = ['position', 'uv', 'normal'].map((n) => host.geometry.getAttribute(n) as THREE.BufferAttribute)
  expect(base[0]!.count).toBe(baseVerts)
  const baseVersions = base.map((a) => a.version)
  const chunks = [host, ...host.children as THREE.Mesh[]].filter((m) => m.name !== 'local-terrain-patch')
  expect(chunks.length).toBeGreaterThan(1)
  const indexMemory = (host.geometry.getIndex()!.array as Uint32Array).buffer
  for (const m of chunks) {
    expect(m.geometry.getAttribute('position')).toBe(base[0])
    expect(m.geometry.getIndex()!.count).toBeLessThanOrEqual(ADAPT_CHUNK_TRIS * 3)
    expect((m.geometry.getIndex()!.array as Uint32Array).buffer).toBe(indexMemory)
  }
  let total = 0
  for (let frame = 0; frame < 40; frame++) {
    refine.adapt(frame * 1.5, 1.7, 0)
    total += refine.lastAdded()
  }
  expect(total).toBeGreaterThan(0)
  expect(base.map((a) => a.version)).toEqual(baseVersions)
  expect(host.children.some((m) => m.name === 'local-terrain-patch')).toBe(true)
  refine.dispose()
  host.geometry.dispose()
})

it('keeps faces beyond walking reach in one index buffer that a walk never edits', async () => {
  const host = planeMesh(9000, 96)
  const refine = await createAdaptiveRefine(host, 4500)
  const statics = host.children.filter((m) => m.name === 'local-terrain-static') as THREE.Mesh[]
  expect(statics).toHaveLength(1)
  const index = statics[0]!.geometry.getIndex()!
  for (let i = 0; i < index.count; i += 3) {
    const pos = statics[0]!.geometry.getAttribute('position')
    const far = [0, 1, 2].every((k) => {
      const v = index.getX(i + k)
      return Math.hypot(pos.getX(v), pos.getZ(v)) > ADAPT_STATIC_BEYOND_M
    })
    expect(far).toBe(true)
  }
  const version = index.version
  let total = 0
  for (let frame = 0; frame < 40; frame++) {
    refine.adapt(frame * 20, 1.7, 0)
    total += refine.lastAdded()
  }
  expect(total).toBeGreaterThan(0)
  expect(index.version).toBe(version)
  refine.dispose()
  host.geometry.dispose()
})
