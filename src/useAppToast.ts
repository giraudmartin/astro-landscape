import { useCallback } from 'react'
import { pushToast, type ToastTone } from './toastStore'

/** Short status line (link copied, …). One slot, so a new line replaces the last. */
export function useAppToast() {
  const show = useCallback((text: string, tone?: ToastTone) => {
    pushToast({
      id: 'app-status',
      message: text,
      tone: tone ?? 'info',
      durationMs: 2_600,
    })
  }, [])
  return { show }
}
