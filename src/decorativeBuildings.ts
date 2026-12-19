import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import * as THREE from 'three'
import { attachStelProjector } from './stelProjector'

const ZOOM = 14
const N = 2 ** ZOOM
const LOCAL_RADIUS = 2000
const SKYLINE_RADIUS = 5000
const BUFFER = 150
const WALL_STEP_M = 1.5
const FOOTING_M = 0.5
const DEG = Math.PI / 180
const METRES = 111320
const provider = 'https://tiles.openfreemap.org/planet'
type Origin = { lat: number; lon: number }
type Ground = (east: number, north: number) => number
type BuildingQuality = 'low' | 'high'
type Tile = { x: number; y: number; distance?: number }

// Convert sRGB swatches once. Lighting in the scene operates in linear RGB.
const facades = [0xddd4c6, 0xc5bcaf, 0xd1c4ad, 0xb9b5b0, 0xc6afa0, 0xe3ded3, 0xb3ada4, 0xc9c9c4]
  .map(hex => new THREE.Color(hex))
const roofs = [0x71777b, 0x92979a, 0x77736f, 0x89847e, 0x985e48, 0xad7559]
  .map(hex => new THREE.Color(hex))

function buildingTint(id: number | undefined, tile: Tile, u: number, v: number, height: number, colour: unknown) {
  // Use tile coordinates only as a fallback. Camera moves must not recolour the city.
  let seed = id || (Math.imul(Math.round((tile.x + u) * 4096), 73856093) ^
    Math.imul(Math.round((tile.y + v) * 4096), 19349663))
  seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b)
  seed = (seed ^ (seed >>> 16)) >>> 0
  let wall = facades[seed % facades.length]!
  const tag = typeof colour === 'string' ? colour.trim().toLowerCase() : ''
  if (/^#(?:[\da-f]{3}|[\da-f]{6})$/.test(tag) || Object.hasOwn(THREE.Color.NAMES, tag)) {
    wall = new THREE.Color(tag).lerp(wall, 0.18)
  }
  // No roof tags in this feed. Reserve muted clay tones for low buildings.
  const roof = (seed >>> 8) % (height < 18 ? roofs.length : 4)
  // Reuse the high nibble: two bits for facade type and two for variation.
  // Height is only a visual hint. Keep some tall towers in masonry.
  const style = height < 11 ? 0 : height < 25 ? 1 : height < 55 || (seed & 16) === 0 ? 2 : 3
  const code = roof | (style << 4) | (((seed >>> 20) & 3) << 6)
  return [Math.round(wall.r * 255), Math.round(wall.g * 255), Math.round(wall.b * 255), code] as const
}

function tileY(lat: number) {
  return N * (1 - Math.asinh(Math.tan(lat * DEG)) / Math.PI) / 2
}

// Keep x unwrapped in local coordinates across the antimeridian.
export function nearbyBuildingTiles(origin: Origin, east: number, north: number, mobile = false) {
  const scale = METRES * Math.cos(origin.lat * DEG)
  const x = N * (origin.lon + east / scale + 180) / 360
  const lat = origin.lat + north / METRES
  const margin = (mobile ? LOCAL_RADIUS : SKYLINE_RADIUS) + BUFFER
  const dx = N * margin / scale / 360
  const tiles: Tile[] = []
  if (Math.abs(origin.lat) > 85.05113 || Math.abs(lat) > 85.05113) return []
  const endY = Math.min(N - 1, Math.floor(tileY(lat - margin / METRES)))
  for (let j = Math.max(0, Math.floor(tileY(lat + margin / METRES))); j <= endY; j++) {
    for (let i = Math.floor(x - dx); i <= x + dx; i++) tiles.push({ x: i, y: j })
  }
  const y = tileY(lat)
  // Bound requests near the poles, where Mercator tiles cover very little ground.
  return tiles.map(tile => {
    const dy = Math.max(tile.y, Math.min(tile.y + 1, y))
    const closestLat = Math.atan(Math.sinh(Math.PI * (1 - 2 * dy / N))) / DEG
    const dx = Math.max(0, Math.abs(tile.x + 0.5 - x) - 0.5)
    const distance = Math.hypot(dx * 360 * scale / N, (closestLat - lat) * METRES)
    return { ...tile, distance }
  }).filter(tile => tile.distance <= margin)
    .sort((a, b) => a.distance - b.distance).slice(0, mobile ? 20 : 64)
}

// Iterative Douglas–Peucker on a closed MVT ring. Keep the original when a
// narrow footprint would collapse. The near-field geometry stays untouched.
function simplifyOutline(points: THREE.Vector2[], tolerance: number) {
  if (points.length <= 5 || !points[0]!.equals(points[points.length - 1]!)) return points
  const last = points.length - 1
  const keep = new Uint8Array(last)
  keep[0] = 1
  const stack = [0, last]
  while (stack.length) {
    const end = stack.pop()!, start = stack.pop()!
    const a = points[start]!, b = points[end]!
    const dx = b.x - a.x, dy = b.y - a.y
    const lengthSq = dx * dx + dy * dy
    let best = tolerance * tolerance, split = -1
    for (let i = start + 1; i < end; i++) {
      const x = points[i]!.x - a.x, y = points[i]!.y - a.y
      const t = lengthSq ? Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSq)) : 0
      const error = (x - dx * t) ** 2 + (y - dy * t) ** 2
      if (error > best) { best = error; split = i }
    }
    if (split < 0) continue
    keep[split] = 1
    stack.push(start, split, split, end)
  }
  const simplified = points.filter((_, i) => keep[i])
  return simplified.length >= 4 ? simplified : points
}

