/**
 * Sun / Moon rise-set rays and live Sun / Moon / galactic-center directions
 * for the docked map. The terrain-relief times come from the immersive
 * horizon profile (DEM samples only) and are computed in idle slices, off
 * the render path.
 */

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { civilClockFromUtc, civilDateFromUtc } from './celestial'
import { useTimeZoneEngineStatus } from './useTimeZoneEngine'
import { useT } from './i18n'
import { celestialObjectDisplayName, objectHorizontalAt, type CelestialObject } from './celestialObjects'
import type { DockRaySpec, DockSkyOverlay, MapDockLayout } from './immersiveMapDock'
import {
  flatCrossings,
  reliefCrossingUtcMs,
  skyPositionAt,
  type DockSkyBody,
  type FlatCrossing,
  type ObserverSite,
} from './immersiveMapEphemeris'
import { getImmersiveCommands, getImmersiveView, subscribeImmersiveView } from './immersiveViewBridge'
import { horizonAltitudeAt, nextIdle } from './terrainHorizonProfile'

/** Below these the rise / set times do not change visibly. */
const SITE_MOVE_M = 25
const SITE_ELEV_M = 5
const RELIEF_RETRY_MS = 1500
const RELIEF_RETRIES = 8

const BODY_COLOR: Record<DockSkyBody, string> = {
  sun: '#ffc65a',
  moon: '#9dc5ff',
  gc: '#d7a8ff',
}

const LIVE_BODIES: readonly DockSkyBody[] = ['sun', 'moon', 'gc']

let siteCache: ObserverSite | null = null

function movedEnough(a: ObserverSite, b: ObserverSite): boolean {
  const dLat = (b.lat - a.lat) * 111_320
  const dLon = (b.lon - a.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180)
  return Math.hypot(dLat, dLon) > SITE_MOVE_M || Math.abs(b.elevationM - a.elevationM) > SITE_ELEV_M
}

function readSite(): ObserverSite | null {
  const view = getImmersiveView()
  if (!view) {
    siteCache = null
    return null
  }
  if (view.teleportPending) return siteCache
  const next = { lat: view.lat, lon: view.lon, elevationM: view.groundElevM + view.eyeHeightM }
  if (!siteCache || movedEnough(siteCache, next)) siteCache = next
  return siteCache
}

const noSubscribe = () => () => {}
const noSite = () => null

type ReliefState =
  | { key: string; status: 'ready'; times: Record<string, number | null> }
  | { key: string; status: 'none' }

const crossingId = (c: FlatCrossing) => `${c.body}-${c.kind}`

function siteKey(site: ObserverSite, date: string): string {
  return `${date}|${site.lat.toFixed(5)}|${site.lon.toFixed(5)}|${Math.round(site.elevationM)}`
}

