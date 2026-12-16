import { civilDateFromUtc } from '../celestial'
import { t } from '../i18n'
import {
  DEFAULT_FOCAL_LENGTH_MM,
  DEFAULT_FRAME_ROLL_DEG,
  DEFAULT_ORIENTATION,
  DEFAULT_SENSOR_FORMAT,
} from '../lensFov'
import {
  createPersonalFraming,
  formatCivilLocalTimestamp,
  type PersonalFraming,
} from '../personalFramings'
import {
  createPersonalSpot,
  PERSONAL_SPOTS_STORAGE_KEY,
  type PersonalSpot,
} from '../personalSpots'
import { TRIPOD_HEIGHT_M } from '../presets'
import {
  DEMO_FRAMING_NOTE,
  DEMO_SEEDED_STORAGE_KEY,
  shouldSeedDemo,
} from './seedDemoRules'
import { hasSeenOnboardingIntro } from './storage'
import { TOUR_DEMO_SPOT, tourDemoUtcMs } from './tourDemoSpot'

export type DemoSeed = {
  spot: PersonalSpot
  framing: PersonalFraming
}

export function buildDemoSpot(): PersonalSpot {
  return createPersonalSpot({
    name: t('onboarding.tour.spotName'),
    lat: TOUR_DEMO_SPOT.lat,
    lon: TOUR_DEMO_SPOT.lon,
    heightM: TOUR_DEMO_SPOT.heightM,
    bearingDeg: TOUR_DEMO_SPOT.bearingDeg,
    pitchDeg: TOUR_DEMO_SPOT.pitchDeg,
  })
}

/** Night composition at the Mirador (Milky Way over the valley). */
export function buildDemoFraming(spot: PersonalSpot): PersonalFraming {
  const utcMs = tourDemoUtcMs()
  return createPersonalFraming({
    name: t('onboarding.tour.exampleFramingName'),
    lat: spot.lat,
    lon: spot.lon,
    peakUtc: new Date(utcMs).toISOString(),
    peakLocal: formatCivilLocalTimestamp(utcMs, spot.lat, spot.lon),
    localDate: civilDateFromUtc(utcMs, { lat: spot.lat, lon: spot.lon }),
    spotId: spot.id,
    spotName: spot.name,
    heightM: spot.heightM,
    view: {
      frameMode: 'dslr',
      focalMm: DEFAULT_FOCAL_LENGTH_MM,
      orientation: DEFAULT_ORIENTATION,
      sensorFormat: DEFAULT_SENSOR_FORMAT,
      frameRollDeg: DEFAULT_FRAME_ROLL_DEG,
      bearingDeg: TOUR_DEMO_SPOT.bearingDeg,
      pitchDeg: TOUR_DEMO_SPOT.pitchDeg,
      eyeHeightM: TRIPOD_HEIGHT_M,
      panorama: null,
      timelapse: null,
    },
    source: 'manual',
    note: DEMO_FRAMING_NOTE,
  })
}

/** StrictMode runs state initializers twice; both calls must agree. */
let seedResult: { value: DemoSeed | null } | null = null

/**
 * First visit only: hand the user the Mirador spot + an example framing so
 * the map has something to explore. Marks the seed flag immediately.
 */
export function seedDemoIfFirstLaunch(): DemoSeed | null {
  seedResult ??= { value: computeDemoSeed() }
  return seedResult.value
}

function computeDemoSeed(): DemoSeed | null {
  if (typeof window === 'undefined') return null
  let store: Storage
  try {
    store = window.localStorage
  } catch {
    return null
  }
  let hasSpotsData = true
  let alreadySeeded = true
  try {
    hasSpotsData = store.getItem(PERSONAL_SPOTS_STORAGE_KEY) != null
    alreadySeeded = store.getItem(DEMO_SEEDED_STORAGE_KEY) != null
  } catch {
    return null
  }
  if (
    !shouldSeedDemo({
      introSeen: hasSeenOnboardingIntro(),
      hasSpotsData,
      alreadySeeded,
    })
  ) {
    return null
  }
  try {
    store.setItem(DEMO_SEEDED_STORAGE_KEY, '1')
  } catch {
    // Can't persist the flag: skip rather than reseed on every load.
    return null
  }
  const spot = buildDemoSpot()
  return { spot, framing: buildDemoFraming(spot) }
}
