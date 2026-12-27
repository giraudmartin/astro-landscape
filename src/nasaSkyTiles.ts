import * as THREE from 'three'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import { requestRender } from './renderInvalidation'
import type { SkyTileResult } from './skyTile.worker'

export type NasaSkyTileLayerId = 'milkyway' | 'milkyway-eye' | 'hiptyc'

export type NasaSkyTilesManifest = {
  version: number
  tileSize: number
  pathTemplate: string
  layers: Record<
    string,
    {
      layer: string
      tileSize: number
      maxZ: number
      minZ: number
      width: number
      height: number
    }
  >
}

export type NasaSkyTileLayerHandle = {
  root: THREE.Group
  status: () => 'loading' | 'missing' | 'ready'
  setOpacity: (opacity: number) => void
  setVisible: (visible: boolean) => void
  update: (camera: THREE.PerspectiveCamera, heightPx?: number, arcRad?: number) => void
  dispose: () => void
}

type TileKey = string

// Adjacent right-ascension tiles, possibly at a coarser streaming level.
export type SkyTileNeighbors = ReturnType<typeof tileNeighbors>
function tileNeighbors(z: number, size: number, texture: THREE.Texture) {
  return {
    uMwGrid: { value: new THREE.Vector2(gridForZ(z).cols, size) },
    uMwLeft: { value: texture }, uMwRight: { value: texture },
    uMwLeftUv: { value: new THREE.Vector3() }, uMwRightUv: { value: new THREE.Vector3() },
  }
}

type ResidentTile = {
  key: TileKey
  z: number
  x: number
  y: number
  mesh: THREE.Mesh
  neighbors: SkyTileNeighbors
  material: THREE.MeshBasicMaterial
  texture: THREE.DataTexture
  mask: string
  lastWantedFrame: number
}

type QueuedTile = {
  pole?: number
  z: number
  x: number
  y: number
  key: TileKey
  /** Lower = load sooner. */
  priority: number
}

const DEG = Math.PI / 180
// Only the two Z0 hemispheres are pinned. Z1 remains the minimum
// display resolution even for ultra-wide views.
export const NASA_SKY_COVER_Z = 0
const MIN_DISPLAY_Z = 1
export function skyTileRenderOrder(base: number, z: number, maxZ: number) {
  return base + z / (maxZ + 1)
}

function tileKey(z: number, x: number, y: number): TileKey {
  return `${z}/${x}/${y}`
}

function gridForZ(z: number) {
  return { cols: 2 ** (z + 1), rows: 2 ** z }
}

// Match the atlas texel density to the actual drawing buffer, including DPR.
export function chooseTileZoom(
  fovYDeg: number, heightPx: number, maxZ: number, minZ = MIN_DISPLAY_Z, tileSize = 1024,
) {
  const ideal = Math.log2(180 * heightPx / (fovYDeg * tileSize))
  return THREE.MathUtils.clamp(Math.round(ideal), minZ, maxZ)
}

