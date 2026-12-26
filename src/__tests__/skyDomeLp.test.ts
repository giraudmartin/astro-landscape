import { describe, expect, it, vi } from 'vitest'
import { FloatType, Group, NearestFilter, PerspectiveCamera, Scene, type WebGLRenderer, WebGLRenderTarget } from 'three'
import {
  createAstroSkyDome,
  renderImmersiveLightPollution,
  estimateImmersiveLpGlow01,
  invertStereographicSt,
  LP_IMMERSIVE_GLOW_GAIN,
  LP_PROFILE_TEX_WIDTH,
  setLightPollutionProfile,
  sunDirectionFromAltAz,
  updateAstroSkyDome,
} from '../skyDome'

function disposeSky(sky: ReturnType<typeof createAstroSkyDome>): void {
  if (sky.lightPollutionMesh.geometry !== sky.geometry) {
    sky.lightPollutionMesh.geometry.dispose()
  }
  sky.lightPollutionMaterial.dispose()
  sky.zodiacalMaterial.dispose()
  sky.material.dispose()
  sky.geometry.dispose()
  sky.lightPollutionProfile.dispose()
}

describe('invertStereographicSt', () => {
  it('maps screen center (st=0) to look-axis −Z', () => {
    const [x, y, z] = invertStereographicSt(0, 0)
    expect(x).toBeCloseTo(0, 5)
    expect(y).toBeCloseTo(0, 5)
    expect(z).toBeCloseTo(-1, 5)
  })

  it('round-trips a forward Stellarium map', () => {
    const nx = 0.4
    const ny = -0.2
    const nz = -0.894427
    const h = 0.5 * (1 - nz)
    const [rx, ry, rz] = invertStereographicSt(nx / h, ny / h)
    expect(rx).toBeCloseTo(nx, 4)
    expect(ry).toBeCloseTo(ny, 4)
    expect(rz).toBeCloseTo(nz, 4)
  })
})

describe('atmosphere lattice cache', () => {
  it('switches back to the full shader at draw time for changed lighting and long exposures', () => {
    const renderer = {
      extensions: { has: () => true },
      getRenderTarget: () => null, setRenderTarget: vi.fn(), render: vi.fn(),
    } as unknown as WebGLRenderer
    const sky = createAstroSkyDome(renderer)
    const mat = sky.material
    const draw = () => {
      mat.onBeforeRender(renderer, new Scene(), new PerspectiveCamera(), sky.geometry, sky.mesh, new Group())
      return mat.defines.DARK_GREEN_SKY
    }
    updateAstroSkyDome(sky, {
      sunAltitudeDeg: -21, sunDirection: sunDirectionFromAltAz(-21, 0),
      eyeElevationMslM: 450, airglowGreen: 0.02,
    })
    expect(draw()).toBe(1)
    const version = mat.version
    expect(draw()).toBe(1)
    expect(mat.version).toBe(version)
    for (const [key, value] of Object.entries({
      uSunAltitude: -18, uMoonStrength: 0.01, uSolarLight: 0.8,
      uAirglowRed: 0.001, uAirglowExposure: 31, uEyeElevM: 10001,
      uAirglowTime: -7201, uAtmosphere: 0,
    })) {
      const uniform = mat.uniforms[key]!
      const previous = uniform.value
      uniform.value = value
      expect(draw(), key).toBeUndefined()
      uniform.value = previous
      expect(draw()).toBe(1)
    }
    disposeSky(sky)
  })

  it('keeps the original procedural path when float rendering is unavailable', () => {
    const renderer = { extensions: { has: () => false } } as unknown as WebGLRenderer
    const sky = createAstroSkyDome(renderer)
    expect(sky.material.defines.AG_CACHE).toBeUndefined()
    expect(sky.material.uniforms.uAgCache.value).toBeNull()
    disposeSky(sky)
  })

  it('bakes once, restores the previous target and releases the cache with the sky', () => {
    const previous = new WebGLRenderTarget(1, 1)
    const setRenderTarget = vi.fn<(target: WebGLRenderTarget) => void>()
    const render = vi.fn()
    const renderer = {
      extensions: { has: (name: string) => name === 'EXT_color_buffer_float' },
      getRenderTarget: () => previous, setRenderTarget, render,
    } as unknown as WebGLRenderer
    const sky = createAstroSkyDome(renderer)
    const target = setRenderTarget.mock.calls[0]![0]
    const dispose = vi.spyOn(target, 'dispose')
    expect(target.texture.type).toBe(FloatType)
    expect(target.texture.magFilter).toBe(NearestFilter)
    expect(sky.material.uniforms.uAgCache.value).toBe(target.texture)
    expect(setRenderTarget).toHaveBeenLastCalledWith(previous)
    for (const t of [0, 900, 150000]) {
      updateAstroSkyDome(sky, { sunAltitudeDeg: -25, sunDirection: sunDirectionFromAltAz(-25, 0),
        eyeElevationMslM: 450, airglowGreen: 0.02, airglowTimeSec: t })
      expect(sky.material.uniforms.uAirglowTime.value).toBe(t)
    }
    expect(render).toHaveBeenCalledOnce()
    disposeSky(sky)
    expect(dispose).toHaveBeenCalledOnce()
    previous.dispose()
  })
})

