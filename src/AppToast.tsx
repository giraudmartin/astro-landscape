import { useEffect } from 'react'
import { createPortal } from 'react-dom'

export type AppToastMessage = { id: number; text: string; tone?: 'info' | 'error' }

const TOAST_VISIBLE_MS = 2_600

/** Short status line (link copied, …), polite live region, auto-dismiss. */
export function AppToast({
  message,
  onDone,
}: {
  message: AppToastMessage | null
  onDone: () => void
}) {
  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(onDone, TOAST_VISIBLE_MS)
    return () => window.clearTimeout(timer)
  }, [message, onDone])

  if (typeof document === 'undefined') return null
  return createPortal(
    <div className="app-toast-region" role="status" aria-live="polite">
      {message ? (
        <div
          key={message.id}
          className={
            message.tone === 'error' ? 'app-toast app-toast--error' : 'app-toast'
          }
        >
          {message.text}
        </div>
      ) : null}
    </div>,
    document.body,
  )
}