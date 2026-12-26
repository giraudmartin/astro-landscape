import { useEffect, useMemo, useRef, type PointerEvent } from 'react'
import { requestCoachTip } from './coachEvents'
import type { CoachTipId, PanelTipId } from './coachTips'
import { COACH_HOVER_DELAY_MS } from './coachTriggers'

export type CoachTriggerHandlers = {
  onPointerEnter: (event: PointerEvent<HTMLElement>) => void
  onPointerLeave: () => void
  /** Call from the control's click handler (after toggling its panel). */
  onActivate: () => void
}

/** Hover (mouse only, short dwell) or click on a control asks for its tip. */
export function useCoachTrigger(id: CoachTipId): CoachTriggerHandlers {
  const timerRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (timerRef.current != null) window.clearTimeout(timerRef.current)
    },
    [],
  )

  return useMemo(() => {
    const clear = () => {
      if (timerRef.current == null) return
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    return {
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType !== 'mouse') return
        clear()
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null
          requestCoachTip(id)
        }, COACH_HOVER_DELAY_MS)
      },
      onPointerLeave: clear,
      onActivate: () => {
        clear()
        requestCoachTip(id)
      },
    }
  }, [id])
}

/** Ask only on opening, never on hover or when dismissing another card. */
export function usePanelCoach(id: PanelTipId, open: boolean) {
  useEffect(() => {
    if (open) requestCoachTip(id)
  }, [id, open])
}
