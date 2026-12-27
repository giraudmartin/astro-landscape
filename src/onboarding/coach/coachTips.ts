/**
 * Contextual coach cards (map and immersive). Each tip fires on its own the
 * first time the user approaches the feature; once painted on screen it is
 * marked seen and never returns (until Settings → Replay guidance).
 */

export const PANEL_TIPS = ['alignment', 'foreground', 'panorama', 'timelapse', 'movement'] as const
export type PanelTipId = (typeof PANEL_TIPS)[number]
export type CoachTipId = PanelTipId
  | 'marker'
  | 'spots'
  | 'framings'
  | 'pl'
  | 'viewfinder'
  | 'modes'
  | 'quality'
  | 'sky'
  | 'weather'
  | 'save'

/** Where a tip may show: map tips stay parked in immersive and vice versa. */
export type CoachScope = 'map' | 'immersive'

export type CoachSide = 'left' | 'right' | 'below'

export type CoachTipDef = {
  id: CoachTipId
  scope: CoachScope
  /** `data-tour-anchor` values, first visible wins (open panel, then its trigger). */
  anchor: string | readonly string[]
  /** `data-tour-panel` used instead of the anchor while that panel is open. */
  panel?: string
  /** Preferred side of the anchor for the card (desktop / laptop). */
  side: CoachSide
  /** Extra px between anchor and card (radial spokes around the marker). */
  gap: number
}

export const COACH_TIPS: Readonly<Record<CoachTipId, CoachTipDef>> = {
  movement: { id: 'movement', scope: 'immersive', anchor: 'move-pad', side: 'left', gap: 14 },
  alignment: { id: 'alignment', scope: 'immersive', anchor: 'alignment', side: 'left', gap: 14 },
  foreground: { id: 'foreground', scope: 'immersive', anchor: 'foreground', side: 'left', gap: 14 },
  panorama: { id: 'panorama', scope: 'immersive', anchor: 'panorama', side: 'right', gap: 14 },
  timelapse: { id: 'timelapse', scope: 'immersive', anchor: 'timelapse', side: 'right', gap: 14 },
  // Immersive spoke reaches ~92px right of the pin center (App.css radial).
  marker: {
    id: 'marker',
    scope: 'map',
    anchor: 'spot-marker',
    side: 'right',
    gap: 104,
  },
  spots: {
    id: 'spots',
    scope: 'map',
    anchor: 'my-spots',
    panel: 'my-spots-rail',
    side: 'left',
    gap: 14,
  },
  framings: {
    id: 'framings',
    scope: 'map',
    anchor: 'framings',
    panel: 'framings-rail',
    side: 'left',
    gap: 14,
  },
  pl: { id: 'pl', scope: 'map', anchor: 'pl-control', side: 'left', gap: 14 },
  viewfinder: {
    id: 'viewfinder',
    scope: 'immersive',
    anchor: ['vf-lens', 'vf-capsule'],
    side: 'below',
    gap: 14,
  },
  modes: {
    id: 'modes',
    scope: 'immersive',
    anchor: 'vf-modes',
    side: 'below',
    gap: 14,
  },
  quality: {
    id: 'quality',
    scope: 'immersive',
    anchor: 'vf-float-quality',
    side: 'left',
    gap: 14,
  },
  sky: {
    id: 'sky',
    scope: 'immersive',
    anchor: 'vf-float-sky',
    side: 'left',
    gap: 14,
  },
  weather: {
    id: 'weather',
    scope: 'immersive',
    anchor: ['vf-float-weather', 'vf-weather'],
    side: 'left',
    gap: 14,
  },
  save: {
    id: 'save',
    scope: 'immersive',
    anchor: 'immersive-save',
    side: 'left',
    gap: 14,
  },
}

export const COACH_TIP_IDS: readonly CoachTipId[] = [
  'marker',
  'spots',
  'framings',
  'pl',
  'viewfinder',
  'modes',
  'quality',
  'sky',
  'weather',
  'save',
  ...PANEL_TIPS,
]

export function isPanelTip(id: CoachTipId): id is PanelTipId {
  return PANEL_TIPS.some(tip => tip === id)
}

export function coachTipIdsForScope(scope: CoachScope): CoachTipId[] {
  return COACH_TIP_IDS.filter((id) => COACH_TIPS[id].scope === scope)
}

export function isCoachTipId(value: unknown): value is CoachTipId {
  return (
    typeof value === 'string' &&
    (COACH_TIP_IDS as readonly string[]).includes(value)
  )
}

/** Marker radial actions explained in the marker card. */
export const COACH_MARKER_ACTIONS = [
  'street',
  'immersive',
  'skyFlat',
  'edit',
] as const

export type CoachMarkerAction = (typeof COACH_MARKER_ACTIONS)[number]
