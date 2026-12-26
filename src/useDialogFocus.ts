import { useLayoutEffect, useRef } from 'react'

/** Keep Tab inside the active dialog, including when its controls change. */
export function useDialogFocus<T extends HTMLElement>(open: boolean, initial: string) {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    const previous = document.activeElement
    dialog.querySelector<HTMLElement>(initial)?.focus({ preventScroll: true })
    function cycle(event: KeyboardEvent) {
      if (event.key !== 'Tab' || event.defaultPrevented) return
      const controls = Array.from(dialog!.querySelectorAll<HTMLElement>(
        'a[href],button,input,textarea,select,[tabindex]',
      )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') &&
        !el.closest('[inert]') && el.getClientRects().length && getComputedStyle(el).visibility === 'visible')
      const first = controls[0]
      const last = controls.at(-1)
      if (document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first)?.focus()
      }
    }
    dialog.addEventListener('keydown', cycle)
    return () => {
      dialog.removeEventListener('keydown', cycle)
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [open, initial])
  return ref
}
