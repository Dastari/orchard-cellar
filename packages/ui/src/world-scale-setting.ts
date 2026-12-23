export type WorldScaleSetting = '1x' | '2x' | 'native';
export const WORLD_SCALE_KEY = 'orchard.video.world-scale';
export const WORLD_SCALE_EVENT = 'orchard:world-scale';
export interface WorldScaleStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

/** The redrawn world art has twice the detail of a map tile, so 1x hides it.
 * Only a player who picks 1x gets it. */
export const DEFAULT_WORLD_SCALE: WorldScaleSetting = '2x';

export function readWorldScale(storage: WorldScaleStorage | undefined = typeof localStorage === 'undefined' ? undefined : localStorage): WorldScaleSetting {
  const value = storage?.getItem(WORLD_SCALE_KEY);
  return value === '1x' || value === '2x' || value === 'native' ? value : DEFAULT_WORLD_SCALE;
}
export function worldScaleSettingLabel(policy: WorldScaleSetting): string {
  return policy === 'native' ? 'Native' : policy === '2x' ? '2×' : '1×';
}
export function changeWorldScale(policy: WorldScaleSetting, storage: WorldScaleStorage = localStorage): void {
  storage.setItem(WORLD_SCALE_KEY, policy);
  window.dispatchEvent(new CustomEvent(WORLD_SCALE_EVENT, { detail: policy }));
}
