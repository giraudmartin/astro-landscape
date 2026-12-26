import { readGroundNight, type GroundNight } from './skyLighting'
import * as maplibregl from 'maplibre-gl'
import type { Map as MapLibreMap, Marker } from 'maplibre-gl'

export const PERSONAL_SPOTS_STORAGE_KEY = 'astro-landscape.personal-spots.v1'

export type PersonalSpotFolder = {
  id: string
  name: string
  visible: boolean
  createdAtIso: string
}

export type PersonalSpot = {
  groundNight?: GroundNight
  id: string
  name: string
  lat: number
  lon: number
  /** Terrain elevation at pin when known (m). */
  heightM: number | null
  bearingDeg: number
  pitchDeg: number
  createdAtIso: string
  /** Parent folder id, or null when unfiled. */
  folderId: string | null
  /** When false, the spot marker is hidden on the map. */
  visible: boolean
}

export type PersonalSpotsState = {
  spots: PersonalSpot[]
  folders: PersonalSpotFolder[]
}

function newId(prefix = 'spot'): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function createPersonalSpot(input: {
  name: string
  lat: number
  lon: number
  heightM?: number | null
  bearingDeg?: number
  pitchDeg?: number
  folderId?: string | null
  visible?: boolean
}): PersonalSpot {
  const height = input.heightM
  return {
    id: newId('spot'),
    name: input.name.trim() || 'Spot sans nom',
    lat: input.lat,
    lon: input.lon,
    heightM: height != null && Number.isFinite(height) ? height : null,
    bearingDeg: Number.isFinite(input.bearingDeg) ? Number(input.bearingDeg) : 0,
    pitchDeg: Number.isFinite(input.pitchDeg) ? Number(input.pitchDeg) : 55,
    createdAtIso: new Date().toISOString(),
    folderId: input.folderId ?? null,
    visible: input.visible !== false,
  }
}

export function createPersonalSpotFolder(input: {
  name: string
  visible?: boolean
}): PersonalSpotFolder {
  return {
    id: newId('folder'),
    name: input.name.trim() || 'Dossier sans nom',
    visible: input.visible !== false,
    createdAtIso: new Date().toISOString(),
  }
}

// Older saves may contain numeric strings. Missing values must not turn into 0.
function storedNumber(value: unknown): number {
  if (typeof value === 'number') return value
  return typeof value === 'string' && value.trim() ? Number(value) : NaN
}

function normalizeStoredSpot(value: unknown): PersonalSpot | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const lat = storedNumber(row.lat)
  const lon = storedNumber(row.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null
  const name =
    typeof row.name === 'string' && row.name.trim()
      ? row.name.trim()
      : 'Spot sans nom'
  const id = typeof row.id === 'string' && row.id ? row.id : newId('spot')
  const elevRaw = storedNumber(row.heightM)
  const heightM = Number.isFinite(elevRaw) ? elevRaw : null
  const bearingDeg = storedNumber(row.bearingDeg)
  const pitchDeg = storedNumber(row.pitchDeg)
  const createdAtIso =
    typeof row.createdAtIso === 'string' && row.createdAtIso
      ? row.createdAtIso
      : new Date().toISOString()
  const folderId =
    typeof row.folderId === 'string' && row.folderId ? row.folderId : null
  const visible = row.visible !== false
  return {
    id,
    name,
    lat,
    lon,
    heightM,
    bearingDeg: Number.isFinite(bearingDeg) ? bearingDeg : 0,
    pitchDeg: Number.isFinite(pitchDeg) ? pitchDeg : 55,
    createdAtIso,
    groundNight: readGroundNight(row.groundNight),
    folderId,
    visible,
  }
}

function normalizeStoredFolder(value: unknown): PersonalSpotFolder | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const name =
    typeof row.name === 'string' && row.name.trim()
      ? row.name.trim()
      : 'Dossier sans nom'
  const id = typeof row.id === 'string' && row.id ? row.id : newId('folder')
  const createdAtIso =
    typeof row.createdAtIso === 'string' && row.createdAtIso
      ? row.createdAtIso
      : new Date().toISOString()
  return {
    id,
    name,
    visible: row.visible !== false,
    createdAtIso,
  }
}

