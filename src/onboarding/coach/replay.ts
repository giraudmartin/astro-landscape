import { emitCoachTipsReset } from './coachEvents'
import { resetCoachTips } from './coachStorage'

/** Settings / phone drawer: every map coach card shows again on its next trigger. */
export function replayMapGuidance(): void {
  resetCoachTips()
  emitCoachTipsReset()
}
