import {
  TILE_STORE_DESKTOP_BUDGET_BYTES,
  TILE_STORE_PHONE_BUDGET_BYTES,
} from './tileStore'
import { OPERATE_PHONE_MQ } from './useMatchMedia'

/** Disk budget for stored tiles: phones and low-memory devices get the small one. */
export function tileStoreCapBytes(): number {
  const phone =
    typeof matchMedia === 'function' && matchMedia(OPERATE_PHONE_MQ).matches
  const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return phone || (memoryGb != null && memoryGb <= 4)
    ? TILE_STORE_PHONE_BUDGET_BYTES
    : TILE_STORE_DESKTOP_BUDGET_BYTES
}