function sortSpots(spots: PersonalSpot[]): PersonalSpot[] {
  return spots
    .slice()
    .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
}

function sortFolders(folders: PersonalSpotFolder[]): PersonalSpotFolder[] {
  return folders
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

function sanitizeState(spots: PersonalSpot[], folders: PersonalSpotFolder[]): PersonalSpotsState {
  const folderIds = new Set(folders.map((folder) => folder.id))
  const cleanedSpots = spots.map((spot) =>
    spot.folderId && !folderIds.has(spot.folderId)
      ? { ...spot, folderId: null }
      : spot,
  )
  return {
    spots: sortSpots(cleanedSpots),
    folders: sortFolders(folders),
  }
}

export function loadPersonalSpotsState(): PersonalSpotsState {
  try {
    const raw = localStorage.getItem(PERSONAL_SPOTS_STORAGE_KEY)
    if (!raw) return { spots: [], folders: [] }
    const parsed = JSON.parse(raw) as unknown
    if (Array.isArray(parsed)) {
      return sanitizeState(
        parsed
          .map(normalizeStoredSpot)
          .filter((spot): spot is PersonalSpot => spot != null),
        [],
      )
    }
    if (!parsed || typeof parsed !== 'object') return { spots: [], folders: [] }
    const row = parsed as Record<string, unknown>
    const spotsRaw = Array.isArray(row.spots) ? row.spots : []
    const foldersRaw = Array.isArray(row.folders) ? row.folders : []
    return sanitizeState(
      spotsRaw
        .map(normalizeStoredSpot)
        .filter((spot): spot is PersonalSpot => spot != null),
      foldersRaw
        .map(normalizeStoredFolder)
        .filter((folder): folder is PersonalSpotFolder => folder != null),
    )
  } catch {
    return { spots: [], folders: [] }
  }
}

/** @deprecated Prefer loadPersonalSpotsState — kept for call sites that only need spots. */
export function loadPersonalSpots(): PersonalSpot[] {
  return loadPersonalSpotsState().spots
}

export function savePersonalSpotsState(state: PersonalSpotsState): void {
  const cleaned = sanitizeState(state.spots, state.folders)
  localStorage.setItem(
    PERSONAL_SPOTS_STORAGE_KEY,
    JSON.stringify({
      spots: cleaned.spots,
      folders: cleaned.folders,
    }),
  )
}

export function savePersonalSpots(spots: PersonalSpot[]): void {
  const current = loadPersonalSpotsState()
  savePersonalSpotsState({ spots, folders: current.folders })
}

export function upsertPersonalSpot(
  existing: PersonalSpot[],
  spot: PersonalSpot,
): PersonalSpot[] {
  const index = existing.findIndex((row) => row.id === spot.id)
  if (index < 0) {
    return sortSpots([spot, ...existing])
  }
  const next = existing.slice()
  next[index] = spot
  return sortSpots(next)
}

export function removePersonalSpot(
  existing: PersonalSpot[],
  spotId: string,
): PersonalSpot[] {
  return existing.filter((spot) => spot.id !== spotId)
}

export function upsertPersonalSpotFolder(
  existing: PersonalSpotFolder[],
  folder: PersonalSpotFolder,
): PersonalSpotFolder[] {
  const index = existing.findIndex((row) => row.id === folder.id)
  if (index < 0) {
    return sortFolders([folder, ...existing])
  }
  const next = existing.slice()
  next[index] = folder
  return sortFolders(next)
}

export function removePersonalSpotFolder(
  spots: PersonalSpot[],
  folders: PersonalSpotFolder[],
  folderId: string,
): PersonalSpotsState {
  return {
    folders: folders.filter((folder) => folder.id !== folderId),
    spots: spots.map((spot) =>
      spot.folderId === folderId ? { ...spot, folderId: null } : spot,
    ),
  }
}

export function movePersonalSpotToFolder(
  existing: PersonalSpot[],
  spotId: string,
  folderId: string | null,
): PersonalSpot[] {
  return existing.map((spot) =>
    spot.id === spotId ? { ...spot, folderId } : spot,
  )
}

export function setPersonalSpotVisible(
  existing: PersonalSpot[],
  spotId: string,
  visible: boolean,
): PersonalSpot[] {
  return existing.map((spot) =>
    spot.id === spotId ? { ...spot, visible } : spot,
  )
}

export function setPersonalSpotFolderVisible(
  existing: PersonalSpotFolder[],
  folderId: string,
  visible: boolean,
): PersonalSpotFolder[] {
  return existing.map((folder) =>
    folder.id === folderId ? { ...folder, visible } : folder,
  )
}

/** Spot appears on the map when both the spot and its folder (if any) are visible. */
export function personalSpotMapVisible(
  spot: PersonalSpot,
  folders: PersonalSpotFolder[],
): boolean {
  if (!spot.visible) return false
  if (!spot.folderId) return true
  const folder = folders.find((row) => row.id === spot.folderId)
  if (!folder) return true
  return folder.visible
}

export function filterMapVisiblePersonalSpots(
  spots: PersonalSpot[],
  folders: PersonalSpotFolder[],
): PersonalSpot[] {
  return spots.filter((spot) => personalSpotMapVisible(spot, folders))
}

/** Map pin — saved spots at rest; active working pin uses green camera. */
const PERSONAL_SPOT_PIN_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">' +
  '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/>' +
  '<circle cx="12" cy="10" r="3"/>' +
  '</svg>'

/** Same camera as the globe's active working pin. */
const PERSONAL_SPOT_CAMERA_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">' +
  '<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"/>' +
  '<circle cx="12" cy="13" r="3"/>' +
  '</svg>'

export function createPersonalSpotMarkerElement(
  spot: PersonalSpot,
): HTMLDivElement {
  const el = document.createElement('div')
  el.className = 'personal-spot-marker'
  el.style.width = '46.4px'
  el.style.height = '46.4px'
  el.style.position = 'absolute'
  el.innerHTML =
    '<span class="personal-spot-marker__center">' +
    `<span class="personal-spot-marker__pin">${PERSONAL_SPOT_PIN_ICON}</span>` +
    `<span class="personal-spot-marker__camera">${PERSONAL_SPOT_CAMERA_ICON}</span>` +
    '</span>' +
    `<span class="personal-spot-marker__label">${escapeHtml(spot.name)}</span>`
  el.setAttribute('role', 'button')
  el.setAttribute('aria-label', `Spot ${spot.name}`)
  el.tabIndex = 0
  el.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) el.click()
  })
  return el
}

