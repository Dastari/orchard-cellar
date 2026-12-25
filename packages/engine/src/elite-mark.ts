import { BOSS_EFFECTS, drawBossCell, type BossSheetSource } from './boss-art.js';

/**
 * What tells an elite from an ordinary monster (wiki: Systems/Bosses): a crest over its head and a ring round its feet, both
 * in the colours of the one ability it has more. They are laid over any monster, whatever it is drawn from.
 */
export const ELITE_MARKS = ['stone', 'horn', 'frost', 'mirror', 'rage'] as const;
export type EliteMark = typeof ELITE_MARKS[number];
/** By the added ability, without `combat_ability:`. */
const MARK_OF: Readonly<Record<string, EliteMark>> = { elite_stone_shield: 'stone', elite_stomp: 'stone', elite_call_help: 'horn', elite_frost_trail: 'frost', elite_reflect_shots: 'mirror', elite_enrage: 'rage' };
export const eliteMarkOf = (ability: string): EliteMark | undefined => { const slug = ability.replace(/^combat_ability:/u, ''); return Object.hasOwn(MARK_OF, slug) ? MARK_OF[slug] : undefined; };

/** The ring that fits round feet of this width. */
export const ringSize = (width: number): 's' | 'm' | 'l' => width <= 24 ? 's' : width <= 44 ? 'm' : 'l';
const frameAt = (clip: string, seconds: number): number => Math.floor(seconds * (BOSS_EFFECTS.clips[clip]?.fps ?? 8));

export interface EliteView { readonly cameraX: number; readonly cameraY: number; readonly zoom: number; readonly sheets?: BossSheetSource }
/** Drawn on the ground, under the monster. */
export function drawEliteRing(context: CanvasRenderingContext2D, mark: EliteMark, x: number, y: number, width: number, seconds: number, view: EliteView): boolean {
  const clip = `ring_${mark}_${ringSize(width)}`;
  return drawBossCell(context, BOSS_EFFECTS, clip, frameAt(clip, seconds), x, y, view.cameraX, view.cameraY, view.zoom, false, view.sheets);
}
/** Drawn after the monster. `height` is how high it reaches above its feet; the crest floats a little over that. */
export function drawEliteCrest(context: CanvasRenderingContext2D, mark: EliteMark, x: number, y: number, height: number, seconds: number, view: EliteView,
  now: { readonly shieldStones?: number } = {}): boolean {
  const clip = `crest_${mark}`, floats = Math.round(Math.sin(seconds * 2.4));
  // The shield is seen: so many stones as it still has go round it.
  for (let index = 0; index < (now.shieldStones ?? 0); index += 1) {
    const turn = seconds * 2.2 + index * Math.PI * 2 / 3, reach = Math.max(14, height * 0.42);
    drawBossCell(context, BOSS_EFFECTS, 'shield_stone', frameAt('shield_stone', seconds) + index, x + Math.cos(turn) * reach, y - height * 0.45 + Math.sin(turn) * reach * 0.38, view.cameraX, view.cameraY, view.zoom, false, view.sheets);
  }
  return drawBossCell(context, BOSS_EFFECTS, clip, frameAt(clip, seconds), x, y - height - 5 + floats, view.cameraX, view.cameraY, view.zoom, false, view.sheets);
}
