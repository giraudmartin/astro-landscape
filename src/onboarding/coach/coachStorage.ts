import { hasSeenImmersiveTour } from '../immersiveTourStorage'
import { hasSeenOnboardingTour } from '../tourStorage'
import {
  COACH_TIP_IDS,
  coachTipIdsForScope,
  isCoachTipId,
  isPanelTip,
  type CoachTipId,
} from './coachTips'

export const COACH_STORAGE_KEY = 'astro-landscape.onboarding-coach-v1'

type StoredCoach = { seen: CoachTipId[] }

function storage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function write(seen: Iterable<CoachTipId>): void {
  const store = storage()
  if (!store) return
  try {
    const payload: StoredCoach = { seen: [...new Set(seen)] }
    store.setItem(COACH_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    /* private mode */
  }
}

/**
 * Seen tips. Users who finished the old linear tours start with the matching
 * tips marked seen: map tour → map tips, immersive tour → immersive tips
 * (written once, so a later reset sticks).
 */
export function readSeenCoachTips(): Set<CoachTipId> {
  const store = storage()
  // No storage (SSR / blocked): behave as seen so nothing pops repeatedly.
  if (!store) return new Set(COACH_TIP_IDS)
  let raw: string | null = null
  try {
    raw = store.getItem(COACH_STORAGE_KEY)
  } catch {
    return new Set(COACH_TIP_IDS)
  }
  if (raw == null) {
    const migrated = new Set<CoachTipId>([
      ...(hasSeenOnboardingTour() ? coachTipIdsForScope('map') : []),
      ...(hasSeenImmersiveTour() ? coachTipIdsForScope('immersive').filter(id => !isPanelTip(id)) : []),
    ])
    if (migrated.size > 0) write(migrated)
    return migrated
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StoredCoach> | null
    const list = Array.isArray(parsed?.seen) ? parsed.seen : []
    return new Set(list.filter(isCoachTipId))
  } catch {
    return new Set()
  }
}

export function hasSeenCoachTip(id: CoachTipId): boolean {
  return readSeenCoachTips().has(id)
}

export function markCoachTipSeen(id: CoachTipId): void {
  const seen = readSeenCoachTips()
  if (seen.has(id)) return
  seen.add(id)
  write(seen)
}

/** Settings → Replay guidance: every tip shows again on its next trigger. */
export function resetCoachTips(): void {
  write([])
}
