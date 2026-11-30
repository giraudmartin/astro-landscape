import { describe, expect, it } from 'vitest'
import { shouldSeedDemo } from '../onboarding/seedDemoRules'

describe('shouldSeedDemo', () => {
  it('seeds a brand-new visitor', () => {
    expect(
      shouldSeedDemo({ introSeen: false, hasSpotsData: false, alreadySeeded: false }),
    ).toBe(true)
  })

  it('never seeds over existing data or a returning visitor', () => {
    expect(
      shouldSeedDemo({ introSeen: true, hasSpotsData: false, alreadySeeded: false }),
    ).toBe(false)
    expect(
      shouldSeedDemo({ introSeen: false, hasSpotsData: true, alreadySeeded: false }),
    ).toBe(false)
  })

  it('does not reseed after the user deleted the demo', () => {
    expect(
      shouldSeedDemo({ introSeen: false, hasSpotsData: false, alreadySeeded: true }),
    ).toBe(false)
  })
})
