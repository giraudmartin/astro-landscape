import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { computeVertexNormalsExact } from '../vertexNormals'

function randomGeometry(seed: number, verts: number, faces: number) {
  let s = seed
  const rand = () => {
    s = (s * 1103515245 + 12345) % 2 ** 31
    return s / 2 ** 31
  }
  const pos = new Float32Array(verts * 3)
  for (let i = 0; i < pos.length; i++) pos[i] = (rand() - 0.5) * 4000
  const idx = new Uint32Array(faces * 3)
  for (let i = 0; i < idx.length; i++) idx[i] = Math.floor(rand() * verts)
  // Degenerate faces sharing a corner, and an untouched vertex.
  idx.set([5, 5, 9, 7, 3, 7, 2, 2, 2], 0)
  for (let i = 0; i < idx.length; i++) if (idx[i] === verts - 1) idx[i] = 0
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setIndex(new THREE.BufferAttribute(idx, 1))
  return g
}

describe('computeVertexNormalsExact', () => {
  it('matches three.js bit-for-bit, fresh and reused normal buffers', () => {
    for (const seed of [1, 2, 3]) {
      const a = randomGeometry(seed, 5000, 20000)
      const b = randomGeometry(seed, 5000, 20000)
      a.computeVertexNormals()
      computeVertexNormalsExact(b)
      const na = a.getAttribute('normal').array as Float32Array
      const nb = b.getAttribute('normal').array as Float32Array
      expect(Buffer.from(nb.buffer).equals(Buffer.from(na.buffer))).toBe(true)

      const pos = b.getAttribute('position').array as Float32Array
      for (let i = 0; i < pos.length; i += 7) pos[i] = pos[i]! * 1.5 + 3
      a.getAttribute('position').array.set(pos)
      a.computeVertexNormals()
      computeVertexNormalsExact(b)
      expect(Buffer.from(nb.buffer).equals(Buffer.from(na.buffer))).toBe(true)
    }
  })
})
