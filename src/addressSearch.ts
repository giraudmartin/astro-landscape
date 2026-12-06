export type AddressSearchResult = {
  label: string
  lat: number
  lon: number
  bbox: [number, number, number, number] | null
  /** Photon / OSM class when available (city, street, peak, …). */
  kind?: string
}

/** Photon / GeocodeJSON feature properties we care about. */
type PhotonProperties = {
  name?: string
  housenumber?: string
  street?: string
  district?: string
  city?: string
  county?: string
  state?: string
  country?: string
  postcode?: string
  /** Photon coarse type: city | street | locality | house | district | county | state | country | other */
  type?: string
  osm_key?: string
  osm_value?: string
  /** Photon extent: [minLon, maxLat, maxLon, minLat] */
  extent?: [number, number, number, number]
}

type PhotonFeature = {
  type?: string
  geometry?: {
    type?: string
    coordinates?: [number, number] | number[]
  }
  properties?: PhotonProperties
}

type PhotonResponse = {
  type?: string
  features?: PhotonFeature[]
}

type RankedHit = AddressSearchResult & {
  /** Lower = better (Google-like place prominence). */
  rank: number
  /** Stable tie-break: Photon's original order. */
  order: number
}

/** Build a single-line label from Photon GeocodeJSON properties. */
export function formatPhotonLabel(props: PhotonProperties): string {
  const streetLine = [props.housenumber, props.street]
    .filter((p): p is string => Boolean(p?.trim()))
    .join(' ')
    .trim()
  const parts = [
    props.name?.trim(),
    streetLine || null,
    props.postcode?.trim(),
    props.district?.trim(),
    props.city?.trim(),
    props.county?.trim(),
    props.state?.trim(),
    props.country?.trim(),
  ].filter((p): p is string => Boolean(p))

  // Drop consecutive duplicates (e.g. name === city for "Berlin").
  const deduped: string[] = []
  for (const part of parts) {
    if (
      deduped.length === 0 ||
      deduped[deduped.length - 1].toLowerCase() !== part.toLowerCase()
    ) {
      deduped.push(part)
    }
  }
  return deduped.join(', ')
}

function extentToBbox(
  extent: [number, number, number, number] | undefined,
): [number, number, number, number] | null {
  if (!extent || extent.length !== 4) return null
  const [minLon, maxLat, maxLon, minLat] = extent.map(Number)
  if (![minLon, maxLat, maxLon, minLat].every(Number.isFinite)) return null
  // AddressSearchResult bbox: [west, south, east, north]
  return [minLon, minLat, maxLon, maxLat]
}

/**
 * Prominence score for Google-like ordering.
 * Settlements and named natural features beat streets, stops, and shops —
 * independent of map center (search is always worldwide).
 */
export function photonProminenceRank(props: PhotonProperties): number {
  const key = (props.osm_key ?? '').toLowerCase()
  const value = (props.osm_value ?? '').toLowerCase()
  const type = (props.type ?? '').toLowerCase()
  const tag = `${key}/${value}`

  // Named settlements / admin places.
  if (
    type === 'city' ||
    type === 'country' ||
    type === 'state' ||
    type === 'county' ||
    (key === 'place' &&
      [
        'city',
        'town',
        'village',
        'municipality',
        'borough',
        'suburb',
        'quarter',
      ].includes(value)) ||
    (key === 'boundary' && value === 'administrative')
  ) {
    return 0
  }

  // Famous outdoor landmarks this app cares about.
  if (
    (key === 'natural' &&
      ['peak', 'volcano', 'ridge', 'saddle', 'cliff', 'glacier'].includes(
        value,
      )) ||
    tag === 'tourism/attraction' ||
    tag === 'leisure/nature_reserve' ||
    tag === 'boundary/national_park' ||
    tag === 'boundary/protected_area'
  ) {
    return 1
  }

  // Broader named places / regions.
  if (
    type === 'locality' ||
    type === 'district' ||
    key === 'place' ||
    (key === 'natural' &&
      ['bay', 'cape', 'beach', 'wood', 'forest', 'water'].includes(value)) ||
    key === 'waterway'
  ) {
    return 2
  }

  if (key === 'tourism' || key === 'historic' || key === 'leisure') {
    return 3
  }

  // Highway furniture (stops, signs) is not a "street" — bury with POIs.
  if (
    key === 'highway' &&
    [
      'bus_stop',
      'platform',
      'milestone',
      'motorway_junction',
      'traffic_signals',
      'crossing',
      'give_way',
      'stop',
    ].includes(value)
  ) {
    return 6
  }

  // Named roads after places.
  if (type === 'street' || key === 'highway') {
    return 5
  }

  // Houses, POIs, shops — last.
  if (
    type === 'house' ||
    key === 'building' ||
    key === 'amenity' ||
    key === 'shop' ||
    key === 'office' ||
    key === 'aeroway' ||
    key === 'information'
  ) {
    return 6
  }

  return 4
}