// Sample the terrain without adding vertices to the rendered mesh. A long wall
// can cross a ditch or a ridge even when both its corners have the same height.
function buildingPlacement(
  rings: THREE.Vector2[][], faces: number[][], ground: Ground, height: number, minHeight: number, step: number,
) {
  let low = Infinity, high = -Infinity, cornerLow = Infinity
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!
      const b = ring[(i + 1) % ring.length]!
      // Elevated parts keep their original datum and their open underside.
      const count = minHeight > 0 && !needsSupport(height, minHeight)
        ? 1 : Math.max(1, Math.ceil(a.distanceTo(b) / step))
      for (let j = 0; j < count; j++) {
        const t = j / count
        const y = ground(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
        if (j === 0) cornerLow = Math.min(cornerLow, y)
        low = Math.min(low, y)
        high = Math.max(high, y)
      }
    }
  }
  if (!Number.isFinite(low + high)) return null
  if (minHeight > 0) return { base: cornerLow + minHeight, roof: cornerLow + height, footing: low - FOOTING_M }

  // Probe inside actual roof triangles, never the centre of a courtyard.
  // An interior bump needs only clearance, not another full building on top.
  let clearance = high + Math.min(height, 3)
  const points = rings.length === 1 ? rings[0]! : rings.flat()
  for (const face of faces) {
    const a = points[face[0]!]!, b = points[face[1]!]!, c = points[face[2]!]!
    const inside = ground((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3)
    if (Number.isFinite(inside)) clearance = Math.max(clearance, inside + FOOTING_M)
  }
  return { base: low - FOOTING_M, roof: Math.max(low + height, clearance), clearance }
}

// Restrict the fallback to raised multi-storey blocks. Ordinary passages,
// canopies and thin skybridges should keep their mapped clearance.
function needsSupport(height: number, min: number) {
  return min >= 8 && height - min >= 9
}

type RaisedBlock = { first: number; end: number; footing: number; support: number }
type Probe = { x: number; z: number; block: RaisedBlock }
const cellKey = (x: number, z: number) => x * 65536 + z
const cell = (m: number) => Math.floor(m / 32)

// Inspect the roof triangles actually present, independent of feature order.
// Only cells containing elevated blocks need support queries.
function joinRaisedBlocks(probes: Map<number, Probe[]>, blocks: RaisedBlock[],
  positions: number[], indices: number[], sizes: number[], tints: number[]) {
  if (!blocks.length) return
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!, b = indices[i + 1]!, c = indices[i + 2]!
    // Roof triangles start at an even vertex. Ignore decorative solids,
    // vertical walls and open undersides.
    if ((a & 1) || (tints[4 * a + 3]! & 7) >= 6) continue
    const ax = positions[a * 3]!, az = positions[a * 3 + 2]!
    const bx = positions[b * 3]!, bz = positions[b * 3 + 2]!
    const cx = positions[c * 3]!, cz = positions[c * 3 + 2]!
    const det = (bx - ax) * (cz - az) - (bz - az) * (cx - ax)
    if (Math.abs(det) < 1e-6) continue
    const maxX = cell(Math.max(ax, bx, cx)), maxZ = cell(Math.max(az, bz, cz))
    for (let x = cell(Math.min(ax, bx, cx)); x <= maxX; x++) {
      for (let z = cell(Math.min(az, bz, cz)); z <= maxZ; z++) {
        const bucket = probes.get(cellKey(x, z))
        if (!bucket) continue
        for (const p of bucket) {
          const block = p.block
          if (a >= block.first && a < block.end) continue
          const u = ((p.x - ax) * (cz - az) - (p.z - az) * (cx - ax)) / det
          const v = ((bx - ax) * (p.z - az) - (bz - az) * (p.x - ax)) / det
          if (u < 0 || v < 0 || u + v > 1) continue
          const y = (1 - u - v) * positions[a * 3 + 1]! + u * positions[b * 3 + 1]! + v * positions[c * 3 + 1]!
          if (y < positions[block.first * 3 + 1]!) block.support = Math.max(block.support, y)
        }
      }
    }
  }
  for (const { first, end, footing, support } of blocks) {
    const base = Math.max(footing, support)
    if (base >= positions[first * 3 + 4]! - 0.05) continue
    const depth = Math.min(65535, Math.round((positions[first * 3 + 1]! - base) * 32))
    for (let j = first + 1; j < end; j += 2) {
      positions[j * 3 + 1] = base
      sizes[j] = depth
    }
  }
}

