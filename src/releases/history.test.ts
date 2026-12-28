import { describe, expect, it, vi } from 'vitest'
import { acknowledge, compareVersions, history, lastSeen, unseen, versionKey } from './history'

const versions = [
  { ...history[0], version: '1.0.0', announce: false },
  { ...history[0], version: '0.10.1', announce: true },
  { ...history[0], version: '0.10.0', announce: true },
  { ...history[0], version: '0.9.0', announce: true },
]

describe('annonces de Sphere', () => {
  it('compare les trois composantes numériques', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', '0.99.99')).toBeGreaterThan(0)
  })
  it('première visite ou valeur invalide : dernière annonce seulement', () => {
    for (const value of [null, '', 'oops', '1.2']) {
      expect(unseen(versions, value)).toEqual([versions[1]])
    }
    expect(unseen(versions.slice(0, 1), null)).toEqual([])
  })
  it('regroupe les versions manquées sans répéter une ancienne annonce', () => {
    expect(unseen(versions, '0.9.0')).toEqual(versions.slice(1, 3))
    for (const v of ['0.10.1', '1.0.0', '2.0.0']) expect(unseen(versions, v)).toEqual([])
  })
  it('ne recule pas après un retour de version et tolère le stockage bloqué', () => {
    const setItem = vi.fn()
    try {
      vi.stubGlobal('localStorage', { getItem: () => '1.0.0', setItem })
      acknowledge('0.10.0')
      expect(setItem).not.toHaveBeenCalled()
      acknowledge('1.0.1')
      expect(setItem).toHaveBeenCalledWith(versionKey, '1.0.1')
      const blocked = () => { throw Error('blocked') }
      vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
      acknowledge('1.1.0')
      expect(lastSeen()).toBe('1.1.0')
    } finally { vi.unstubAllGlobals() }
  })
})
