import * as THREE from 'three'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { chooseTileZoom, createNasaSkyTileLayer, type SkyTileNeighbors } from '../nasaSkyTiles'
import manifest from '../../public/sky/tiles/manifest.json'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function setup(mobile = false, useCaps = false, failCap = false) {
  const pending: (() => void)[] = []
  const caps = { uMwCap: {value: null as THREE.Texture | null}, uMwPole: {value: 0} }
  vi.spyOn(EXRLoader.prototype, 'load').mockImplementation((url, done, _progress, fail) => {
    const texture = new THREE.DataTexture()
    pending.push(() => {
      if (failCap && /north(-mobile)?\.exr/.test(url)) fail?.(new Error('unavailable'))
      else done?.(texture, {})
    })
    return texture
  })
  const links = new Map<THREE.Material, SkyTileNeighbors>()
  const layer = createNasaSkyTileLayer({
    polarCaps: useCaps ? caps : undefined,
    configureMaterial: (material, neighbors) => links.set(material, neighbors),
    layer: 'milkyway', manifest, mobile, radius: 100, renderOrder: 20,
    blending: THREE.NormalBlending,
  })!
  const camera = new THREE.PerspectiveCamera(20, 16 / 9)
  camera.userData.stageProjection = 'stereographic'
  camera.userData.stageVfovDeg = 20
  camera.lookAt(-1, 0, -0.002)
  const drain = () => {
    while (pending.length) pending.shift()!()
  }
  const meshes = layer.root.children as THREE.Mesh[]
  // Identical angular tessellation means refinement preserves triangle count.
  const indices = () => meshes.reduce((sum, { visible, geometry }) =>
    sum + (visible ? Math.min(geometry.drawRange.count, geometry.index!.count) : 0), 0)
  return { layer, camera, drain, pending, meshes, indices, links, caps }
}