/** Screen-pixel radius: markers are 46.4px; cluster when centers nearly overlap. */
export const PERSONAL_SPOT_CLUSTER_RADIUS_PX = 52

export type PersonalSpotClusterLeaf = {
  kind: 'leaf'
  spot: PersonalSpot
}

export type PersonalSpotClusterGroup = {
  kind: 'cluster'
  id: string
  lat: number
  lon: number
  spots: PersonalSpot[]
}

export type PersonalSpotClusterItem =
  | PersonalSpotClusterLeaf
  | PersonalSpotClusterGroup

type ProjectedSpot = {
  spot: PersonalSpot
  x: number
  y: number
}

/**
 * Greedy screen-space clustering. Selected / active-pin spots must already be
 * filtered out so they stay on the spot-action-marker and never join a cluster.
 */
export function clusterPersonalSpots(
  spots: PersonalSpot[],
  project: (lngLat: [number, number]) => { x: number; y: number },
  radiusPx: number = PERSONAL_SPOT_CLUSTER_RADIUS_PX,
): PersonalSpotClusterItem[] {
  if (spots.length === 0) return []
  const radiusSq = radiusPx * radiusPx
  const projected: ProjectedSpot[] = spots.map((spot) => {
    const point = project([spot.lon, spot.lat])
    return { spot, x: point.x, y: point.y }
  })
  const used = new Array(projected.length).fill(false)
  const items: PersonalSpotClusterItem[] = []

  for (let i = 0; i < projected.length; i += 1) {
    if (used[i]) continue
    const seed = projected[i]!
    const members: ProjectedSpot[] = [seed]
    used[i] = true
    let grew = true
    while (grew) {
      grew = false
      for (let j = 0; j < projected.length; j += 1) {
        if (used[j]) continue
        const candidate = projected[j]!
        const near = members.some((member) => {
          const dx = candidate.x - member.x
          const dy = candidate.y - member.y
          return dx * dx + dy * dy <= radiusSq
        })
        if (!near) continue
        used[j] = true
        members.push(candidate)
        grew = true
      }
    }
    if (members.length === 1) {
      items.push({ kind: 'leaf', spot: seed.spot })
      continue
    }
    let sumLat = 0
    let sumLon = 0
    const clusteredSpots = members.map((member) => {
      sumLat += member.spot.lat
      sumLon += member.spot.lon
      return member.spot
    })
    items.push({
      kind: 'cluster',
      id: `cluster:${clusteredSpots
        .map((spot) => spot.id)
        .sort()
        .join('+')}`,
      lat: sumLat / clusteredSpots.length,
      lon: sumLon / clusteredSpots.length,
      spots: clusteredSpots,
    })
  }
  return items
}

