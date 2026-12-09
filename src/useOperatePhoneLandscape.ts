import { useEffect, useState } from 'react'
import {
  OPERATE_PHONE_LANDSCAPE_MQ,
  useMatchMedia,
} from './useMatchMedia'

/**
 * Short landscape Operate: CSS MQ can miss (Safari zoom, odd WebViews).
 * Also trust innerWidth/innerHeight so the timeline dock cannot fall back to
 * the centered desktop strip on a phone turned sideways.
 */
export function isShortLandscapeViewport(
  width = typeof window !== 'undefined' ? window.innerWidth : 0,
  height = typeof window !== 'undefined' ? window.innerHeight : 0,
): boolean {
  return width > height && height <= 900 && width <= 1400
}

export function useOperatePhoneLandscape(): boolean {
  const mq = useMatchMedia(OPERATE_PHONE_LANDSCAPE_MQ)
  const [geom, setGeom] = useState(() =>
    typeof window === 'undefined'
      ? false
      : isShortLandscapeViewport(),
  )

  useEffect(() => {
    const sync = (): void => {
      setGeom(isShortLandscapeViewport())
    }
    sync()
    window.addEventListener('resize', sync)
    window.addEventListener('orientationchange', sync)
    const vv = window.visualViewport
    vv?.addEventListener('resize', sync)
    vv?.addEventListener('scroll', sync)
    return () => {
      window.removeEventListener('resize', sync)
      window.removeEventListener('orientationchange', sync)
      vv?.removeEventListener('resize', sync)
      vv?.removeEventListener('scroll', sync)
    }
  }, [])

  return mq || geom
}
