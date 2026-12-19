# Third-party attributions

Keep in sync with `src/attributions.ts` (Settings panel on the map).
Celestial catalog build notes: `public/catalogs/ATTRIBUTION.md`.

## HYG (stars)

- **What**: Bright-star positions / magnitudes in the night sky and globe.
- **Source**: [HYG Database v4.1](https://github.com/astronexus/HYG-Database) (Astronexus), mag ≤ 6 extract (`hygBrightStars.ts` / `catalogs/stars.json`).
- **License**: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

## OpenNGC (deep sky)

- **What**: Messier + bright/named NGC/IC subset for search / overlays.
- **Source**: [OpenNGC](https://github.com/mattiaverga/OpenNGC) (Mattia Verga).
- **License**: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

## Constellations

- **What**: IAU 88 names + stick-figure geometry.
- **Source**: IAU designations (public domain); geometry derived from Alan MacRobert / Dominic Ford figures.
- **License**: Designations public domain; geometry [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## VIIRS radiance COG (Bortle / zenith SQM)

- **What**: Hosted VIIRS VNL radiance COG → First Rig zenith SQM → Bortle.
- **Shipped**: `public/light-pollution/viirs-vnl-2024-500m.cog.tif` (~500 m, year 2024) from Zenodo [10.5281/zenodo.17294744](https://doi.org/10.5281/zenodo.17294744) (OpenLandMap / Hengl mirror of EOG VNL `average_masked`, **CC BY 4.0**).
- **Cite**: Elvidge et al. 2021 (Remote Sensing 13(5):922); Earth Observation Group / Payne Institute; Hengl 2025 Zenodo mirror.
- **Override**: `VITE_LIGHT_POLLUTION_COG_URL`.
- **Legacy**: `npm run build:viirs-bortle` GIBS Black Marble ~0.05° proxy is **not** used for zenith (too coarse).
- **Note**: Method + resolution audit in `docs/LIGHT_POLLUTION.md`. Not an on-site SQM.

## NASA Black Marble / VIIRS (map overlay)

- **What**: Night lights overlay on the MapLibre globe/map.
- **Source**: NASA Black Marble via [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/).
- **Terms**: NASA Earth science data — open for commercial use with attribution; do **not** imply NASA endorsement.
- **Fallback**: If the COG is missing, Bortle is estimated from live Black Marble tiles.

## NASA SVS #4851 Milky Way (+ photo nebulae)

- **What**: Immersive night-sky Milky Way tile set (`public/sky/tiles/milkyway`).
- **Base**: [NASA SVS #4851](https://svs.gsfc.nasa.gov/4851/) All-Sky Milky Way Mosaic (Gaia + MSS), equirect J2000.
- **Enhancement**: Additional nebulae composited from Martin Giraud photographs onto the NASA linear HDR master.
- **Terms**: NASA Earth science data — attribute NASA; do **not** imply NASA endorsement.

## Triangulum Galaxy (M33) · ESO

[VST snaps a very detailed view of the Triangulum Galaxy (eso1424a)](https://www.eso.org/public/images/eso1424a/) by ESO is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The 32K layers use the ESO publication TIFF, reprojected from its embedded astrometry to the NASA J2000 equirectangular frame and converted to linear RGB. The reduced-star layer also attenuates point sources and feathers the edges. When publishing the composite, keep the full credit “ESO” visibly associated with M33 and link to the source and licence per the [ESO usage guidelines](https://www.eso.org/public/outreach/copyright/).

## Mapterhorn

- Terrain DEM tiles — see [Mapterhorn attribution](https://mapterhorn.com/attribution).

## Esri World Imagery

- Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community.

## OpenStreetMap / OpenFreeMap / Photon

- Plan basemap labels and optional decorative 3D buildings via [OpenFreeMap](https://openfreemap.org/), © [OpenMapTiles](https://openmaptiles.org/), © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).
- Place search via [Photon](https://photon.komoot.io/) (Komoot) on OpenStreetMap data — fair use of the public API; availability is not guaranteed.

## Open-Meteo

- Forecast + recent archive weather — [Open-Meteo](https://open-meteo.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).

## MapLibre GL JS

- Map rendering — [MapLibre](https://maplibre.org/) (BSD).

## Time zones

- Boundaries via [tzf-wasm](https://github.com/ringsaturn/tzf-wasm) (MIT) and [timezone-boundary-builder](https://github.com/evansiroky/timezone-boundary-builder) (Evan Siroky), derived from OpenStreetMap.
- Data license: [ODbL](https://opendatacommons.org/licenses/odbl/). Commercial use of Sphere is allowed. The timezone database stays under ODbL. Sphere’s own code is separate.
- Update the polygons with `npm install tzf-wasm@latest`, then rebuild. The in-app cache key is that package version.