export function createPersonalSpotClusterElement(
  count: number,
  ariaLabel: string,
): HTMLDivElement {
  const el = document.createElement('div')
  el.className = 'personal-spot-marker personal-spot-marker--cluster'
  el.style.width = '34px'
  el.style.height = '34px'
  el.style.position = 'absolute'
  const safeCount = Number.isFinite(count) ? Math.max(2, Math.round(count)) : 2
  el.innerHTML =
    `<span class="personal-spot-marker__center" title="${escapeHtml(String(safeCount))}">` +
    `<span class="personal-spot-marker__count">${escapeHtml(String(safeCount))}</span>` +
    '</span>'
  el.setAttribute('role', 'button')
  el.setAttribute('aria-label', ariaLabel)
  el.title = ariaLabel
  return el
}

export function expandPersonalSpotCluster(
  map: MapLibreMap,
  spots: PersonalSpot[],
): void {
  if (spots.length === 0) return
  const bounds = new maplibregl.LngLatBounds()
  for (const spot of spots) bounds.extend([spot.lon, spot.lat])
  const ne = bounds.getNorthEast()
  const sw = bounds.getSouthWest()
  const coincident =
    Math.abs(ne.lat - sw.lat) < 1e-6 && Math.abs(ne.lng - sw.lng) < 1e-6
  if (coincident) {
    map.easeTo({
      center: [spots[0]!.lon, spots[0]!.lat],
      zoom: Math.min(map.getZoom() + 1.5, 18),
      duration: 400,
    })
    return
  }
  map.fitBounds(bounds, {
    padding: { top: 88, right: 64, bottom: 88, left: 64 },
    maxZoom: 17,
    duration: 450,
  })
}

export type PersonalMarkerEntry =
  | { kind: 'leaf'; marker: Marker; spot: PersonalSpot }
  | { kind: 'cluster'; marker: Marker; id: string; spots: PersonalSpot[] }

