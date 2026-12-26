import * as T from 'three'
import { createAstroSkyDome, updateAstroSkyDome, renderImmersiveLightPollution,
  setLightPollutionProfile, sunDirectionFromAltAz } from '../src/skyDome'
import { createNightSky } from '../src/nightSky'
import { createSkyBodies } from '../src/skyBodies'
import { createMeteorLayer } from '../src/meteorLayer'
import { createLocalHaloPass } from '../src/lightPollution/localHalo/localHaloPass'
import { DEFAULT_VIEWFINDER_WEATHER } from '../src/viewfinderWeather'
import { applyStageProjection, setStageProjection, STAGE_PROJECTIONS } from '../src/stelProjector'

// Run in Vite with the real shaders, catalogues, EXR workers and lunar textures.
export async function measureSky(mobile) {
  const [width, height] = mobile ? [300, 480] : [480, 300]
  const renderer = new T.WebGLRenderer({ logarithmicDepthBuffer: true })
  renderer.setSize(width, height)
  const gl = renderer.getContext()
  const camera = new T.PerspectiveCamera(70, width / height, 1, 1e6)
  const scene = new T.Scene()
  const sky = createAstroSkyDome(renderer)
  scene.add(sky.mesh, sky.zodiacalMesh)
  const pixels = {}
  function draw(overlay) {
    renderer.render(scene, camera)
    renderImmersiveLightPollution(sky, renderer, camera)
    overlay?.()
    const rgb = new Uint8Array(width * height * 4)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgb)
    return rgb
  }
  // Ignore rounding noise. Count brighter pixels so a blank frame cannot pass.
  function compare(name, on, off, channel) {
    let count = 0
    for (let i = 0; i < on.length; i += 4) {
      const gain = channel === undefined
        ? Math.max(on[i] - off[i], on[i+1] - off[i+1], on[i+2] - off[i+2])
        : on[i+channel] - off[i+channel]
      if (gain >= 4) count++
    }
    pixels[name] = count
  }
  const base = { sunAltitudeDeg: -25, sunDirection: sunDirectionFromAltAz(-25, 0),
    eyeElevationMslM: 0, eclipticPole: new T.Vector3(1, 0, 0) }
  function dome(options = {}) {
    updateAstroSkyDome(sky, { ...base, ...options })
    return draw()
  }
  camera.rotation.x = .35
  setLightPollutionProfile(sky, [1, .2, 0, .2])
  for (const { id } of STAGE_PROJECTIONS) {
    setStageProjection(id)
    applyStageProjection(camera, 70)
    const dark = dome()
    const layers = {
      day: { sunAltitudeDeg: 35, sunDirection: sunDirectionFromAltAz(35, 0) },
      twilight: { sunAltitudeDeg: -5, sunDirection: sunDirectionFromAltAz(-5, 0) },
      green: { airglowGreen: 1 },
      red: { airglowRed: 1 },
      zodiacal: { zodiacalAmount: 1 },
      cities: { lightPollutionAmount: 1, lightPollutionPeakIntensity: 1 },
      moonlight: { moonStrength: 1, moonDirection: sunDirectionFromAltAz(20, 0) },
    }
    for (const [name, settings] of Object.entries(layers)) {
      compare(id + '/' + name, dome(settings), dark, { green: 1, red: 0 }[name])
    }
  }

  setStageProjection('stereographic')
  applyStageProjection(camera, 80)
  const clear = dome()
  const volume = createLocalHaloPass()
  const weather = { ...DEFAULT_VIEWFINDER_WEATHER, enabled: true }
  const terrain = { verticalExaggeration: 1, baseElevationM: 0 }
  const tuning = { enabled: false, night: 1, intensity: 0, haze: .45, heightKm: 1.4,
    tempK: 2800, groundView: false, groundAlpha: 0 }
  const clouds = { weather, skyLight: new T.Color(.1, .1, .2), skyLp: .6,
    sunDirection: base.sunDirection, moonDirection: sunDirectionFromAltAz(30, 0),
    moonStrength: 0, cloudTimeSec: 0, dayFactor: 0 }
  volume.begin(renderer)
  compare('clouds', draw(() => volume.end(renderer, camera, terrain, tuning, clouds)), clear)
  volume.dispose()
  const site = { lat: 45, lon: 6, elevationM: 0, camera }
  let milkyStatus
  const night = createNightSky({ mobile, onMilkyStatus: status => { milkyStatus = status } })
  night.vectors.starProfile.value = sky.lightPollutionProfile
  scene.add(night.root)
  const update = options => night.update({ ...site, utcMs: Date.UTC(2026, 11, 11),
    sunAltitudeDeg: -25, drawingHeight: height, viewSize: { width, height },
    showMilkyWay: false, ...options })
  update({})
  const stars = draw()
  night.vectors.setStarsVisible(false)
  const starless = draw()
  compare('stars', stars, starless)
  update({ nakedEye: true })
  compare('eyeStars', draw(), starless)
  for (const flag of ['showConstellations', 'showCelestialGrid', 'showAzimuthGrid']) {
    update({ [flag]: true })
    compare(flag, draw(), stars)
  }
  update({ starGlow: 1 })
  const halo = draw()
  update({ starGlow: 0 })
  compare('halo', halo, draw())
  update({ photoCapture: true, starTrailArcRad: .04 })
  const trails = draw()
  night.vectors.trails.visible = false
  compare('trails', trails, draw())
  async function waitFor(name, ready) {
    const deadline = performance.now() + 30000
    while (!ready()) {
      if (performance.now() > deadline) throw new Error('Chargement du ciel : ' + name)
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }
  for (const nakedEye of [false, true]) {
    const name = nakedEye ? 'milkyway-eye' : 'milkyway'
    update({ nakedEye })
    const off = draw()
    await waitFor(name, () => {
      update({ nakedEye, showMilkyWay: true })
      if (milkyStatus === 'missing') throw new Error('Tuiles manquantes : ' + name)
      return milkyStatus === 'ready'
    })
    compare(name, draw(), off)
  }
  scene.remove(night.root)
  night.dispose()

  const host = document.createElement('div')
  host.style.cssText = 'width:' + width + 'px;height:' + height + 'px'
  document.body.append(host)
  const meteors = createMeteorLayer(host, () => {})
  meteors.set({ name: 'Perséides', density: 3, speed: 59, altitudeDeg: 20, azimuthDeg: 0, rate: 100 })
  compare('meteors', draw(() => meteors.render(renderer, camera, 80)), draw())
  meteors.dispose()
  host.remove()

  const bodies = createSkyBodies()
  scene.add(bodies.root)
  for (const [name, hour, path] of [['immersiveSunDisc', 12, 0], ['immersiveMoonGlobe', 0, 1]]) {
    const input = { ...site, utcMs: Date.UTC(2026, 11, 24, hour), showTrajectories: false }
    await waitFor(name, () => {
      bodies.update(input)
      return bodies.root.getObjectByName(name)?.visible
    })
    const body = bodies.root.getObjectByName(name)
    camera.lookAt(body.position)
    applyStageProjection(camera, 8)
    bodies.update(input)
    const on = draw()
    body.visible = false
    compare(name, on, draw())
    applyStageProjection(camera, 65)
    bodies.update(input)
    bodies.update({ ...input, showTrajectories: true })
    const withPath = draw()
    bodies.paths[path].visible = false
    compare(name + '/path', withPath, draw())
  }
  bodies.dispose()
  sky.geometry.dispose()
  sky.material.dispose()
  sky.lightPollutionMaterial.dispose()
  sky.zodiacalMaterial.dispose()
  sky.lightPollutionProfile.dispose()
  renderer.dispose()
  return pixels
}
