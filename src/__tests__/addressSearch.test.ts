import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  formatPhotonLabel,
  parsePhotonFeatures,
  photonProminenceRank,
  searchAddresses,
} from '../addressSearch'

describe('photonProminenceRank', () => {
  it('ranks towns and peaks above streets and bus stops', () => {
    expect(
      photonProminenceRank({
        osm_key: 'place',
        osm_value: 'town',
        type: 'city',
      }),
    ).toBeLessThan(
      photonProminenceRank({
        osm_key: 'highway',
        osm_value: 'residential',
        type: 'street',
      }),
    )
    expect(
      photonProminenceRank({
        osm_key: 'natural',
        osm_value: 'peak',
        type: 'other',
      }),
    ).toBeLessThan(
      photonProminenceRank({
        osm_key: 'highway',
        osm_value: 'bus_stop',
        type: 'house',
      }),
    )
  })
})

describe('formatPhotonLabel', () => {
  it('joins address parts and drops consecutive duplicates', () => {
    expect(
      formatPhotonLabel({
        name: 'Berlin',
        city: 'Berlin',
        state: 'Berlin',
        country: 'Germany',
      }),
    ).toBe('Berlin, Germany')

    expect(
      formatPhotonLabel({
        name: 'Brandenburg Gate',
        housenumber: '1',
        street: 'Pariser Platz',
        postcode: '10117',
        city: 'Berlin',
        country: 'Germany',
      }),
    ).toBe('Brandenburg Gate, 1 Pariser Platz, 10117, Berlin, Germany')
  })
})

describe('parsePhotonFeatures', () => {
  it('maps GeoJSON features to AddressSearchResult with extent bbox', () => {
    const results = parsePhotonFeatures({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [13.39, 52.52] },
          properties: {
            name: 'Berlin',
            country: 'Germany',
            type: 'city',
            osm_key: 'place',
            osm_value: 'city',
            extent: [13.08, 52.67, 13.76, 52.33],
          },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [NaN, 1] },
          properties: { name: 'Bad' },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [0, 0] },
          properties: {},
        },
      ],
    })

    expect(results).toEqual([
      {
        label: 'Berlin, Germany',
        lat: 52.52,
        lon: 13.39,
        bbox: [13.08, 52.33, 13.76, 52.67],
        kind: 'city',
      },
    ])
  })

  it('puts Chamonix town before a same-named local bus stop', () => {
    const results = parsePhotonFeatures(
      {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [5.07, 45.72] },
            properties: {
              name: 'Chamonix',
              street: 'Rue de France',
              postcode: '69124',
              city: 'Colombier',
              country: 'France',
              type: 'house',
              osm_key: 'highway',
              osm_value: 'bus_stop',
            },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [6.87, 45.92] },
            properties: {
              name: 'Chamonix-Mont-Blanc',
              postcode: '74400',
              country: 'France',
              type: 'city',
              osm_key: 'place',
              osm_value: 'town',
            },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-74.22, 40.37] },
            properties: {
              name: 'Chamonix Lane',
              country: "États-Unis d'Amérique",
              type: 'street',
              osm_key: 'highway',
              osm_value: 'residential',
            },
          },
        ],
      },
      'Chamonix',
    )

    expect(results.map((r) => r.label)).toEqual([
      'Chamonix-Mont-Blanc, 74400, France',
      'Chamonix Lane, États-Unis d\'Amérique',
      'Chamonix, Rue de France, 69124, Colombier, France',
    ])
  })

  it('surfaces Monte Fitz Roy peak above streets and shops', () => {
    const results = parsePhotonFeatures(
      {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-67.52, -46.45] },
            properties: {
              name: 'FITZ ROY INMOBILIARIA',
              street: 'Avenida Independencia',
              city: 'Caleta Olivia',
              country: 'Argentina',
              type: 'house',
              osm_key: 'office',
              osm_value: 'estate_agent',
            },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-67.25, -47.02] },
            properties: {
              name: 'Doble vía Fitz Roy',
              country: 'Argentina',
              type: 'street',
              osm_key: 'highway',
              osm_value: 'trunk',
            },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-73.04, -49.27] },
            properties: {
              name: 'Monte Fitz Roy',
              country: 'Argentina',
              type: 'other',
              osm_key: 'natural',
              osm_value: 'peak',
            },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-67.25, -47.03] },
            properties: {
              name: 'Fitz Roy',
              country: 'Argentina',
              type: 'city',
              osm_key: 'place',
              osm_value: 'village',
            },
          },
        ],
      },
      'Fitz Roy',
    )

    expect(results.map((r) => r.label)).toEqual([
      'Fitz Roy, Argentina',
      'Monte Fitz Roy, Argentina',
      'Doble vía Fitz Roy, Argentina',
      'FITZ ROY INMOBILIARIA, Avenida Independencia, Caleta Olivia, Argentina',
    ])
  })
})

describe('searchAddresses', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('calls Photon globally with no lat/lon/bbox bias', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [15.29, -24.76] },
            properties: {
              name: 'Deadvlei',
              country: 'Namibia',
              type: 'other',
              osm_key: 'tourism',
              osm_value: 'attraction',
            },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [2.35, 48.86] },
            properties: {
              name: 'Paris',
              country: 'France',
              type: 'city',
              osm_key: 'place',
              osm_value: 'city',
            },
          },
        ],
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const results = await searchAddresses('dea', {
      limit: 5,
      // Legacy args must be ignored — search stays worldwide.
      near: { lat: 48.86, lon: 2.35 },
      viewbox: [2.2, 48.7, 2.5, 49.0],
      lang: 'fr',
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const calledUrl = String(fetchMock.mock.calls[0][0])
    expect(calledUrl).toContain('https://photon.komoot.io/api/')
    expect(calledUrl).toContain('q=dea')
    expect(calledUrl).toContain('lang=fr')
    expect(calledUrl).not.toContain('lat=')
    expect(calledUrl).not.toContain('lon=')
    expect(calledUrl).not.toContain('bbox=')
    expect(calledUrl).not.toContain('nominatim')

    // Photon order kept when both are place-class hits; no distance re-rank.
    expect(results.map((r) => r.label)).toEqual([
      'Paris, France',
      'Deadvlei, Namibia',
    ])
  })

  it('returns [] for short queries and throws on HTTP errors', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(searchAddresses('ab')).resolves.toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()

    fetchMock.mockResolvedValue({ ok: false, status: 429 })
    await expect(searchAddresses('paris')).rejects.toThrow(
      'Address search failed (429)',
    )
  })
})