// A synthetic hip roof fits inside a roughly rectangular footprint. Reject
// skewed corners, narrow strips and large halls instead of guessing their shape.
function hipRoof(ring: THREE.Vector2[], height: number, spare: number) {
  if (ring.length !== 4 || spare < 1) return
  for (let i = 0; i < 4; i++) {
    const a = ring[i]!, b = ring[(i + 1) % 4]!, c = ring[(i + 2) % 4]!
    const x = b.x - a.x, y = b.y - a.y, u = c.x - b.x, v = c.y - b.y
    const dot = x * u + y * v
    if (dot * dot > 0.09 * (x * x + y * y) * (u * u + v * v)) return
  }
  const start = ring[0]!.distanceToSquared(ring[1]!) < ring[1]!.distanceToSquared(ring[2]!) ? 0 : 1
  const mid = (i: number) => ring[i]!.clone().lerp(ring[(i + 1) % 4]!, 0.5)
  const a = mid(start), b = mid(start + 2)
  const width = Math.min(ring[start]!.distanceTo(ring[start + 1]!), ring[start + 2]!.distanceTo(ring[(start + 3) % 4]!))
  const length = a.distanceTo(b)
  if (width < 4 || width > 23 || length > 48 || length < 4) return
  const inset = Math.min(0.38, 0.38 * width / length)
  return { start, a: a.clone().lerp(b, inset), b: b.lerp(a, inset),
    rise: Math.min(spare, 3.6, height * 0.26, width * 0.28) }
}