export function useDockSkyOverlay(
  layout: MapDockLayout | null,
  utcMs: number,
  selected: CelestialObject | null,
): DockSkyOverlay | null {
  const t = useT()
  const expanded = layout === 'large' || layout === 'half'
  const enabled = layout != null
  const site = useSyncExternalStore(
    enabled ? subscribeImmersiveView : noSubscribe,
    enabled ? readSite : noSite,
  )
  const zoneStatus = useTimeZoneEngineStatus()
  const date = expanded && site
    ? civilDateFromUtc(utcMs, { lat: site.lat, lon: site.lon })
    : null
  const key = site && date ? `${siteKey(site, date)}|${zoneStatus}` : ''
  const crossings = useMemo(
    () => (site && date ? flatCrossings(date, site) : []),
    [site, date, zoneStatus],
  )
  const [relief, setRelief] = useState<ReliefState | null>(null)

  useEffect(() => {
    if (!site || crossings.length === 0) return
    let cancelled = false
    let timer = 0
    const run = async (attempt: number) => {
      const profile = (await getImmersiveCommands()?.horizonProfile()) ?? null
      if (cancelled) return
      if (!profile) {
        if (attempt < RELIEF_RETRIES) {
          timer = window.setTimeout(() => void run(attempt + 1), RELIEF_RETRY_MS)
        } else {
          setRelief({ key, status: 'none' })
        }
        return
      }
      const times: Record<string, number | null> = {}
      for (const crossing of crossings) {
        await nextIdle()
        if (cancelled) return
        times[crossingId(crossing)] = reliefCrossingUtcMs(crossing, site, (az) =>
          horizonAltitudeAt(profile, az),
        )
      }
      setRelief({ key, status: 'ready', times })
    }
    void run(0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [site, crossings, key])

  const liveMinute = Math.floor(utcMs / 60_000)

  const sky = useMemo(() => {
    if (!site || !expanded) return null
    const clock = (ms: number) =>
      civilClockFromUtc(ms, { lat: site.lat, lon: site.lon }).slice(0, 5)
    const bodyName = (body: DockSkyBody) => t(`immersive.mapDock.body.${body}`)
    const currentRelief = relief?.key === key ? relief : null
    const rays: DockRaySpec[] = []
    for (const crossing of crossings) {
      const label = [
        t(crossing.kind === 'rise' ? 'immersive.mapDock.rise' : 'immersive.mapDock.set', {
          body: bodyName(crossing.body),
        }),
        t('immersive.mapDock.flatTime', { time: clock(crossing.utcMs) }),
      ]
      if (!currentRelief) {
        label.push(t('immersive.mapDock.reliefPending'))
      } else if (currentRelief.status === 'ready') {
        const at = currentRelief.times[crossingId(crossing)]
        label.push(
          at == null
            ? t('immersive.mapDock.reliefHidden')
            : t(crossing.kind === 'rise' ? 'immersive.mapDock.reliefRise' : 'immersive.mapDock.reliefSet', {
                time: clock(at),
              }),
        )
      }
      rays.push({
        id: crossingId(crossing),
        azimuthDeg: crossing.azimuthDeg,
        reach: 'event',
        color: BODY_COLOR[crossing.body],
        label,
      })
    }
    const liveUtcMs = liveMinute * 60_000
    for (const body of LIVE_BODIES) {
      const pos = skyPositionAt(body, site, liveUtcMs)
      const above = pos.altitudeDeg >= 0
      rays.push({
        id: `${body}-now`,
        azimuthDeg: pos.azimuthDeg,
        reach: 'live',
        color: BODY_COLOR[body],
        dashed: true,
        faded: !above,
        altitudeDeg: pos.altitudeDeg,
        label: [
          above
            ? t('immersive.mapDock.nowAbove', {
                body: bodyName(body),
                alt: Math.round(pos.altitudeDeg),
              })
            : t('immersive.mapDock.nowBelow', { body: bodyName(body) }),
        ],
      })
    }
    return { rays, terrainLabel: t('immersive.mapDock.detailLimit') }
  }, [site, expanded, crossings, relief, key, liveMinute, t])

  const targetTime = selected ? utcMs : liveMinute * 60_000
  return useMemo(() => {
    if (!site) return null
    const targetAt = ({ lat, lon, elevationM }: ObserverSite) => {
      if (!selected) return
      const pos = objectHorizontalAt(selected, lat, lon, elevationM, targetTime)
      if (pos && Number.isFinite(pos.azimuthDeg)) {
        return { ...pos, name: celestialObjectDisplayName(selected) }
      }
    }
    return {
      rays: sky?.rays ?? [],
      terrainLabel: sky?.terrainLabel ?? '',
      target: targetAt(site),
      // Only directions during drag. The loaded DEM profile still belongs
      // to the original site, so relief times must wait for the actual move.
      previewAt(lat: number, lon: number) {
        const point = { lat, lon, elevationM: site.elevationM }
        const day = civilDateFromUtc(targetTime, { lat, lon })
        const rays: DockRaySpec[] = flatCrossings(day, point).map((crossing) => ({
          id: crossingId(crossing),
          azimuthDeg: crossing.azimuthDeg,
          reach: 'event',
          color: BODY_COLOR[crossing.body],
          label: [],
        }))
        for (const body of LIVE_BODIES) {
          const pos = skyPositionAt(body, point, liveMinute * 60_000)
          rays.push({
            id: body + '-now',
            azimuthDeg: pos.azimuthDeg,
            reach: 'live',
            color: BODY_COLOR[body],
            dashed: true,
            faded: pos.altitudeDeg < 0,
            label: [],
          })
        }
        return { rays, target: targetAt(point) }
      },
    }
  }, [site, sky, selected, targetTime, liveMinute])
}
