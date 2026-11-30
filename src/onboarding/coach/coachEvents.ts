import type { CoachTipId } from './coachTips'

export const COACH_TIP_REQUEST_EVENT = 'astro-planner:coach-tip-request'
export const COACH_TIPS_RESET_EVENT = 'astro-planner:coach-tips-reset'

export type CoachTipRequestDetail = { id: CoachTipId }

/** Single entry point for triggers: the host decides whether to show it. */
export function requestCoachTip(id: CoachTipId): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<CoachTipRequestDetail>(COACH_TIP_REQUEST_EVENT, {
      detail: { id },
    }),
  )
}

export function emitCoachTipsReset(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(COACH_TIPS_RESET_EVENT))
}