describe('LP shader wiring — post-frame fullscreen overlay', () => {
  it('packs four offset samples without moving the original profile across north', () => {
    const sky = createAstroSkyDome()
    const n = LP_PROFILE_TEX_WIDTH
    for (const peak of [0, 39, n - 1]) {
      const profile = new Float32Array(n)
      profile[peak] = 1
      setLightPollutionProfile(sky, profile)
      const data = sky.lightPollutionProfile.image.data as Uint8Array
      for (let i = 0; i < n; i++) {
        const red = (x: number) => data[((x + n) % n) * 4]
        expect(data[i * 4 + 1]).toBe(red(i - 3))
        expect(data[i * 4 + 2]).toBe(red(i + 3))
        expect(data[i * 4 + 3]).toBe(red(i - 6))
      }
    }
    disposeSky(sky)
  })

  it('dims artificial glow only at night in naked-eye mode and restores the slider', () => {
    const sky = createAstroSkyDome()
    const amount = (sunAltitudeDeg: number, nakedEye: boolean) => {
      updateAstroSkyDome(sky, {
        sunAltitudeDeg,
        sunDirection: sunDirectionFromAltAz(sunAltitudeDeg, 0),
        eyeElevationMslM: 0,
        lightPollutionAmount: 0.75,
        nakedEye,
      })
      return sky.lightPollutionMaterial.uniforms.uLightPollution.value
    }
    expect(amount(20, true)).toBeCloseTo(0.75)
    expect(amount(-18, true)).toBeCloseTo(0.3)
    expect(amount(-18, false)).toBeCloseTo(0.75)
    disposeSky(sky)
  })

  it('covers the viewport with one shared triangle and keeps terrain depth intact', () => {
    const sky = createAstroSkyDome()
    expect(Array.from(sky.geometry.getAttribute('position').array)).toEqual([
      -1, -1, 0, 3, -1, 0, -1, 3, 0,
    ])
    for (const mesh of [sky.mesh, sky.zodiacalMesh, sky.lightPollutionMesh]) {
      expect(mesh.geometry).toBe(sky.geometry)
      expect(mesh.frustumCulled).toBe(false)
    }
    for (const mat of [sky.material, sky.zodiacalMaterial, sky.lightPollutionMaterial]) {
      expect(mat.fragmentShader).toContain('skyRay()')
      expect(mat.fragmentShader).not.toContain('gl_FragDepth')
      expect(mat.depthTest).toBe(true)
      expect(mat.depthWrite).toBe(false)
    }
    expect(sky.lightPollutionMaterial.defines.LP_OVERLAY).toBe(1)
    expect(sky._lpOverlay.scene.children).toContain(sky.lightPollutionMesh)
    disposeSky(sky)
  })

  it('skips empty overlays and draws moonlight with the original camera', () => {
    const sky = createAstroSkyDome()
    const camera = new PerspectiveCamera()
    const renderer = { autoClear: true, render: vi.fn() }
    const draw = () => renderImmersiveLightPollution(sky, renderer as unknown as WebGLRenderer, camera)
    const u = sky.lightPollutionMaterial.uniforms
    u.uLightPollution.value = 1
    draw()
    expect(renderer.render).not.toHaveBeenCalled()
    u.uMoonStrength.value = 0.8
    draw()
    expect(renderer.render).toHaveBeenCalledWith(sky._lpOverlay.scene, camera)
    expect(renderer.autoClear).toBe(true)
    u.uSunAltitude.value = 20
    u.uLpIntensity.value = 1
    draw()
    expect(renderer.render).toHaveBeenCalledTimes(1)
    disposeSky(sky)
  })
})

describe('setLightPollutionProfile', () => {
  it('keeps a directional mound (peak visible, not a wash)', () => {
    expect(LP_PROFILE_TEX_WIDTH).toBe(128)
    const sky = createAstroSkyDome()
    const spike = new Float32Array(64)
    spike[0] = 1
    spike[1] = 0.55
    spike[63] = 0.55
    setLightPollutionProfile(sky, spike, 0.08)
    const data = sky.lightPollutionProfile.image.data as Uint8Array
    expect(data.length).toBe(128 * 4)
    expect(data[0]!).toBeGreaterThan(200)
    expect(data[64 * 4]!).toBeLessThan(60)
    expect(data[0]! - data[64 * 4]!).toBeGreaterThan(100)
    disposeSky(sky)
  })
})

describe('estimateImmersiveLpGlow01 (must stay visible)', () => {
  it('produces clear sodium signal toward a Mer-scale city on the horizon', () => {
    expect(LP_IMMERSIVE_GLOW_GAIN).toBeGreaterThan(1.5)
    const towardCity = estimateImmersiveLpGlow01({
      amount: 1,
      bortle01: 0.375,
      peak01: 0.35,
      mean01: 0.12,
      city01: 1,
      elevN: 0.05,
      sunAltDeg: -20,
    })
    const zenith = estimateImmersiveLpGlow01({
      amount: 1,
      bortle01: 0.375,
      peak01: 0.35,
      mean01: 0.12,
      city01: 1,
      elevN: 0.95,
      sunAltDeg: -20,
    })
    expect(towardCity).toBeGreaterThan(0.15)
    expect(towardCity).toBeLessThan(1.2)
    expect(towardCity).toBeGreaterThan(zenith * 3)
  })

  it('stays off in daylight', () => {
    expect(
      estimateImmersiveLpGlow01({
        amount: 1,
        bortle01: 1,
        peak01: 1,
        mean01: 0.5,
        city01: 1,
        elevN: 0.05,
        sunAltDeg: 10,
      }),
    ).toBe(0)
  })
})
