import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  COACH_STORAGE_KEY,
  hasSeenCoachTip,
  markCoachTipSeen,
  readSeenCoachTips,
  resetCoachTips,
} from '../onboarding/coach/coachStorage'
import {
  COACH_TIP_IDS,
  coachTipIdsForScope,
  isPanelTip,
} from '../onboarding/coach/coachTips'
import { markImmersiveTourSeen } from '../onboarding/immersiveTourStorage'
import { markOnboardingTourSeen } from '../onboarding/tourStorage'

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (key) => void map.delete(key),
    setItem: (key, value) => void map.set(key, String(value)),
  }
}

describe('coachStorage', () => {
  let store: Storage

  beforeEach(() => {
    store = memoryStorage()
    vi.stubGlobal('window', { localStorage: store })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('starts with no tip seen for a new visitor', () => {
    expect(readSeenCoachTips().size).toBe(0)
    expect(hasSeenCoachTip('marker')).toBe(false)
  })

  it('marks tips independently', () => {
    markCoachTipSeen('spots')
    expect(hasSeenCoachTip('spots')).toBe(true)
    expect(hasSeenCoachTip('framings')).toBe(false)
    markCoachTipSeen('spots')
    const stored = JSON.parse(store.getItem(COACH_STORAGE_KEY) ?? '{}')
    expect(stored.seen).toEqual(['spots'])
  })

  it('reset shows every tip again', () => {
    markCoachTipSeen('pl')
    markCoachTipSeen('marker')
    resetCoachTips()
    expect(readSeenCoachTips().size).toBe(0)
  })

  it('migrates the old map tour to map tips only', () => {
    markOnboardingTourSeen()
    expect([...readSeenCoachTips()].sort()).toEqual(
      coachTipIdsForScope('map').sort(),
    )
    expect(store.getItem(COACH_STORAGE_KEY)).not.toBeNull()
  })

  it('migrates the old immersive tour to immersive tips only', () => {
    markImmersiveTourSeen()
    expect([...readSeenCoachTips()].sort()).toEqual(
      coachTipIdsForScope('immersive').filter(id => !isPanelTip(id)).sort(),
    )
  })

  it('keeps new panel tips available after both legacy tours', () => {
    markOnboardingTourSeen()
    markImmersiveTourSeen()
    expect([...readSeenCoachTips()].sort()).toEqual(COACH_TIP_IDS.filter(id => !isPanelTip(id)).sort())
    expect(hasSeenCoachTip('alignment')).toBe(false)
    markCoachTipSeen('alignment')
    expect(hasSeenCoachTip('alignment')).toBe(true)
    expect(hasSeenCoachTip('panorama')).toBe(false)
  })

  it('reset after migration sticks', () => {
    markOnboardingTourSeen()
    readSeenCoachTips()
    resetCoachTips()
    expect(readSeenCoachTips().size).toBe(0)
  })

  it('ignores corrupt or unknown entries', () => {
    store.setItem(COACH_STORAGE_KEY, '{not json')
    expect(readSeenCoachTips().size).toBe(0)
    store.setItem(COACH_STORAGE_KEY, JSON.stringify({ seen: ['marker', 'nope'] }))
    expect([...readSeenCoachTips()]).toEqual(['marker'])
  })

  it('treats missing storage as all seen', () => {
    vi.unstubAllGlobals()
    expect(readSeenCoachTips().size).toBe(COACH_TIP_IDS.length)
  })
})
