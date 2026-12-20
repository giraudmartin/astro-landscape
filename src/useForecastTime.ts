import { useEffect, useRef } from 'react'
import { matchesForecast } from './auroraSettings'

// Follow new grids only while the user is still on the last forecast.
// Scrubbing the timeline must never be undone by a background refresh.
export function useForecastTime(enabled:boolean, validAt:number | undefined, utc:number,
  seek:((utc:number)=>void) | undefined, locked:boolean) {
  const prior = useRef<number | undefined>(undefined)
  useEffect(()=>{
    if (!enabled) {
      prior.current = undefined
      return
    }
    if (validAt == null || prior.current === validAt) return
    const follow = prior.current == null || matchesForecast(utc,prior.current)
    prior.current = validAt
    if (follow && !locked && !matchesForecast(utc,validAt)) seek?.(validAt)
  },[enabled,validAt,utc,seek,locked])
}