/** How well the Photon name matches the typed query (lower = better). */
export function photonNameMatchRank(
  query: string,
  props: PhotonProperties,
): number {
  const q = query.trim().toLowerCase()
  if (!q) return 2
  const name = (props.name ?? '').trim().toLowerCase()
  if (!name) return 3
  if (name === q) return 0
  // "Monte Fitz Roy" / "Chamonix-Mont-Blanc" still count as strong hits.
  if (
    name.startsWith(q) ||
    name.includes(` ${q}`) ||
    name.includes(`-${q}`) ||
    name.endsWith(` ${q}`)
  ) {
    return 1
  }
  if (name.includes(q)) return 2
  return 3
}

/** Sort hits: settlements / peaks first, streets last; Photon order as tie-break. */
export function sortByPlaceProminence(
  results: RankedHit[],
): AddressSearchResult[] {
  return [...results]
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map(({ rank: _rank, order: _order, ...hit }) => hit)
}

/** Map Photon GeoJSON features → AddressSearchResult (exported for unit tests). */
export function parsePhotonFeatures(
  data: PhotonResponse | PhotonFeature[] | unknown,
  query = '',
): AddressSearchResult[] {
  const features = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as PhotonResponse).features)
      ? (data as PhotonResponse).features!
      : null
  if (!features) return []

  const ranked: RankedHit[] = []
  features.forEach((feature, order) => {
    const coords = feature?.geometry?.coordinates
    if (!coords || coords.length < 2) return
    const lon = Number(coords[0])
    const lat = Number(coords[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return
    const props = feature.properties ?? {}
    const label = formatPhotonLabel(props)
    if (!label) return
    const prominence = photonProminenceRank(props)
    const nameMatch = photonNameMatchRank(query, props)
    // Name match is secondary to place class so "Chamonix" town still
    // beats a same-named bus stop even when both match the query string.
    const rank = prominence * 10 + nameMatch
    const kind =
      props.osm_value?.trim() ||
      props.type?.trim() ||
      props.osm_key?.trim() ||
      undefined
    ranked.push({
      label,
      lat,
      lon,
      bbox: extentToBbox(props.extent),
      kind,
      rank,
      order,
    })
  })

  return sortByPlaceProminence(ranked)
}

/**
 * Photon (Komoot) place search — direct browser call to photon.komoot.io.
 * Always worldwide: never Photon's `bbox`, `lat`, or `lon` bias, and never
 * client distance re-rank (those buried famous places behind local streets).
 * Client re-ranks by OSM place prominence (cities / peaks before streets).
 */
export async function searchAddresses(
  query: string,
  options?: {
    limit?: number
    signal?: AbortSignal
    /** Ignored — kept so older call sites compile; search is always global. */
    viewbox?: [number, number, number, number] | null
    /** Ignored — kept so older call sites compile; search is always global. */
    near?: { lat: number; lon: number } | null
    /** Photon `lang` (e.g. fr / en). */
    lang?: string | null
  },
): Promise<AddressSearchResult[]> {
  const q = query.trim()
  if (q.length < 3) return []

  const limit = options?.limit ?? 5
  // Extra hits so type re-rank can surface peaks / towns that Photon lists late.
  const fetchLimit = Math.min(20, Math.max(limit * 3, 12))

  const url = new URL('https://photon.komoot.io/api/')
  url.searchParams.set('q', q)
  url.searchParams.set('limit', String(fetchLimit))
  const lang = options?.lang?.trim()
  if (lang) url.searchParams.set('lang', lang)

  const response = await fetch(url.toString(), {
    headers: {
      Accept: 'application/json',
    },
    signal: options?.signal,
  })
  if (!response.ok) {
    throw new Error(`Address search failed (${response.status})`)
  }

  const data = (await response.json()) as PhotonResponse
  return parsePhotonFeatures(data, q).slice(0, limit)
}
