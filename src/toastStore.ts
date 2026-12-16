export type ToastTone = 'info' | 'warning' | 'error'

export type ToastOptions = {
  /** Same id while visible is not stacked again. */
  id?: string
  tone?: ToastTone
  message: string
  action?: { label: string; onClick: () => void }
  /**
   * Auto-dismiss delay. `null` stays until the user closes it.
   * Default: stay when an action is set, otherwise 4.2 s.
   */
  durationMs?: number | null
  /** User pressed the close button (not a programmatic dismiss). */
  onClose?: () => void
}

export type ToastItem = {
  key: string
  id: string
  tone: ToastTone
  message: string
  actionLabel?: string
  durationMs: number | null
  phase: 'in' | 'out'
  rev: number
}

type ToastHooks = {
  action?: () => void
  onClose?: () => void
}

const listeners = new Set<() => void>()
const portalListeners = new Set<() => void>()
let items: ToastItem[] = []
let seq = 0
let portal: HTMLElement | null = null
const hooks = new Map<string, ToastHooks>()
const EMPTY: ToastItem[] = []

function emit() {
  listeners.forEach((listener) => listener())
}

/** Immersive view hosts the stack so it stays under its own sheets. */
export function setToastPortal(node: HTMLElement | null) {
  if (portal === node) return
  portal = node
  portalListeners.forEach((listener) => listener())
}

export function subscribeToastPortal(listener: () => void): () => void {
  portalListeners.add(listener)
  return () => portalListeners.delete(listener)
}

export function getToastPortal(): HTMLElement | null {
  return portal
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getToasts(): ToastItem[] {
  return items
}

export function getServerToasts(): ToastItem[] {
  return EMPTY
}

export function toastHooks(id: string): ToastHooks | undefined {
  return hooks.get(id)
}

export function pushToast(options: ToastOptions): string {
  const id = options.id ?? `toast-${++seq}`
  const tone = options.tone ?? 'info'
  const durationMs =
    options.durationMs === undefined
      ? options.action
        ? null
        : 4_200
      : options.durationMs
  hooks.set(id, { action: options.action?.onClick, onClose: options.onClose })

  const current = items.find((item) => item.id === id && item.phase !== 'out')
  if (
    current &&
    current.message === options.message &&
    current.tone === tone &&
    current.actionLabel === options.action?.label &&
    current.durationMs === durationMs
  ) {
    return id
  }

  if (current) {
    items = items.map((item) =>
      item.key === current.key
        ? {
            ...item,
            tone,
            message: options.message,
            actionLabel: options.action?.label,
            durationMs,
            rev: item.rev + 1,
          }
        : item,
    )
    emit()
    return id
  }

  items = items.filter((item) => item.id !== id)
  items = [
    ...items,
    {
      key: `${id}:${++seq}`,
      id,
      tone,
      message: options.message,
      actionLabel: options.action?.label,
      durationMs,
      phase: 'in',
      rev: 0,
    },
  ]
  emit()
  return id
}

/** Start the exit animation. `user` runs the close callback. */
export function dismissToast(id: string, reason: 'user' | 'program' = 'program') {
  const alive = items.some((item) => item.id === id && item.phase !== 'out')
  if (!alive) return
  if (reason === 'user') hooks.get(id)?.onClose?.()
  items = items.map((item) =>
    item.id === id && item.phase !== 'out' ? { ...item, phase: 'out' } : item,
  )
  emit()
}

export function removeToast(key: string) {
  const item = items.find((entry) => entry.key === key)
  items = items.filter((entry) => entry.key !== key)
  if (item && !items.some((entry) => entry.id === item.id)) hooks.delete(item.id)
  emit()
}

export function resetToastsForTests() {
  items = []
  hooks.clear()
  portal = null
  emit()
  portalListeners.forEach((listener) => listener())
}