describe('Milky Way texture streaming', () => {
  it('decodes desktop EXRs off-thread and retains four concurrent requests', () => {
    const urls: string[] = []
    const terminate = vi.fn()
    vi.stubGlobal('document', { baseURI: 'https://example.test/' })
    vi.stubGlobal('Worker', class {
      postMessage(url: string) { urls.push(url) }
      terminate = terminate
    })
    const { layer, camera, pending } = setup()
    layer.update(camera)
    expect(new Set(urls).size).toBe(4)
    expect(pending).toHaveLength(0)
    layer.dispose()
    expect(terminate).toHaveBeenCalledOnce()
  })

  it('decodes touch tiles off-thread and recovers pending requests if the worker fails', () => {
    const urls: string[] = []
    const terminate = vi.fn()
    let worker!: Worker
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    vi.stubGlobal('document', { baseURI: 'https://example.test/' })
    vi.stubGlobal('Worker', class {
      constructor() { worker = this as unknown as Worker }
      postMessage(url: string) { urls.push(url) }
      terminate = terminate
    })
    const { layer, camera, meshes, pending, drain } = setup(true)
    layer.update(camera)
    expect(urls).toHaveLength(2)
    expect(pending).toHaveLength(0)
    const tile = {
      data: new Uint16Array(4), width: 1, height: 1,
      format: THREE.RGBAFormat, type: THREE.HalfFloatType,
    }
    worker.onmessage!(new MessageEvent('message', { data: { url: urls[1], tile } }))
    const texture = (meshes[0].material as THREE.MeshBasicMaterial).map as THREE.DataTexture
    expect(texture.type).toBe(THREE.HalfFloatType)
    expect(texture.image.data).toBe(tile.data)
    worker.onerror!({} as ErrorEvent)
    expect(pending).toHaveLength(2)
    drain()
    expect(meshes).toHaveLength(6)
    layer.dispose()
    expect(terminate).toHaveBeenCalledOnce()
  })

  it('scales with drawing buffer height and clamps to available levels', () => {
    expect(chooseTileZoom(150, 720, 4)).toBe(1)
    expect(chooseTileZoom(45, 1080, 4)).toBe(2)
    expect(chooseTileZoom(45, 2160, 4)).toBe(3)
    expect(chooseTileZoom(5, 1080, 4)).toBe(4)
  })

  it('pins only Z0 and loads visible Z1 tiles even at wide angles', () => {
    const { layer, camera, meshes, pending, drain, links } = setup(true)
    camera.userData.stageVfovDeg = 90
    layer.update(camera)
    expect(pending).toHaveLength(2)
    drain()
    expect(meshes.slice(0, 2).map(m => m.name)).toEqual(['tile:0/0/0', 'tile:0/1/0'])
    expect(meshes.slice(2).map(m => m.name).sort()).toEqual([
      'tile:1/0/0', 'tile:1/0/1', 'tile:1/3/0', 'tile:1/3/1',
    ])
    const material = (name:string) => meshes.find(m => m.name === name)!.material as THREE.MeshBasicMaterial
    const edge = links.get(material('tile:1/0/0'))!
    expect(edge.uMwLeft.value).toBe(material('tile:1/3/0').map)
    expect(edge.uMwLeftUv.value.toArray()).toEqual([0,0,1])
    expect(edge.uMwRight.value).toBe(material('tile:0/0/0').map)
    expect(edge.uMwRightUv.value.toArray()).toEqual([1,1,0.5])
    layer.dispose()
  })

  it('refines both sides of RA zero independently without stacking or dropping triangles', () => {
    const { layer, camera, pending, meshes, indices, drain } = setup()
    layer.update(camera)
    for (let i = 0; i < 2; i++) pending.shift()!()
    const base = indices()
    expect(base).toBeGreaterThan(0)
    while (pending.length) {
      pending.pop()!()
      expect(indices()).toBe(base)
    }
    expect(meshes.slice(2).map(m => m.name).sort()).toEqual([
      'tile:3/0/3', 'tile:3/0/4', 'tile:3/15/3', 'tile:3/15/4',
    ])
    for (const fov of [5, 45, 150]) {
      camera.userData.stageVfovDeg = fov
      layer.update(camera)
      drain()
      expect(indices()).toBe(base)
    }
    layer.dispose()
  })

  it.each([true, false])('uses one disk for a close-up and releases it on pole change (mobile %s)', mobile => {
    const {layer, camera, drain, meshes, caps} = setup(mobile, true)
    camera.userData.stageVfovDeg = 5
    camera.lookAt(1,100,0)
    layer.update(camera)
    drain()
    expect(meshes).toHaveLength(2)
    expect(caps.uMwPole.value).toBe(1)
    const release = vi.spyOn(caps.uMwCap.value!, 'dispose')
    camera.lookAt(1,-100,0)
    layer.update(camera)
    drain()
    expect(release).toHaveBeenCalledOnce()
    expect(caps.uMwPole.value).toBe(-1)
    layer.update(camera, 1080, 0.1)
    drain()
    expect(caps.uMwCap.value).toBeNull()
    expect(meshes.length).toBe(mobile ? 10 : 18)
    layer.dispose()
  })

  it('fills a complete polar ring when a disk fails to load', () => {
    vi.spyOn(console,'warn').mockImplementation(() => {})
    const {layer, camera, drain, meshes, caps} = setup(true, true, true)
    camera.userData.stageVfovDeg = 5
    camera.lookAt(1,100,0)
    layer.update(camera)
    drain()
    layer.update(camera)
    drain()
    expect(caps.uMwCap.value).toBeNull()
    expect(meshes.slice(2).map(m => m.name).sort()).toEqual(
      Array.from({length:8},(_,x) => 'tile:2/'+x+'/0'))
    layer.dispose()
  })

  it('bounds mobile residency at the poles and when panning', () => {
    const { layer, camera, meshes, drain, indices } = setup(true)
    const slots = new Map<THREE.Texture, unknown>()
    camera.userData.stageVfovDeg = 5
    for (const y of [0, 100, -100, 1, -1]) {
      camera.lookAt(1, y, 0)
      layer.update(camera)
      drain()
      expect(meshes.length).toBeLessThanOrEqual(16)
      for (const mesh of meshes) {
        const map = (mesh.material as THREE.MeshBasicMaterial).map!
        if (!slots.has(map)) slots.set(map, map.image)
      }
      expect(indices()).toBe(512 * 255 * 6)
    }
    expect(slots.size).toBeLessThanOrEqual(16)
    expect([...slots].some(([map, image]) => map.image !== image && map.version > 1)).toBe(true)
    const releases = [...slots.keys()].map(map => vi.spyOn(map, 'dispose'))
    layer.dispose()
    for (const release of releases) expect(release).toHaveBeenCalledTimes(1)
  })

  it('stops queued work when hidden and recovers when shown again', () => {
    const { layer, camera, meshes, drain } = setup()
    layer.update(camera)
    layer.setVisible(false)
    drain()
    expect(meshes).toHaveLength(0)
    layer.setVisible(true)
    layer.update(camera)
    drain()
    expect(meshes).toHaveLength(6)
    layer.dispose()
    expect(meshes).toHaveLength(0)
  })
})
