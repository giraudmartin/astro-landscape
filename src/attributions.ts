/**
 * In-app credit lines for third-party content/data.
 * Keep in sync with docs/THIRD_PARTY_ATTRIBUTIONS.md when adding assets.
 */
export type AttributionEntry = {
  id: string
  /** i18n key of the display name (settings.attr.*). */
  nameKey: string
  /** Licence / credit line — kept in the original (English) legal wording. */
  credit: string
  url?: string
  license?: { name: string; url: string }
}

export const APP_ATTRIBUTIONS: readonly AttributionEntry[] = [
  {
    id: 'namib',
    nameKey: 'settings.attr.namib',
    credit: 'Rendered from Namibian Desert Dry Trees Vegetation Scan Pack 12 by Adriano Valentini.',
    url: 'https://www.fab.com/listings/d176686c-93c5-483e-9806-168e7afd4a7e',
    license: { name: 'Fab Standard', url: 'https://www.fab.com/eula' },
  },
  {
    id: 'hyg',
    nameKey: 'settings.attr.hyg',
    credit:
      'Bright-star catalog from HYG Database v4.1 (Astronexus), mag ≤ 6 with an extension to mag 7 for the immersive sky. Licensed under CC BY-SA 4.0 — share-alike applies to adapted catalog extracts.',
    url: 'https://github.com/astronexus/HYG-Database',
  },
  {
    id: 'gaia',
    nameKey: 'settings.attr.gaia',
    credit: 'Polar scope data from ESA’s Gaia mission, processed by the Gaia Data Processing and Analysis Consortium (DPAC). Gaia Collaboration, Gaia DR3 (2023).',
    url: 'https://www.cosmos.esa.int/web/gaia/dr3',
  },
  {
    id: 'openngc',
    nameKey: 'settings.attr.openngc',
    credit:
      'Messier + bright/named NGC/IC subset from OpenNGC (Mattia Verga). Licensed under CC BY-SA 4.0.',
    url: 'https://github.com/mattiaverga/OpenNGC',
  },
  {
    id: 'constellations',
    nameKey: 'settings.attr.constellations',
    credit:
      'IAU 88 constellation designations (public domain). Stick-figure geometry derived from Alan MacRobert / Dominic Ford figures (CC BY 4.0).',
    url: 'https://www.iau.org/public/themes/constellations/',
  },
  {
    id: 'viirs-cog',
    nameKey: 'settings.attr.viirs',
    credit:
      'Zenith SQM and plan-map coloured PL overlay from EOG VIIRS VNL 2024 (~500 m, CC BY 4.0 via OpenLandMap/Zenodo). Spot Bortle uses the First Rig / Duriscoe zenith kernel; the map overlay false-colours the same radiance COG (not World Atlas). Cite Elvidge et al. 2021 and Earth Observation Group / Payne Institute. Estimate only — not a ground SQM. Method: docs/LIGHT_POLLUTION.md.',
    url: 'https://doi.org/10.5281/zenodo.17294744',
  },
  {
    id: 'nasa-black-marble',
    nameKey: 'settings.attr.blackMarble',
    credit:
      'Globe night-lights: NASA Black Marble / VIIRS via NASA GIBS. Open NASA Earth science data — attribute NASA; do not imply NASA endorsement. Plan-map coloured PL overlay uses the VIIRS COG (see Bortle / zenith SQM), not Black Marble.',
    url: 'https://blackmarble.gsfc.nasa.gov/',
  },
  {
    id: 'nasa-milky-way',
    nameKey: 'settings.attr.milkyWay',
    credit:
      'Immersive Milky Way backdrop based on NASA SVS #4851 (All-Sky Milky Way Mosaic / Gaia + MSS). Enhanced with additional nebulae from Martin Giraud photographs. NASA Earth science data — attribute NASA; do not imply NASA endorsement.',
    url: 'https://svs.gsfc.nasa.gov/4851/',
  },
  {
    id: 'eso-m33',
    nameKey: 'settings.attr.esoM33',
    credit:
      'ESO. VST snaps a very detailed view of the Triangulum Galaxy (eso1424a). Reprojected to the J2000 sky map and converted to linear RGB. The reduced-star version also attenuates point sources and softens the edges.',
    url: 'https://www.eso.org/public/images/eso1424a/',
    license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
  },
  {
    id: 'mapterhorn',
    nameKey: 'settings.attr.mapterhorn',
    credit: 'Terrain DEM tiles © Mapterhorn.',
    url: 'https://mapterhorn.com/attribution',
  },
  {
    id: 'esri-imagery',
    nameKey: 'settings.attr.esri',
    credit:
      'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community.',
  },
  {
    id: 'openstreetmap',
    nameKey: 'settings.attr.osm',
    credit:
      'Water polygons via VersaTiles © OpenStreetMap contributors (ODbL). Basemap labels and 3D buildings © OpenFreeMap © OpenMapTiles © OpenStreetMap contributors (ODbL). Place search via Photon (Komoot) on OpenStreetMap data — fair-use of the public photon.komoot.io API.',
    url: 'https://www.openstreetmap.org/copyright',
  },
  {
    id: 'open-meteo',
    nameKey: 'settings.attr.openMeteo',
    credit:
      'Hourly forecast and recent archive weather from Open-Meteo (CC BY 4.0). Estimate only — not a substitute for official aviation / marine forecasts.',
    url: 'https://open-meteo.com/',
  },
  {
    id: 'maplibre',
    nameKey: 'settings.attr.maplibre',
    credit: 'Map rendering powered by MapLibre GL JS (BSD).',
    url: 'https://maplibre.org/',
  },
  {
    id: 'time-zones',
    nameKey: 'settings.attr.timeZones',
    credit:
      'Timezone boundaries via tzf-wasm (MIT) and timezone-boundary-builder (Evan Siroky), derived from OpenStreetMap. ODbL: commercial use is allowed. The timezone database stays under ODbL. Sphere’s own code is separate.',
    url: 'https://github.com/evansiroky/timezone-boundary-builder',
    license: { name: 'ODbL', url: 'https://opendatacommons.org/licenses/odbl/' },
  },
]
