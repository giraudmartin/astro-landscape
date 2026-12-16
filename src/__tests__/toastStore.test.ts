import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  dismissToast,
  getToasts,
  pushToast,
  removeToast,
  resetToastsForTests,
  toastHooks,
} from '../toastStore'

afterEach(() => {
  resetToastsForTests()
})

describe('pushToast', () => {
  it('stacks distinct notices and keeps an action until the user closes it', () => {
    pushToast({ id: 'a', tone: 'info', message: 'One' })
    pushToast({
      id: 'b',
      tone: 'warning',
      message: 'Two',
      action: { label: 'Open', onClick: () => {} },
    })
    const items = getToasts()
    expect(items.map((item) => item.id)).toEqual(['a', 'b'])
    expect(items[0]?.durationMs).toBe(4_200)
    expect(items[1]?.durationMs).toBeNull()
    expect(items[1]?.actionLabel).toBe('Open')
  })

  it('does not stack the same id again', () => {
    pushToast({ id: 'pl-site', tone: 'info', message: 'Same', durationMs: null })
    pushToast({ id: 'pl-site', tone: 'info', message: 'Same', durationMs: null })
    expect(getToasts()).toHaveLength(1)
  })

  it('refreshes a visible notice in place when the text changes', () => {
    pushToast({ id: 'app-status', message: 'Copied', durationMs: 2_600 })
    pushToast({ id: 'app-status', message: 'Failed', tone: 'error', durationMs: 2_600 })
    const items = getToasts()
    expect(items).toHaveLength(1)
    expect(items[0]?.message).toBe('Failed')
    expect(items[0]?.tone).toBe('error')
    expect(items[0]?.rev).toBe(1)
    expect(items[0]?.phase).toBe('in')
  })

  it('replaces a notice that is already leaving', () => {
    pushToast({ id: 'app-status', message: 'Copied', durationMs: 2_600 })
    dismissToast('app-status')
    pushToast({ id: 'app-status', message: 'Copied', durationMs: 2_600 })
    const items = getToasts()
    expect(items).toHaveLength(1)
    expect(items[0]?.phase).toBe('in')
  })

  it('runs the close callback only when the user dismisses it', () => {
    const onClose = vi.fn()
    pushToast({ id: 'pl-site', message: 'Stay', durationMs: null, onClose })
    dismissToast('pl-site')
    expect(onClose).not.toHaveBeenCalled()
    expect(getToasts()[0]?.phase).toBe('out')
    removeToast(getToasts()[0]!.key)
    pushToast({ id: 'pl-site', message: 'Stay', durationMs: null, onClose })
    dismissToast('pl-site', 'user')
    expect(onClose).toHaveBeenCalledOnce()
    expect(getToasts()[0]?.phase).toBe('out')
  })

  it('keeps the latest action without stacking a second card', () => {
    const first = vi.fn()
    const second = vi.fn()
    pushToast({
      id: 'pl-site',
      message: 'Stay',
      durationMs: null,
      action: { label: 'Sky', onClick: first },
    })
    pushToast({
      id: 'pl-site',
      message: 'Stay',
      durationMs: null,
      action: { label: 'Sky', onClick: second },
    })
    expect(getToasts()).toHaveLength(1)
    toastHooks('pl-site')?.action?.()
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledOnce()
  })

  it('drops hooks once the card is removed', () => {
    pushToast({ id: 'gone', message: 'Bye', durationMs: 1000 })
    const key = getToasts()[0]?.key
    expect(key).toBeTruthy()
    dismissToast('gone', 'user')
    removeToast(key!)
    expect(getToasts()).toHaveLength(0)
    expect(toastHooks('gone')).toBeUndefined()
  })
})