// Sample the camera plane in eye space. Transforming rays into the atlas
// handles roll, the 0/360 seam and fields straddling a celestial pole.
function viewTiles(camera: THREE.PerspectiveCamera, orientation: THREE.Quaternion,
  z: number, fov: number, stereo: boolean) {
  const { rows, cols } = gridForZ(z)
  const half = stereo ? 2 * Math.tan(fov * DEG / 4) : Math.tan(fov * DEG / 2)
  const steps = Math.ceil(6 * fov * rows / 180)
  const nx = Math.min(64, Math.max(4, Math.ceil(steps * camera.aspect)))
  const ny = Math.min(64, Math.max(4, steps))
  const ray = new THREE.Vector3()
  const hits = new Map<number, QueuedTile>()
  // A finite screen grid can miss arbitrarily narrow longitude wedges.
  // If the pole projects inside the view, every sector meets the viewport.
  const pole = new THREE.Vector3(0, 1, 0).applyQuaternion(orientation.clone().invert())
  const y = pole.z > 0 ? rows - 1 : 0
  if (pole.z > 0) pole.negate()
  const depth = stereo ? (1-pole.z)/2 : -pole.z
  if (Math.abs(pole.x) <= half*camera.aspect*depth*1.04 && Math.abs(pole.y) <= half*depth*1.04) {
    for (let x=0; x<cols; x++) {
      hits.set(y*cols+x, { z,x,y,key:tileKey(z,x,y),priority:2 })
    }
  }
  for (let j = -ny; j <= ny; j++) {
    for (let i = -nx; i <= nx; i++) {
      const px = i / nx
      const py = j / ny
      const dx = px * half * camera.aspect * 1.04
      const dy = py * half * 1.04
      ray.set(dx, dy, stereo ? (dx * dx + dy * dy) / 4 - 1 : -1)
        .normalize().applyQuaternion(orientation)
      const u = -Math.atan2(ray.z, -ray.x) / (2 * Math.PI)
      const x = (Math.floor(u * cols) + cols) % cols
      const y = Math.min(rows - 1, Math.floor(Math.acos(THREE.MathUtils.clamp(ray.y, -1, 1)) * rows / Math.PI))
      const id = y * cols + x
      const priority = px * px + py * py
      const hit = hits.get(id)
      if (hit) hit.priority = Math.min(hit.priority, priority)
      else hits.set(id, { z, x, y, key: tileKey(z, x, y), priority })
    }
  }
  return [...hits.values()].sort((a, b) => a.priority - b.priority)
}

export function allTilesAtZoom(z: number): Array<{ x: number; y: number }> {
  const { cols, rows } = gridForZ(z)
  const out: Array<{ x: number; y: number }> = []
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) out.push({ x, y })
  }
  return out
}

function configureTileTexture(texture: THREE.Texture): void {
  texture.colorSpace = THREE.LinearSRGBColorSpace
  // Clamp (not Repeat): bilinear at u/v=0|1 must not sample the opposite
  // edge of the *same* tile — that draws the curved “couture” seams.
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  // Mirror RA (NASA tile content) without wrapping across the seam.
  texture.repeat.x = -1
  texture.offset.x = 1
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
}

/** Keep bilinear filters inside the tile so neighboring patches don't gap. */
export function insetTileUVs(
  geometry: THREE.BufferGeometry,
  texSize: number,
): void {
  const uv = geometry.getAttribute('uv')
  if (!uv || texSize <= 1) return
  const inset = 0.5 / texSize
  const span = 1 - 2 * inset
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, inset + uv.getX(i) * span, inset + uv.getY(i) * span)
  }
  uv.needsUpdate = true
}

function createTileMesh(input: {
  radius: number
  z: number
  imageX: number
  y: number
  tileSize: number
  material: THREE.MeshBasicMaterial
}): THREE.Mesh {
  const { cols, rows } = gridForZ(input.z)
  const sphereX = cols - 1 - input.imageX
  const u0 = sphereX / cols
  const u1 = (sphereX + 1) / cols
  const v0 = input.y / rows
  const v1 = (input.y + 1) / rows
  // Stereo chords shred coarse patches into visible sky “tuiles”.
  const segs = 256 >> input.z
  const geometry = new THREE.SphereGeometry(
    input.radius,
    segs,
    segs,
    u0 * Math.PI * 2,
    (u1 - u0) * Math.PI * 2,
    v0 * Math.PI,
    (v1 - v0) * Math.PI,
  )
  insetTileUVs(geometry, input.tileSize)
  const mesh = new THREE.Mesh(geometry, input.material)
  mesh.frustumCulled = false
  return mesh
}

// Reuse the sphere's index buffer. Mirror X just as createTileMesh does.
// At either pole SphereGeometry omits the degenerate triangle in each cell.
function updateTileCutouts(tile: ResidentTile, children: ResidentTile[]) {
  const geometry = tile.mesh.geometry as THREE.SphereGeometry
  const n = geometry.parameters.widthSegments
  const hidden = new Uint8Array(n * n)
  for (const child of children) {
    const scale = 2 ** (child.z - tile.z)
    const size = n / scale
    const left = n - (child.x % scale + 1) * size
    const top = child.y % scale * size
    for (let row = top; row < top + size; row++) {
      hidden.fill(1, row * n + left, row * n + left + size)
    }
  }
  const index = geometry.getIndex()!
  const indices = index.array
  const south = tile.y === 2 ** tile.z - 1
  let count = 0
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (hidden[y * n + x]) continue
      const b = y * (n + 1) + x
      const c = b + n + 1
      if (y || tile.y) {
        indices[count++] = b + 1
        indices[count++] = b
        indices[count++] = c + 1
      }
      if (y < n - 1 || !south) {
        indices[count++] = b
        indices[count++] = c
        indices[count++] = c + 1
      }
    }
  }
  geometry.setDrawRange(0, count)
  index.needsUpdate = true
}

