import { expect, it } from 'vitest'
import { fr } from '../i18n/locales/fr'
import { en } from '../i18n/locales/en'
import { getMessage, interpolate } from '../i18n/translate'

it('keeps the same interpolation parameters and list lengths across French and English', () => {
  const tokens = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort()
  function check(value: unknown, key: string) {
    if (typeof value === 'string') {
      const other = getMessage(en, key)
      expect.soft(other, key).toBeDefined()
      expect.soft(tokens(other ?? ''), key).toEqual(tokens(value))
      return
    }
    if (Array.isArray(value)) {
      const list = key.split('.').reduce<unknown>((obj, part) => (obj as Record<string, unknown>)[part], en)
      expect.soft(list, key).toHaveLength(value.length)
    }
    for (const [part, child] of Object.entries(value as object)) {
      check(child, key ? key + '.' + part : part)
    }
  }
  check(fr, '')
})

it('preserves zero, repeated values and literal dollar signs in user-entered names', () => {
  expect(interpolate('{name} {n} {name} {missing}', { name: '$&', n: 0 })).toBe('$& 0 $& {missing}')
})