export function renderPersonalSpotMarkers(
  map: MapLibreMap,
  spots: PersonalSpot[],
  onSelect: (spot: PersonalSpot) => void,
  /** Hide the marker under the working pin when coords match. */
  activeLocation?: { lat: number; lon: number } | null,
  entries = new Map<string, PersonalMarkerEntry>(),
  options?: {
    reproject?: boolean
    framingCountLabel?: (id: string) => string
    clusterAriaLabel?: (count: number) => string
    /**
     * Drawn as the active green camera pin and kept out of clusters. The
     * immersive dock has no working pin, so the spot under the tripod is it.
     */
    activeId?: string | null
  },
): Marker[] {
  // Active / working pin is green camera — skip that location's map marker so
  // it never joins a cluster and we avoid doubles with the spot-action pin.
  const visible = spots.filter((spot) => {
    if (
      activeLocation &&
      Math.abs(spot.lat - activeLocation.lat) < 1e-6 &&
      Math.abs(spot.lon - activeLocation.lon) < 1e-6
    ) {
      return false
    }
    return true
  })
  const activeId = options?.activeId ?? null
  const activeSpot = activeId ? visible.find((spot) => spot.id === activeId) : undefined
  const items: PersonalSpotClusterItem[] = clusterPersonalSpots(
    activeSpot ? visible.filter((spot) => spot !== activeSpot) : visible,
    (lngLat) => map.project(lngLat),
  )
  if (activeSpot) items.push({ kind: 'leaf', spot: activeSpot })
  const clusterAriaLabel =
    options?.clusterAriaLabel ?? ((count: number) => `${count} spots`)
  const nextKeys = new Set(
    items.map((item) => (item.kind === 'leaf' ? item.spot.id : item.id)),
  )
  for (const [id, entry] of entries) {
    if (nextKeys.has(id)) continue
    entry.marker.remove()
    entries.delete(id)
  }

  return items.map((item) => {
    if (item.kind === 'leaf') {
      const spot = item.spot
      const updateLabel = (el: HTMLElement) => {
        const count = options?.framingCountLabel?.(spot.id) ?? ''
        el.classList.toggle('personal-spot-marker--active', spot === activeSpot)
        el.querySelector<HTMLElement>('.personal-spot-marker__label')!.dataset.framings = count
        el.setAttribute('aria-label', count ? spot.name + ' · ' + count : spot.name)
      }
      const previous = entries.get(spot.id)
      if (
        previous?.kind === 'leaf' &&
        previous.marker.getElement().parentNode === map.getCanvasContainer() &&
        previous.spot.name === spot.name
      ) {
        if (
          options?.reproject ||
          previous.spot.lon !== spot.lon ||
          previous.spot.lat !== spot.lat
        ) {
          previous.marker.setLngLat([spot.lon, spot.lat])
        }
        previous.spot = spot
        updateLabel(previous.marker.getElement())
        return previous.marker
      }
      previous?.marker.remove()
      const marker = new maplibregl.Marker({
        element: createPersonalSpotMarkerElement(spot),
        anchor: 'center',
        offset: [0, 0],
      })
        .setLngLat([spot.lon, spot.lat])
        .addTo(map)
      const entry: PersonalMarkerEntry = { kind: 'leaf', spot, marker }
      entries.set(spot.id, entry)
      const el = marker.getElement()
      updateLabel(el)
      // Left-click only selects. Right-click must reach the map to place a pin.
      el.addEventListener('click', (event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const current = entries.get(spot.id)
        if (current?.kind !== 'leaf') return
        onSelect(current.spot)
      })
      return marker
    }

    const count = item.spots.length
    const previous = entries.get(item.id)
    if (previous?.kind === 'cluster' && previous.marker.getElement().parentNode === map.getCanvasContainer()) {
      previous.marker.setLngLat([item.lon, item.lat])
      previous.spots = item.spots
      return previous.marker
    }
    previous?.marker.remove()
    const marker = new maplibregl.Marker({
      element: createPersonalSpotClusterElement(
        count,
        clusterAriaLabel(count),
      ),
      anchor: 'center',
      offset: [0, 0],
    })
      .setLngLat([item.lon, item.lat])
      .addTo(map)
    const entry: PersonalMarkerEntry = {
      kind: 'cluster',
      id: item.id,
      spots: item.spots,
      marker,
    }
    entries.set(item.id, entry)
    marker.getElement().addEventListener('click', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      const current = entries.get(item.id)
      if (current?.kind !== 'cluster') return
      expandPersonalSpotCluster(map, current.spots)
    })
    return marker
  })
}

export function fitPersonalSpots(
  map: MapLibreMap,
  spots: PersonalSpot[],
): void {
  if (spots.length === 0) return
  if (spots.length === 1) {
    map.flyTo({
      center: [spots[0]!.lon, spots[0]!.lat],
      zoom: Math.max(map.getZoom(), 13),
      duration: 600,
    })
    return
  }
  const bounds = new maplibregl.LngLatBounds()
  for (const spot of spots) bounds.extend([spot.lon, spot.lat])
  map.fitBounds(bounds, {
    padding: { top: 88, right: 48, bottom: 88, left: 48 },
    maxZoom: 14,
    duration: 600,
  })
}