export async function buildingGeometry(
  data: ArrayBuffer, tile: Tile, origin: Origin, eye: THREE.Vector2, ground: Ground, signal: AbortSignal,
  mobile = false, quality: BuildingQuality = 'high',
) {
  const layer = new VectorTile(new PbfReader(new Uint8Array(data))).layers.building
  if (!layer) return null
  const positions: number[] = []
  const centers: number[] = []
  const wallSize: number[] = []
  const tints: number[] = []
  const indices: number[] = []
  const blocks: RaisedBlock[] = []
  const probes = new Map<number, Probe[]>()
  // Keep the decorative solids in the tile draw, with the same paired
  // vertices as the main building. Palette slots 6 and 7 identify trim.
  const solidLimit = mobile ? 400 : 1000
  let solidsLeft = solidLimit
  function solid(cx: number, cy: number, x: number, y: number, dx: number, dy: number,
    nx: number, ny: number, top: number, thickness: number, rgb: number, rail = false) {
    if (solidsLeft <= 0) return
    solidsLeft--
    const first = positions.length / 3
    for (let j = 0; j < 4; j++) {
      const u = j === 1 || j === 2 ? 1 : 0
      const v = j >= 2 ? 1 : 0
      const px = x + dx * u + nx * v, pz = -(y + dy * u + ny * v)
      positions.push(px, top, pz, px, top - thickness, pz)
      centers.push(cx, cy, cx, cy)
      wallSize.push(0, 0)
      for (let k = 0; k < 2; k++) tints.push(rgb >> 16, (rgb >> 8) & 255, rgb & 255, rail ? 7 : 6)
      const a = first + 2 * j, b = first + 2 * ((j + 1) % 4)
      indices.push(a, b, b + 1, a, b + 1, a + 1)
    }
    indices.push(first, first + 2, first + 4, first, first + 4, first + 6,
      first + 1, first + 5, first + 3, first + 1, first + 7, first + 5)
  }
  const scale = METRES * Math.cos(origin.lat * DEG)
  const east = (u: number) => ((tile.x + u) / N * 360 - 180 - origin.lon) * scale
  const north = (v: number) =>
    (Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + v) / N))) / DEG - origin.lat) * METRES
  let start = performance.now()
  for (let i = 0; i < layer.length; i++) {
    if (i % 8 === 0 && performance.now() - start > 4) {
      await new Promise(resolve => setTimeout(resolve, 0))
      start = performance.now()
    }
    if (signal.aborted) return null
    const f = layer.feature(i)
    const p = f.properties
    if (f.type !== 3 || p.hide_3d === true || p.hide_3d === 1) continue
    const h = Number(p.render_height ?? 6)
    const min = Math.max(0, Number(p.render_min_height ?? 0))
    if (!(h > min && h <= 1000)) continue
    if ((tile.distance ?? 0) > LOCAL_RADIUS + BUFFER && h < 15) continue
    const [left, top, right, bottom] = f.bbox()
    const u = (left + right) / (2 * f.extent)
    const v = (top + bottom) / (2 * f.extent)
    // MVT buffers can contain a neighbour's complete footprint.
    if (u < 0 || v < 0 || u >= 1 || v >= 1) continue
    const cx = east(u), cy = north(v)
    const distance = Math.hypot(cx - eye.x, cy - eye.y)
    const width = (right - left) * scale * 360 / (N * f.extent)
    const depthM = north(top / f.extent) - north(bottom / f.extent)
    // Keep major silhouettes, not every house, beyond 2 km. Build the whole
    // skyline tile so it can be reused while the eye moves along its edge.
    const large = h >= 15 && width * depthM >= 4000
    const far = distance > LOCAL_RADIUS + BUFFER
    if (far && (mobile || (h < 35 && !large))) continue
    const step = far ? 6 : WALL_STEP_M
    const polygons = classifyRings(f.loadGeometry())
    for (const polygon of polygons) {
      // Some tiles group hundreds of unrelated houses into one feature.
      // Use each outline's first point for stable colours and roof detail.
      const anchor = polygon[0]![0]!
      const pu = polygons.length > 1 ? anchor.x / f.extent : u
      const pv = polygons.length > 1 ? anchor.y / f.extent : v
      const [r, g, blue, appearance] = buildingTint(polygons.length > 1 ? undefined : f.id, tile, pu, pv, h, p.colour)
      let rings = polygon.map(ring => ring.map(point =>
        new THREE.Vector2(east(point.x / f.extent), north(point.y / f.extent))))
      // Signed areas subtract courtyards. A large bounding box can contain
      // little more than a narrow diagonal wing.
      const landmark = !mobile && (h >= 35 || (large &&
        Math.abs(rings.reduce((area, ring) => area + THREE.ShapeUtils.area(ring), 0)) >= 4000))
      if (far && !landmark) continue
      // Bit 3 of the roof index marks long-range silhouettes.
      const code = landmark ? appearance | 8 : appearance
      if (distance > 1000 + BUFFER) {
        rings = rings.map(ring => simplifyOutline(ring, far ? 2 : 0.6))
      }
      const faces = THREE.ShapeUtils.triangulateShape(rings[0]!, rings.slice(1))
      if (!faces.length) continue
      // triangulateShape removes closing duplicates. Keep the same vertex order for holes.
      const placement = buildingPlacement(rings, faces, ground, h, min, step)
      if (!placement) continue
      const { base } = placement
      const roofDistance = polygons.length > 1 ? Math.hypot(rings[0]![0]!.x - eye.x, rings[0]![0]!.y - eye.y) : distance
      const hip = quality === 'high' && roofDistance < 550 && rings.length === 1 && h >= 5 && h <= 23 && min === 0
        ? hipRoof(rings[0]!, h, placement.roof - (placement.clearance ?? placement.roof)) : undefined
      const roof = placement.roof - (hip?.rise ?? 0)
      const depth = Math.min(65535, Math.round((roof - base) * 32))
      const first = positions.length / 3
      for (const ring of rings) {
        const offset = positions.length / 3
        for (let j = 0; j < ring.length; j++) {
          const point = ring[j]!
          positions.push(point.x, roof, -point.y, point.x, base, -point.y)
          centers.push(cx, cy, cx, cy)
          // Pack edge length at the roof and wall depth at the base, in 1/32 m.
          const next = ring[(j + 1) % ring.length]!
          wallSize.push(Math.min(65535, Math.round(point.distanceTo(next) * 32)), depth)
          tints.push(r, g, blue, code, r, g, blue, code)
          const a = offset + 2 * j
          const b = offset + 2 * ((j + 1) % ring.length)
          // Both triangles end at the same roof vertex for flat interpolation.
          indices.push(b, b + 1, a, b + 1, a + 1, a)
        }
      }
      if (needsSupport(h, min) && placement.footing !== undefined) {
        const block = { first, end: positions.length / 3, footing: placement.footing, support: -Infinity }
        blocks.push(block)
        for (const [a, b, c] of faces) {
          const ia = first * 3 + a! * 6, ib = first * 3 + b! * 6, ic = first * 3 + c! * 6
          const x = (positions[ia]! + positions[ib]! + positions[ic]!) / 3
          const z = (positions[ia + 2]! + positions[ib + 2]! + positions[ic + 2]!) / 3
          const key = cellKey(cell(x), cell(z))
          const bucket = probes.get(key) ?? []
          bucket.push({ x, z, block })
          probes.set(key, bucket)
        }
      }
      if (hip) {
        const ridge = first + 8
        for (const point of [hip.a, hip.b]) {
          positions.push(point.x, placement.roof, -point.y)
          centers.push(cx, cy)
          wallSize.push(0)
          tints.push(r, g, blue, code)
        }
        const corner = (i: number) => first + 2 * ((hip.start + i) % 4)
        const a = corner(0), b = corner(1), c = corner(2), d = corner(3)
        indices.push(a, b, ridge, c, d, ridge + 1, b, c, ridge + 1, b, ridge + 1, ridge,
          d, a, ridge, d, ridge, ridge + 1)
      } else {
        for (const [a, b, c] of faces) {
          indices.push(first + 2 * a!, first + 2 * b!, first + 2 * c!)
          if (min > 0) indices.push(first + 2 * c! + 1, first + 2 * b! + 1, first + 2 * a! + 1)
        }
      }
      if (quality === 'low' || roofDistance > (mobile ? 110 : 185) || min > 0 || h < 5 || !solidsLeft) continue
      // Tile order is unrelated to distance. Reserve some capacity for the foreground.
      if (roofDistance > 70 && solidsLeft <= solidLimit * 0.3) continue
      const outline = rings[0]!
      const side = THREE.ShapeUtils.area(outline) > 0 ? 1 : -1
      const variation = (code >> 6) / 3
      if (hip && variation < 1 && solidsLeft >= 2) {
        const chimney = hip.a.clone().lerp(outline[hip.start]!, 0.41)
        const top = placement.roof + 0.32
        solid(cx, cy, chimney.x - 0.37, chimney.y - 0.27, 0.74, 0, 0, 0.54, top, hip.rise + 0.34, 0x684338)
        solid(cx, cy, chimney.x - 0.45, chimney.y - 0.35, 0.9, 0, 0, 0.7, top + 0.14, 0.16, 0x302b29)
      }
      for (let j = 0; j < outline.length && solidsLeft; j++) {
        const a = outline[j]!, b = outline[(j + 1) % outline.length]!
        const length = a.distanceTo(b)
        if (length < 2 || length > 80) continue
        const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length
        const nx = side * uy, ny = -side * ux
        solid(cx, cy, a.x - ux * 0.1 - nx * 0.04, a.y - uy * 0.1 - ny * 0.04,
          ux * (length + 0.2), uy * (length + 0.2), nx * 0.36, ny * 0.36, roof - 0.02, 0.22,
          hip ? 0x392f2a : 0x514d47)
        if (length < 5 || length > 38 || h < 10 || h >= 38 || roofDistance > 135) continue
        const floor = 3.15 + 0.25 * variation + (h >= 25 ? 0.24 : 0)
        for (let level = 0; level < 6 && solidsLeft >= 2; level += 2) {
          const top = roof - 0.32 - (level + 0.83) * floor
          if (top < base + 3.4) break
          const x = a.x + ux * 0.42, y = a.y + uy * 0.42
          const dx = ux * (length - 0.84), dy = uy * (length - 0.84)
          solid(cx, cy, x - nx * 0.06, y - ny * 0.06, dx, dy, nx, ny, top, 0.2, 0xb5ab96)
          solid(cx, cy, x + nx * 0.81, y + ny * 0.81, dx, dy, nx * 0.08, ny * 0.08,
            top + 0.95, 0.96, 0x26343b, true)
        }
      }
    }
  }
  if (!indices.length) return null
  joinRaisedBlocks(probes, blocks, positions, indices, wallSize, tints)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('buildingCenter', new THREE.Float32BufferAttribute(centers, 2))
  geometry.setAttribute('wallSize', new THREE.Uint16BufferAttribute(wallSize, 1))
  geometry.setAttribute('buildingTint', new THREE.Uint8BufferAttribute(tints, 4))
  geometry.setIndex(indices)
  return geometry
}

