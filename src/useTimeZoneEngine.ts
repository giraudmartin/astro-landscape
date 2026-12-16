import { useEffect, useSyncExternalStore } from 'react'
import {
  ensureTimeZoneEngine,
  subscribeTimeZoneEngine,
  timeZoneEngineStatus,
  type TimeZoneEngineStatus,
} from './timeZone'

/** Subscribe to the timezone dataset and start loading it after first paint. */
export function useTimeZoneEngineStatus(): TimeZoneEngineStatus {
  const status = useSyncExternalStore(
    subscribeTimeZoneEngine,
    timeZoneEngineStatus,
    timeZoneEngineStatus,
  )
  useEffect(() => {
    void ensureTimeZoneEngine()
  }, [])
  return status
}