export async function loadNasaSkyTilesManifest(
  url = '/sky/tiles/manifest.json',
): Promise<NasaSkyTilesManifest | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    return (await response.json()) as NasaSkyTilesManifest
  } catch {
    return null
  }
}

/**
 * Zoom-level LOD for one NASA celestial map.
 *
 * - Always keep a full-sky low zoom (cover) so there are never holes.
 * - Request only the target detail, keeping coarser pixels until replaced.
 */
export function createNasaSkyTileLayer(input: {
  polarCaps?: {
    uMwCap: { value: THREE.Texture | null }
    uMwPole: { value: number }
  }
  mobile?: boolean
  layer: NasaSkyTileLayerId
  manifest: NasaSkyTilesManifest
  radius: number
  renderOrder: number
  blending: THREE.Blending
  transparent?: boolean
  depthTest?: boolean
  /** Bust browser / CDN cache after retile (e.g. `neb-v3`). */
  cacheTag?: string
  configureMaterial?: (material: THREE.MeshBasicMaterial, neighbors: SkyTileNeighbors) => void
}): NasaSkyTileLayerHandle | null {
  const meta = input.manifest.layers[input.layer]
  if (!meta) return null

  const coverZ = Math.max(NASA_SKY_COVER_Z, meta.minZ)
  const minDisplayZ = Math.min(meta.maxZ, Math.max(coverZ, MIN_DISPLAY_Z))
  const root = new THREE.Group()
  root.name = `nasaSkyTiles:${input.layer}`
  root.frustumCulled = false
  const loader = new EXRLoader()
  // EXR inflation can block input for over 100 ms per tile. Share one
  // decoder across the layer's bounded requests and transfer the pixel buffer.
  const pending = new Map<string, {
    done: (texture: THREE.DataTexture) => void
    fail: (error: unknown) => void
  }>()
  let decoder: Worker | null = null
  if (typeof Worker !== 'undefined') {
    try {
      decoder = new Worker(new URL('./skyTile.worker.ts', import.meta.url), { type: 'module' })
      decoder.onmessage = ({ data }: MessageEvent<SkyTileResult>) => {
        const job = pending.get(data.url)
        if (!job) return
        pending.delete(data.url)
        if ('error' in data) return job.fail(data.error)
        const tile = data.tile
        job.done(new THREE.DataTexture(tile.data, tile.width, tile.height, tile.format, tile.type))
      }
      decoder.onerror = () => {
        decoder?.terminate()
        decoder = null
        for (const [url, job] of pending) loader.load(url, job.done, undefined, job.fail)
        pending.clear()
      }
    } catch {
      // The original loader also works when module workers are restricted.
      decoder = null
    }
  }
  const loadTile = (
    path: string,
    done: (texture: THREE.DataTexture) => void,
    fail: (error: unknown) => void,
  ) => {
    if (!decoder) return loader.load(path, done, undefined, fail)
    const url = new URL(path, document.baseURI).href
    pending.set(url, { done, fail })
    decoder.postMessage(url)
  }
  const residents = new Map<TileKey, ResidentTile>()
  const inflight = new Map<TileKey, true>()
  const queue: QueuedTile[] = []
  let opacity = 1
  let disposed = false
  // EXRLoader produces RGBA16F (8 MiB per 1024² tile). Include the
  // permanent cover in the resident limit. Bound concurrent decodes too.
  const tileSize = meta.tileSize || input.manifest.tileSize || 1024
  const maxInflight = input.mobile ? 2 : 4
  const maxSlots = Math.floor((input.mobile ? 128 : 256) * 1024 ** 2 / (8 * tileSize ** 2))
  let capacity = maxSlots
  const caps = input.polarCaps
  const capSize = input.mobile ? 1536 : 2048
  const capSlots = Math.ceil((capSize / tileSize) ** 2)
  let lastPole = 0
  const cover = allTilesAtZoom(coverZ)
  const wanted = new Set<TileKey>()
  let targetZ = coverZ
  let frame = 0
  const orientation = new THREE.Quaternion()
  const forward = new THREE.Vector3()
  const previous = new THREE.Quaternion()
  const world = new THREE.Quaternion()
  let lastFov = 0
  let lastAspect = 0
  let lastStereo = false
  let lastRequestedZoom = -1
  const failures = new Map<TileKey, number>()
  let retryAfter = Infinity

  const pathFor = (z: number, x: number, y: number): string => {
    const base = input.manifest.pathTemplate
      .replace('{layer}', input.layer)
      .replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y))
    return input.cacheTag
      ? `${base}${base.includes('?') ? '&' : '?'}v=${encodeURIComponent(input.cacheTag)}`
      : base
  }

  const release = (tile: ResidentTile, keepStorage = false) => {
    root.remove(tile.mesh)
    tile.mesh.geometry.dispose()
    tile.material.dispose()
    if (!keepStorage) tile.texture.dispose()
  }

  // Follow longitude across RA zero and fall back to the resident parent.
  function linkNeighbor(tile: ResidentTile, side: -1 | 1) {
    const { cols } = gridForZ(tile.z)
    const x = (tile.x + side + cols) % cols
    const { uMwLeft, uMwRight, uMwLeftUv, uMwRightUv } = tile.neighbors
    const map = side < 0 ? uMwLeft : uMwRight
    const uv = side < 0 ? uMwLeftUv : uMwRightUv
    for (let z = tile.z; z >= coverZ; z--) {
      const shift = tile.z - z
      const neighbor = residents.get(tileKey(z, x >> shift, tile.y >> shift))
      if (!neighbor) continue
      const scale = 2 ** shift
      map.value = neighbor.texture
      // Tile rows run north to south, texture V runs south to north.
      uv.value.set(x % scale, scale - 1 - tile.y % scale, 1 / scale)
      return
    }
    // While the cover loads, hold the edge rather than wrapping this tile.
    map.value = tile.texture
    uv.value.set(0, 0, 0)
  }

  // A loaded tile owns its rectangle immediately. Cut that rectangle out
  // of every coarser mesh, so transparent layers never overlap. All LODs
  // share edge vertices (same angular step), even across the RA seam.
  const refreshVisibility = () => {
    const active = [...residents.values()].filter(tile => tile.z <= targetZ)
    for (const tile of residents.values()) {
      linkNeighbor(tile, -1)
      linkNeighbor(tile, 1)
      if (tile.z > targetZ) {
        tile.mesh.visible = false
        continue
      }
      const children = active.filter(child => {
        const shift = child.z - tile.z
        return shift > 0 && (child.x >> shift) === tile.x && (child.y >> shift) === tile.y
      })
      const mask = children.map(child => child.key).join(',')
      const geometry = tile.mesh.geometry
      if (mask !== tile.mask) {
        tile.mask = mask
        updateTileCutouts(tile, children)
      }
      tile.mesh.visible = geometry.drawRange.count !== 0
    }
  }

  const evictOldest = () => {
    let victim: ResidentTile | undefined
    for (const tile of residents.values()) {
      if (wanted.has(tile.key) || tile.z === coverZ) continue
      if (!victim || tile.lastWantedFrame < victim.lastWantedFrame) victim = tile
    }
    if (!victim) return null
    residents.delete(victim.key)
    return victim
  }

  const takeSlot = (incoming: THREE.DataTexture) => {
    if (residents.size < capacity) return incoming
    const victim = evictOldest()
    if (!victim) return null
    // Keep the Three.js Source and its immutable GPU allocation. Neighbors
    // are relinked synchronously by refreshVisibility before the next draw.
    const slot = victim.texture
    const compatible = slot.image.width === incoming.image.width &&
      slot.image.height === incoming.image.height && slot.type === incoming.type &&
      slot.format === incoming.format && slot.internalFormat === incoming.internalFormat &&
      slot.flipY === incoming.flipY
    release(victim, compatible)
    if (!compatible) return incoming
    slot.image = incoming.image
    incoming.dispose()
    return slot
  }

  const pumpQueue = () => {
    while (inflight.size < maxInflight && queue.length > 0) {
      const next = queue.shift()!
      if (residents.has(next.key) || inflight.has(next.key)) continue
      inflight.set(next.key, true)
      const path = next.pole
        ? '/sky/tiles/milkyway/' + next.key + '.exr?v=' + (input.mobile ? 2 : 1)
        : pathFor(next.z, next.x, next.y)
      loadTile(
        path,
        (incoming) => {
          inflight.delete(next.key)
          if (next.pole && caps) {
            if (!disposed && wanted.has(next.key)) {
              configureTileTexture(incoming)
              caps.uMwCap.value?.dispose()
              caps.uMwCap.value = incoming
              caps.uMwPole.value = next.pole
              requestRender()
            } else incoming.dispose()
            pumpQueue()
            return
          }
          const texture = !disposed && root.visible && wanted.has(next.key)
            ? takeSlot(incoming) : null
          if (!texture) {
            incoming.dispose()
            pumpQueue()
            return
          }
          configureTileTexture(texture)
          const material = new THREE.MeshBasicMaterial({
            map: texture,
            side: THREE.BackSide,
            transparent: input.transparent ?? true,
            opacity,
            depthTest: input.depthTest ?? true,
            depthWrite: false,
            fog: false,
            blending: input.blending,
            toneMapped: false,
          })
          const neighbors = tileNeighbors(next.z, tileSize, texture)
          input.configureMaterial?.(material, neighbors)
          const mesh = createTileMesh({
            radius: input.radius,
            z: next.z,
            imageX: next.x,
            y: next.y,
            tileSize,
            material,
          })
          mesh.name = `tile:${next.key}`
          mesh.renderOrder = skyTileRenderOrder(input.renderOrder, next.z, meta.maxZ)
          root.add(mesh)
          residents.set(next.key, {
            key: next.key,
            z: next.z,
            x: next.x,
            y: next.y,
            mesh,
            neighbors,
            material,
            texture,
            mask: '',
            lastWantedFrame: frame,
          })
          refreshVisibility()
          requestRender()
          pumpQueue()
        },
        (err) => {
          inflight.delete(next.key)
          if (disposed) return
          const retryAt = performance.now() + 5000
          failures.set(next.key, retryAt)
          if (next.pole) lastFov = 0 // Fetch the ordinary atlas on the next frame.
          requestRender()
          retryAfter = Math.min(retryAfter, retryAt)
          console.warn(
            '[nasaSkyTiles] EXR load failed',
            path,
            err,
          )
          pumpQueue()
        },
      )
    }
  }

  return {
    root,
    status: () => {
      for (const key of failures.keys()) if (wanted.has(key)) return 'missing'
      return queue.length || inflight.size ? 'loading' : 'ready'
    },
    setOpacity: (next) => {
      if (opacity === next) return
      opacity = next
      for (const tile of residents.values()) {
        tile.material.opacity = next
      }
    },
    setVisible: (visible) => {
      root.visible = visible
      if (!visible) {
        queue.length = 0
        lastFov = 0
      }
    },
    update: (camera, heightPx = 1080, arcRad = 0) => {
      if (disposed || !root.visible) return
      const stereo = camera.userData.stageProjection === 'stereographic'
      const fov = Math.max(0.01, stereo ? camera.userData.stageVfovDeg : camera.getEffectiveFOV())
      // The exposure shader can read one adjacent tile on each side.
      // Keep each half of a multi-hour arc within that angular width.
      const arcZoom = arcRad > 0 ? Math.floor(Math.log2(2 * Math.PI / arcRad)) : meta.maxZ
      const requestedZoom = Math.min(Math.max(coverZ, arcZoom),
        chooseTileZoom(fov, heightPx, meta.maxZ, minDisplayZ, tileSize))
      camera.getWorldQuaternion(world)
      root.getWorldQuaternion(orientation).invert().multiply(world)
      const axisY = forward.set(0,0,-1).applyQuaternion(orientation).y
      const halfDiagonal = Math.hypot(1, camera.aspect) * fov / 2
      const distance = Math.acos(Math.min(1, Math.abs(axisY))) / DEG
      const pole = caps && requestedZoom >= 3 && arcRad <= 0 && distance < Math.min(18, 11.25+halfDiagonal)
        ? Math.sign(axisY) : 0
      const now = performance.now()
      if (lastFov === fov && lastAspect === camera.aspect && lastStereo === stereo &&
          requestedZoom === lastRequestedZoom && pole === lastPole && now < retryAfter &&
          Math.abs(previous.dot(orientation)) > Math.cos(fov * DEG * 0.002)) return
      previous.copy(orientation)
      lastFov = fov
      lastAspect = camera.aspect
      lastStereo = stereo
      lastRequestedZoom = requestedZoom
      lastPole = pole
      // Charge the active disk against the tile budget by pixel count.
      capacity = maxSlots - (pole ? capSlots : 0)
      if (caps && caps.uMwPole.value !== pole) {
        caps.uMwCap.value?.dispose()
        caps.uMwCap.value = null
        caps.uMwPole.value = 0
      }
      retryAfter = Infinity
      frame++
      // Avoid isolated Z0 wedges or whole Z0 rings at the capacity limit.
      // Find the finest complete level instead of truncating the request list.
      const capKey = (pole > 0 ? 'north' : 'south') + (input.mobile ? '-mobile' : '')
      // Inside the opaque part of the disk no surrounding detail is sampled.
      // Keep the permanent cover for startup and retry with regular tiles on failure.
      const capOnly = pole && distance+halfDiagonal < 7.5 && !failures.has(capKey)
      let zoom = capOnly ? coverZ : requestedZoom
      let visible: QueuedTile[] = []
      while (zoom > coverZ) {
        visible = viewTiles(camera, orientation, zoom, fov, stereo)
        if (visible.length + cover.length <= capacity) break
        zoom--
      }
      const changedLevel = targetZ !== zoom
      targetZ = zoom
      queue.length = 0
      wanted.clear()
      const want = (spec: QueuedTile) => {
        if (wanted.has(spec.key)) return
        wanted.add(spec.key)
        const tile = residents.get(spec.key)
        if (tile) tile.lastWantedFrame = frame
        else if (!inflight.has(spec.key)) {
          const retryAt = failures.get(spec.key) ?? 0
          if (retryAt > now) retryAfter = Math.min(retryAfter, retryAt)
          else {
            failures.delete(spec.key)
            queue.push(spec)
          }
        }
      }
      // Both hemispheres fit in the first batch, including on mobile.
      // No need to sample the viewport twice for a two-tile cover.
      if (cover.length > maxInflight) {
        for (const spec of viewTiles(camera, orientation, coverZ, fov, stereo)) want(spec)
      }
      for (const { x, y } of cover) {
        want({ z: coverZ, x, y, key: tileKey(coverZ, x, y), priority: 3 })
      }
      if (pole && !caps?.uMwCap.value) {
        want({ pole, z:0, x:0, y:0, key:capKey, priority:0 })
      }
      if (zoom > coverZ) {
        for (const spec of visible) want(spec)
      }
      let evicted = false
      while (residents.size > capacity) {
        const victim = evictOldest()
        if (!victim) break
        release(victim)
        evicted = true
      }
      if (changedLevel || evicted) refreshVisibility()
      pumpQueue()
    },
    dispose: () => {
      disposed = true
      if (caps) {
        caps.uMwCap.value?.dispose()
        caps.uMwCap.value = null
        caps.uMwPole.value = 0
      }
      decoder?.terminate()
      pending.clear()
      queue.length = 0
      inflight.clear()
      for (const tile of residents.values()) release(tile)
      residents.clear()
    },
  }
}