export function createDecorativeBuildings(
  scene: THREE.Scene, changed: () => void, showLoading?: (visible: boolean) => void,
  mobile = false,
) {
  const eye = new THREE.Vector2()
  const night = { value: 0 }
  let quality: BuildingQuality = 'high'
  const material = new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide, flatShading: true, roughness: 1,
  })
  // Cull whole footprints by centre, even in stereo and panorama projections.
  material.onBeforeCompile = shader => {
    shader.uniforms.buildingEye = { value: eye }
    shader.uniforms.roofPalette = { value: roofs }
    shader.uniforms.buildingNight = night
    shader.vertexShader = `
      attribute float wallSize;
      varying vec4 facadePosition;
      flat varying vec2 facadeStyle;
      flat varying vec3 wallOrigin;
      attribute vec2 buildingCenter;
      uniform vec2 buildingEye;
      attribute vec4 buildingTint;
      uniform vec3 roofPalette[${roofs.length}];
      flat varying vec3 wallTint;
      flat varying vec3 roofTint;
    ` +
      shader.vertexShader.replace('#include <project_vertex>',
        `#include <project_vertex>
         wallTint = buildingTint.rgb / 255.0;
         // Every indexed vertex pair is ordered roof, base.
         float baseVertex = float(gl_VertexID & 1);
         facadePosition = vec4(position.xz - vec2(buildingCenter.x, -buildingCenter.y),
                               wallSize * baseVertex / 32.0, baseVertex);
         wallOrigin = vec3(facadePosition.xy, wallSize / 32.0);
         int code = int(buildingTint.w);
         facadeStyle = vec2(float((code >> 4) & 3), float(code >> 6) / 3.0);
         roofTint = (code & 7) >= 6 ? vec3(-float(code & 7)) : roofPalette[code & 7];
         float limitM = (code & 8) != 0 ? ${SKYLINE_RADIUS}.0 : ${LOCAL_RADIUS}.0;
         if (distance(buildingCenter, buildingEye) > limitM) gl_Position = vec4(2.,2.,2.,1.);`)
    // Reuse Three's flat face normal in view space and the world up axis.
    // Roofs and walls can share vertices, indices and a single draw per tile.
    if (quality === 'low') {
      shader.fragmentShader = `
        flat varying vec3 wallTint;
        flat varying vec3 roofTint;
        varying vec4 facadePosition;
      ` + shader.fragmentShader.replace('#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
         vec3 worldN = normal * mat3(viewMatrix);
         vec3 surface = worldN.y > 0.5 && roofTint.x >= 0.0 ? roofTint : wallTint;
         surface *= 1.0 - 0.27 * facadePosition.w;
         diffuseColor.rgb *= mix(surface, vec3(0.46, 0.51, 0.56),
                                 0.24 * smoothstep(200.0, 1000.0, length(vViewPosition)));`)
      return
    }
    shader.fragmentShader = `
      flat varying vec3 wallTint;
      flat varying vec3 roofTint;
      varying vec4 facadePosition;
      flat varying vec2 facadeStyle;
      flat varying vec3 wallOrigin;
      uniform float buildingNight;
    ` +
      shader.fragmentShader.replace('#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
         vec3 worldN = normal * mat3(viewMatrix);
         float rangeM = length(vViewPosition);
         vec3 surface = worldN.y > 0.5 ? roofTint : wallTint;
         // Anchor the grid to a local axis. Projecting onto the derivative-based
         // normal itself amplifies small variations on long, oblique walls.
         float across = abs(worldN.x) > 0.66 ? facadePosition.y : facadePosition.x;
         float variation = facadeStyle.y;
         float modern = step(1.5, facadeStyle.x);
         float tower = step(2.5, facadeStyle.x);
         // Fit complete bays between corners and leave narrow returns blank.
         float bays = floor(wallOrigin.z / (3.45 + 0.6 * variation - 0.85 * tower) + 0.45);
         float along = length(facadePosition.xy - wallOrigin.xy);
         vec2 cell = vec2(along * bays / max(0.1, wallOrigin.z),
                          (facadePosition.z - 0.32) / (3.15 + 0.25 * variation + 0.24 * modern));
         vec2 pixel = fwidth(cell);
         float seamPixel = fwidth(across);
         float closeUp = 1.0 - smoothstep(85.0, 245.0, rangeM);
         float grain = fract(52.982 * fract(dot(floor(facadePosition.xy * 5.0), vec2(0.06711, 0.00584))));
         if (roofTint.x < 0.0) {
           surface = wallTint * (1.0 - 0.38 * facadePosition.w) * (1.0 - 0.48 * max(0.0, worldN.y));
           if (roofTint.x < -6.5 && abs(worldN.y) < 0.5) {
             float post = abs(fract(across * 1.35) - 0.5);
             float inset = smoothstep(0.02, 0.045 + seamPixel, post)
                         * smoothstep(0.055, 0.1, facadePosition.w)
                         * (1.0 - smoothstep(0.88, 0.94, facadePosition.w));
             surface = mix(vec3(0.027,0.036,0.044), vec3(0.21,0.31,0.37) *
                       (1.0 - 0.62 * facadePosition.w), inset);
           }
         } else if (worldN.y > 0.5 && closeUp > 0.0) {
           // Directional contrast separates roof pitches even in diffuse light.
           surface *= 1.0 + 0.72 * dot(worldN.xz, vec2(0.82, -0.57));
           surface *= 1.0 + (grain - 0.5) * 0.18 * closeUp * (1.0 - smoothstep(0.04, 0.20, seamPixel));
           float course = abs(fract(dot(facadePosition.xy, worldN.xz) * 6.0) - 0.5);
           surface *= 1.0 - 0.23 * closeUp * (1.0 - smoothstep(0.01, 0.19, course))
                       * (1.0 - smoothstep(0.045, 0.14, seamPixel)) * step(worldN.y, 0.993);
           surface *= 1.0 - 0.32 * closeUp * (1.0 - smoothstep(0.82, 0.99, worldN.y));
           float seam = abs(fract(across * 0.65) - 0.5);
           surface *= 1.0 - 0.13 * closeUp * (1.0 - smoothstep(0.10, 0.55, seamPixel))
                    * (1.0 - smoothstep(0.0, 0.035 + 0.4 * seamPixel, seam));
         }
         if (roofTint.x >= 0.0 && abs(worldN.y) < 0.5) {
           surface *= 1.0 + 0.23 * dot(worldN.xz, vec2(0.82, -0.57));
           surface *= 1.0 - 0.44 * smoothstep(0.67, 1.0, facadePosition.w);
           surface *= mix(1.0, 0.72, smoothstep(0.0, 15.0, facadePosition.z));
           surface *= 1.0 - 0.42 * closeUp * (1.0 - smoothstep(0.05, 0.64, facadePosition.z));
           if (rangeM < 460.0 && bays > 0.0) {
             float detail = (1.0 - smoothstep(230.0, 460.0, rangeM))
                          * (1.0 - smoothstep(0.18, 0.48, max(pixel.x, pixel.y)));
             vec2 edge = abs(fract(cell) - 0.5);
             vec2 size = vec2(0.126 + 0.035 * variation, 0.20 + 0.085 * step(0.5, facadeStyle.x));
             size += modern * vec2(0.128, 0.025) + tower * vec2(0.12, 0.10);
             vec2 pane = 1.0 - smoothstep(size - pixel * 0.5, size + pixel * 0.5 + 0.001, edge);
             float glass = pane.x * pane.y * detail;
             // Fade the centre bar before individual panes become subpixel.
             float mullion = (1.0 - smoothstep(0.005, 0.024 + pixel.x * 0.4, edge.x))
                           * (1.0 - smoothstep(0.035, 0.11, pixel.x));
             glass *= 1.0 - 0.80 * closeUp * mullion;
             float room = fract(52.982 * fract(dot(floor(cell), vec2(0.06711, 0.00584)) + wallTint.r + variation));
             float trim = closeUp * detail;
             vec2 border = edge - size;
             float frame = 1.0 - smoothstep(0.0, 0.04, abs(max(border.x, border.y)));
             float sill = pane.x * (1.0 - smoothstep(0.0, 0.055, abs(fract(cell.y) - 0.52 - size.y)));
             float cornice = 1.0 - smoothstep(0.03, 0.18, abs(facadePosition.z - 0.32));
             float row = fract(cell.y);
             float ledge = 1.0 - smoothstep(0.0, 0.055 + pixel.y, abs(row - 0.9));
             float jamb = (1.0 - smoothstep(0.0, 0.09, abs(border.x - 0.04))) * pane.y;
             float reveal = smoothstep(0.0, 0.13, row - 0.5 + size.y);
             float plinth = smoothstep(0.78, 0.97, facadePosition.w);
             surface *= 1.0 - trim * (0.44 * frame + 0.34 * cornice + 0.32 * plinth
                        + 0.12 * ledge + 0.30 * jamb * (1.0 - modern) * step(0.45, variation));
             surface += trim * (0.22 * sill + 0.07 * ledge * (1.0 - modern));
             // Soft sky reflection, a recessed upper edge and occasional blinds.
             float blind = step(0.79, room) * (1.0 - smoothstep(0.34, 0.38, row));
             vec3 glazing = mix(vec3(0.11, 0.145, 0.17), vec3(0.38, 0.49, 0.56),
                                0.45 * (1.0 - row) + 0.5 * (1.0 - facadePosition.w));
             glazing *= (0.60 + 0.52 * room) * (0.58 + 0.42 * reveal);
             glazing = mix(glazing, wallTint * 0.82, blind * trim);
             surface = mix(surface, glazing, glass * (0.78 + 0.18 * modern));
             if (modern > 0.5) {
               // Keep broad reflections readable beyond the range of fine trim.
               float sky = smoothstep(0.16, 0.96, 1.0 - facadePosition.w);
               vec3 reflection = mix(vec3(0.036,0.07,0.09), vec3(0.38,0.59,0.76), sky);
               float stripe = fract(0.618 * floor(cell.x) + variation);
               reflection *= (0.62 + 0.41 * stripe) * (0.64 + 0.36 * reveal);
               float rib = smoothstep(0.34, 0.47, edge.x);
               float upright = 1.0 - smoothstep(0.01, 0.055 + pixel.x, abs(edge.x - 0.37));
               surface = mix(surface, reflection, detail * pane.x * (0.58 + 0.38 * pane.y));
               surface *= 1.0 - detail * (0.19 * upright + 0.15 * rib);
               surface += 0.095 * detail * rib * (1.0 - tower);
             }
             if (trim > 0.0) {
               float shutter = smoothstep(0.006, 0.028, border.x)
                             * (1.0 - smoothstep(0.125, 0.145, border.x)) * pane.y;
               vec3 paint = mix(vec3(0.055, 0.12, 0.12), vec3(0.14, 0.09, 0.075), variation);
               surface = mix(surface, paint, shutter * trim * (1.0 - step(0.5, facadeStyle.x)) * 0.86);
               float lintel = (1.0 - smoothstep(0.02, 0.05, abs(row - 0.46 + size.y)))
                            * (1.0 - smoothstep(0.05, 0.09, border.x));
               surface += 0.16 * lintel * trim * (1.0 - modern);
               float transom = 1.0 - smoothstep(0.006, 0.021 + pixel.y * 0.3, abs(row - 0.38));
               surface = mix(surface, wallTint * 0.76, transom * glass * trim);
               // Alternate continuous and individual iron railings. Keep thin
               // bars below the contrast of the handrail as they recede.
               float house = (1.0 - modern) * step(0.45, facadeStyle.x + variation);
               float balcony = house * mix(1.0 - smoothstep(0.26, 0.29, edge.x), 1.0,
                                          step(0.6, variation)) * trim;
               float bars = 1.0 - smoothstep(0.06, 0.18 + pixel.x * 2.0, abs(fract(cell.x * 16.0) - 0.5));
               bars = mix(bars, 0.25, smoothstep(0.012, 0.044, pixel.x));
               float rail = 1.0 - smoothstep(0.012, 0.026 + pixel.y, abs(row - 0.59));
               float iron = max(rail, bars * step(0.59, row) * step(row, 0.83));
               surface = mix(surface, vec3(0.052,0.058,0.064), balcony * iron * 0.88);
               surface *= 1.0 - balcony * 0.42 * (1.0 - smoothstep(0.0, 0.11, abs(row - 0.91)));
               surface += balcony * 0.18 * (1.0 - smoothstep(0.012, 0.036 + pixel.y, abs(row - 0.83)));
               float shadow = 1.0 - smoothstep(0.0, 0.38, fract(cell.y - 0.84));
               surface *= 1.0 - trim * (0.22 * shadow + 0.24 * (1.0 - smoothstep(0.0, 0.24, abs(row - 0.14))) * pane.x);
               surface *= 1.0 - 0.25 * trim * (1.0 - smoothstep(0.0, 0.75, min(along, wallOrigin.z - along)));
             }
             vec3 lamp = mix(vec3(0.32, 0.15, 0.055), vec3(0.19, 0.18, 0.145), variation);
             totalEmissiveRadiance += lamp * smoothstep(0.84, 0.97, room) * glass * buildingNight;
           }
         }
         diffuseColor.rgb *= mix(surface, vec3(0.46, 0.51, 0.56),
                                 0.24 * smoothstep(200.0, 1000.0, rangeM));`)
  }
  material.customProgramCacheKey = () => 'decorative-buildings-facades-v8-' + quality
  attachStelProjector(material, { terrainSafe: true })
  const group = new THREE.Group()
  group.name = 'OpenFreeMap buildings'
  scene.add(group)
  let currentGround: Ground | undefined
  let request: AbortController | undefined
  let loadingTimer: ReturnType<typeof setTimeout> | undefined
  function finishLoading() {
    if (!request) return
    request = undefined
    if (loadingTimer === undefined) showLoading?.(false)
    else clearTimeout(loadingTimer)
    loadingTimer = undefined
  }
  let template: string | undefined
  const center = new THREE.Vector2()
  const cache = new Map<string, ArrayBuffer>()
  const meshes = new Map<string, THREE.Mesh>()
  const skylineTiles = new Set<string>()

  function remove(key: string) {
    skylineTiles.delete(key)
    const mesh = meshes.get(key)
    if (!mesh) return
    mesh.geometry.dispose()
    mesh.removeFromParent()
    meshes.delete(key)
  }

  async function load(origin: Origin, ground: Ground, signal: AbortSignal) {
    if (!template) {
      const response = await fetch(provider, { signal })
      if (!response.ok) return
      const url = (await response.json()).tiles?.[0]
      if (typeof url !== 'string' || !url.startsWith(provider + '/') || signal.aborted) return
      template = url
    }
    const pattern = template
    const tiles = nearbyBuildingTiles(origin, center.x, center.y, mobile)
    const urlOf = ({ x, y }: Tile) => pattern.replace('{z}', String(ZOOM))
      .replace('{x}', String((x + N) % N)).replace('{y}', String(y))
    const wanted = new Set(tiles.map(urlOf))
    for (const key of skylineTiles) if (!wanted.has(key)) skylineTiles.delete(key)
    for (const key of meshes.keys()) if (!wanted.has(key)) remove(key)
    for (const key of cache.keys()) if (!wanted.has(key)) cache.delete(key)
    async function next() {
      while (!signal.aborted && tiles.length) {
        const tile = tiles.shift()!
        const url = urlOf(tile)
        const distant = tile.distance > LOCAL_RADIUS + BUFFER
        if (distant && skylineTiles.has(url)) continue
        try {
          let data = cache.get(url)
          if (!data) {
            const response = await fetch(url, { signal })
            if (!response.ok) continue
            data = await response.arrayBuffer()
            if (signal.aborted) return
            if (!distant) cache.set(url, data)
          }
          const geometry = await buildingGeometry(data, tile, origin, center, ground, signal, mobile, quality)
          if (signal.aborted) { geometry?.dispose(); return }
          // Keep the previous tile visible while its replacement is being built.
          remove(url)
          if (distant) {
            skylineTiles.add(url)
            cache.delete(url)
          }
          if (!geometry) continue
          const mesh = new THREE.Mesh(geometry, material)
          mesh.frustumCulled = false
          mesh.raycast = () => {}
          meshes.set(url, mesh)
          group.add(mesh)
          changed()
        } catch {
          // A missing or malformed tile must never interrupt the terrain.
        }
      }
    }
    await Promise.all([next(), next()])
  }

  return {
    update(origin: Origin, east: number, north: number, ground: Ground, sunAltitude = 90,
      nextQuality: BuildingQuality = 'high') {
      night.value = 1 - THREE.MathUtils.smoothstep(sunAltitude, -6, 1)
      eye.set(east, north)
      if (quality !== nextQuality) {
        quality = nextQuality
        material.needsUpdate = true
      } else if (currentGround === ground && center.distanceTo(eye) < BUFFER) return
      // Recentring during a load keeps the same delay and visible indicator.
      if (!request && showLoading) {
        loadingTimer = setTimeout(() => {
          loadingTimer = undefined
          showLoading(true)
        }, 500)
      }
      request?.abort()
      if (currentGround !== ground) {
        skylineTiles.clear()
        for (const key of meshes.keys()) remove(key)
      }
      currentGround = ground
      center.copy(eye)
      const current = new AbortController()
      request = current
      void load(origin, ground, current.signal)
        .catch(() => { /* optional provider offline */ })
        .finally(() => {
          if (current === request) finishLoading()
        })
    },
    dispose() {
      request?.abort()
      finishLoading()
      for (const key of meshes.keys()) remove(key)
      cache.clear()
      skylineTiles.clear()
      group.removeFromParent()
      material.dispose()
    },
  }
}
