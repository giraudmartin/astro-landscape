import { useCallback, useState } from 'react'
import type { AppToastMessage } from './AppToast'

export function useAppToast() {
  const [message, setMessage] = useState<AppToastMessage | null>(null)
  const show = useCallback((text: string, tone?: AppToastMessage['tone']) => {
    setMessage({ id: Date.now(), text, tone })
  }, [])
  const clear = useCallback(() => setMessage(null), [])
  return { message, show, clear }
}
