import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { createWaterDamage } from '../waterDamage'

function setup() {
  const gl = {
    drawingBufferWidth: 854, drawingBufferHeight: 1656,
    QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2,
    createQuery: () => ({}), deleteQuery: vi.fn(),
    beginQuery: vi.fn(), endQuery: vi.fn(), getQueryParameter: vi.fn(),
  }
  const renderer = {
    getContext: () => gl, autoClear: true, render: vi.fn(),
    state: { scissor: vi.fn(), setScissorTest: vi.fn() },
  }
  const damage = createWaterDamage(renderer as unknown as THREE.WebGLRenderer)
  const camera = new THREE.PerspectiveCamera()
  const region = (time = 0) => damage.region(camera, time, 250)
  expect(region()).toBeNull()
  damage.probe()
  return { gl, renderer, damage, camera, region }
}

describe('idle water scissor', () => {
  it('never waits for the GPU and rejects a single covered sample', () => {
    const { gl, region, renderer, damage } = setup()
    gl.getQueryParameter.mockReturnValueOnce(false)
    expect(region(50)).toBeNull()
    expect(gl.getQueryParameter).toHaveBeenCalledTimes(1)
    gl.getQueryParameter.mockReturnValue(true)
    expect(region(100)).toBeNull()
    damage.probe()
    expect(renderer.render).toHaveBeenCalledTimes(1)
    expect(renderer.autoClear).toBe(true)
    expect(renderer.state.setScissorTest).toHaveBeenLastCalledWith(false)
    damage.dispose()
    expect(gl.deleteQuery).toHaveBeenCalledTimes(1)
  })
  it.each([[0, true], [1, false], [null, false]])('handles query result %s conservatively', (value, clipped) => {
    const { gl, region, damage } = setup()
    gl.getQueryParameter.mockReturnValueOnce(true).mockReturnValueOnce(value)
    expect(!!region(40)).toBe(clipped)
    damage.dispose()
  })
  it('keeps the airglow cadence and invalidates on pan, pinch or resize', () => {
    const { gl, camera, region, damage } = setup()
    gl.getQueryParameter.mockImplementation((_, key) => key === gl.QUERY_RESULT_AVAILABLE)
    expect(region(40)?.toArray()).toEqual([0, 0, 854, 663])
    expect(region(250)).toBeNull()
    expect(region(300)).not.toBeNull()
    camera.rotation.y += 0.1
    expect(region(320)).toBeNull()
    damage.probe()
    expect(region(360)).not.toBeNull()
    camera.fov += 1
    camera.updateProjectionMatrix()
    expect(region(380)).toBeNull()
    damage.probe()
    gl.drawingBufferHeight = 828
    expect(region(400)).toBeNull()
    expect(gl.deleteQuery).toHaveBeenCalledTimes(3)
    damage.dispose()
  })
})
