import * as THREE from 'three'

export type RailView = { camera: THREE.PerspectiveCamera; rig: THREE.Group; heightOffset: number }
export type RailScene = {
  setTripodHeight: (meters: number) => void
  ground: (east: number, north: number) => number
  render: (view: RailView, output: HTMLCanvasElement) => void
}

// Local space is centred on the start of the rail, in metres (north = -Z).
export function createRailRig(canvas: HTMLCanvasElement) {
  const root = new THREE.Group()
  const tokens = getComputedStyle(canvas)
  const material = (name: string) => new THREE.MeshBasicMaterial({
    color: new THREE.Color().setStyle(tokens.getPropertyValue(name).trim()),
  })
  const steel = material('--ui-text-muted')
  const dark = material('--ui-card')
  const accent = material('--ui-primary')
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 12)
  const axis = new THREE.Vector3(0, 1, 0)
  function rod(color: THREE.Material, radius: number) {
    const mesh = new THREE.Mesh(cylinder, color)
    root.add(mesh)
    return (a: THREE.Vector3, b: THREE.Vector3) => {
      const delta = b.clone().sub(a)
      mesh.position.lerpVectors(a, b, .5)
      mesh.scale.set(radius, delta.length(), radius)
      mesh.quaternion.setFromUnitVectors(axis, delta.normalize())
    }
  }
  const legs = Array.from({length: 3}, () => [rod(steel, .025), rod(dark, .018), rod(accent, .03)] as const)
  const tracks = [-1, 1].map(side => ({side, tube: rod(steel, .026), stripe: rod(accent, .012)}))
  const plate = rod(dark, .13)
  const stop = rod(accent, .09)
  const base = new THREE.Vector3()
  return {
    root,
    update(end: THREE.Vector3, az: number, ground: RailScene['ground']) {
      const across = new THREE.Vector3(Math.cos(az), 0, Math.sin(az))
      const normal = new THREE.Vector3().crossVectors(across, end).normalize()
      for (const {side, tube, stripe} of tracks) {
        const offset = across.clone().multiplyScalar(side * .065)
        tube(offset, end.clone().add(offset))
        offset.addScaledVector(normal, .024)
        stripe(offset, end.clone().add(offset))
      }
      plate(new THREE.Vector3(0, -.09, 0), base)
      stop(end.clone().addScaledVector(across, -.115), end.clone().addScaledVector(across, .115))
      legs.forEach(([upper, lower, joint], i) => {
        const angle = az + i * Math.PI * 2 / 3
        const e = Math.sin(angle) * .52, n = Math.cos(angle) * .52
        const foot = new THREE.Vector3(e, ground(e, n), -n)
        const mid = foot.clone().multiplyScalar(.58)
        upper(base, mid)
        lower(mid, foot)
        joint(mid, foot.clone().multiplyScalar(.62))
      })
    },
    dispose() {
      cylinder.dispose()
      for (const mat of [steel, dark, accent]) mat.dispose()
    },
  }
}
