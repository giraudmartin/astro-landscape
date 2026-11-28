/**
 * Coalesce MapLibre DEM height samples before they hit React.
 *
 * Steep pitch / pan streams dozens of terrain `sourcedata` + `idle` events per
 * second. Writing each sample through `setSpot` re-rendered the whole app —
 * that stampede is a hard no-go on the map.
 */

export const MAP_ELEVATION_COMMIT_DEBOUNCE_MS = 400
export const MAP_ELEVATION_MIN_DELTA_M = 1

export type MapElevationCommitScheduler = {
  setGestureActive: (active: boolean) => void
  /** Coalesce: many calls → at most one commit after debounce (0 while gesturing). */
  request: (commit: () => void) => void
  /** Gesture ended — arm one trailing commit (replaces any pending timer). */
  flushAfterGesture: (commit: () => void) => void
  shouldApplyHeight: (currentM: number, nextM: number | null) => nextM is number
  isGestureActive: () => boolean
  dispose: () => void
}

type SchedulerOpts = {
  debounceMs?: number
  minDeltaM?: number
  schedule?: (fn: () => void, ms: number) => number
  cancel?: (id: number) => void
}

export function createMapElevationCommitScheduler(
  opts: SchedulerOpts = {},
): MapElevationCommitScheduler {
  const debounceMs = opts.debounceMs ?? MAP_ELEVATION_COMMIT_DEBOUNCE_MS
  const minDeltaM = opts.minDeltaM ?? MAP_ELEVATION_MIN_DELTA_M
  const schedule =
    opts.schedule ??
    ((fn, ms) => globalThis.setTimeout(fn, ms) as unknown as number)
  const cancel =
    opts.cancel ??
    ((id) => globalThis.clearTimeout(id as unknown as number))

  let gestureActive = false
  let timer = 0
  let latestCommit: (() => void) | null = null

  const clearTimer = () => {
    if (!timer) return
    cancel(timer)
    timer = 0
  }

  const arm = (commit: () => void) => {
    latestCommit = commit
    if (timer) return
    timer = schedule(() => {
      timer = 0
      if (gestureActive) return
      const run = latestCommit
      latestCommit = null
      run?.()
    }, debounceMs)
  }

  return {
    setGestureActive(active) {
      gestureActive = active
      if (active) clearTimer()
    },
    request(commit) {
      if (gestureActive) {
        latestCommit = commit
        return
      }
      arm(commit)
    },
    flushAfterGesture(commit) {
      gestureActive = false
      clearTimer()
      arm(commit)
    },
    shouldApplyHeight(currentM, nextM): nextM is number {
      if (nextM == null || !Number.isFinite(nextM)) return false
      return Math.abs(nextM - currentM) >= minDeltaM
    },
    isGestureActive: () => gestureActive,
    dispose() {
      clearTimer()
      latestCommit = null
      gestureActive = false
    },
  }
}
