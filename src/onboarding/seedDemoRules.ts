/** Set once the demo spot + framing were written, so deleting them sticks. */
export const DEMO_SEEDED_STORAGE_KEY = 'astro-landscape.onboarding-seeded-v1'

/** `note` tag of the seeded example framing (dedupe across reloads). */
export const DEMO_FRAMING_NOTE = 'tour-example'

/** Brand-new visitor only: no intro seen, no spots ever saved, never seeded. */
export function shouldSeedDemo(input: {
  introSeen: boolean
  hasSpotsData: boolean
  alreadySeeded: boolean
}): boolean {
  return !input.introSeen && !input.hasSpotsData && !input.alreadySeeded
}
