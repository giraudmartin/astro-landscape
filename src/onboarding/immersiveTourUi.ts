export type ImmersiveScenePanelId = 'quality' | 'sky' | 'weather'

/** Réglages / Météo float panels share one bus so popovers never stack. */
export const OPEN_SCENE_PANEL_EVENT = 'astro-planner:open-scene-panel'
export const CLOSE_CELESTIAL_SEARCH_EVENT = 'astro-planner:close-celestial-search'

export function openImmersiveScenePanel(
  panel: ImmersiveScenePanelId | null,
): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent(OPEN_SCENE_PANEL_EVENT, { detail: { panel } }),
  )
}
