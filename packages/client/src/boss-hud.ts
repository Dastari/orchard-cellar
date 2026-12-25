import { AUTHORITY_HZ, FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED } from '@orchard/sim';
import { KeptPicture, paintUiBossPlate, uiBossPlateRect, type UiBossPlateModel, type UiKitArt } from '@orchard/ui/game';
import { bossFacesReady, drawBossFace } from '@orchard/engine/boss-art';
import { bossPhase, isBossKind } from './boss-view.js';
import type { OverworldView } from './net/overworld-connection.js';

type Snapshot = Pick<OverworldView, 'npcs' | 'enemyFights' | 'outdoorEnemyProfiles' | 'clock' | 'content'>;
interface Rect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
/** Its plate comes when one stands this near, and goes a little further off, so that it does not flicker at the edge. */
export const BOSS_PLATE_TILES = { comes: 14, goes: 20 } as const;
const LOST_MS = 900;

export interface BossPlate extends UiBossPlateModel { readonly id: bigint; readonly kind: string }
/** The great foe that one fights here, or null. One that still sleeps in its arena has no plate. */
export function bossPlateOf(snapshot: Snapshot, player: { readonly x: number; readonly y: number; readonly spaceId: number }, shown: bigint | null): BossPlate | null {
  let best: { readonly id: bigint; readonly away: number } | null = null;
  for (const profile of snapshot.outdoorEnemyProfiles ?? []) {
    if (profile.spaceId !== player.spaceId || !isBossKind(profile.enemyKind)) continue;
    const npc = snapshot.npcs.get(profile.npcId);
    if (npc === undefined || npc.health === 0 || npc.wanderDirection === 'dormant' || bossPhase(snapshot, npc.id) === null) continue;
    const away = Math.hypot(npc.x - player.x, npc.y - player.y) / TILE_SIZE_FIXED;
    if (away <= (npc.id === shown ? BOSS_PLATE_TILES.goes : BOSS_PLATE_TILES.comes) && (best === null || away < best.away)) best = { id: npc.id, away };
  }
  if (best === null) return null;
  const npc = snapshot.npcs.get(best.id)!, phase = bossPhase(snapshot, npc.id)!, fight = snapshot.enemyFights?.get(npc.id), tick = snapshot.clock?.authorityTick ?? 0n;
  const left = Number((fight?.openUntil ?? 0n) - tick) / (AUTHORITY_HZ * 3);
  return { id: npc.id, kind: npc.kind, name: npc.displayName, phase: phase.names[phase.index]!, begins: phase.begins, index: phase.index,
    now: npc.health, full: Math.max(npc.health, snapshot.outdoorEnemyProfiles!.get(npc.id)!.maximumHealth), open: Math.max(0, Math.min(1, left)), changing: tick < phase.cueUntil };
}

/** Draws the plate at the head of the window, between what else stands there. */
export class BossHud {
  private readonly kept = new KeptPicture();
  private last: { readonly id: bigint; readonly now: number } | null = null;
  private blow = { from: 0, at: -Infinity };
  constructor(private readonly art: UiKitArt) {}
  /** The boss whose plate is shown. */
  get shown(): bigint | null { return this.last?.id ?? null; }

  draw(context: CanvasRenderingContext2D, model: BossPlate | null, now: number, room: { readonly width: number; readonly height: number; readonly map: Rect | null; readonly effects: Rect | null }): void {
    if (model === null) { this.last = null; return; }
    if (this.last?.id !== model.id) this.blow = { from: 0, at: -Infinity };
    else if (model.now < this.last.now) this.blow = { from: now - this.blow.at < LOST_MS ? Math.max(this.blow.from, this.last.now) : this.last.now, at: now };
    this.last = { id: model.id, now: model.now };
    const small = room.height < 300 || room.width < 480, rect = uiBossPlateRect(room.width, room.effects === null ? 0 : room.effects.x + room.effects.width, room.map?.x ?? room.width, small);
    if (rect.width < 90) return;
    const lost = now - this.blow.at < LOST_MS ? Math.max(0, this.blow.from - model.now) / model.full : 0;
    const drawn: UiBossPlateModel = { ...model, open: Math.round((model.open ?? 0) * 60) / 60, lost: Math.round(lost * 250) / 250 };
    this.kept.draw(context, { ...rect, x: rect.x - 4, y: rect.y - 2, width: rect.width + 12, height: rect.height + 6 }, JSON.stringify([drawn, bossFacesReady()], (_key, value: unknown) => typeof value === 'bigint' ? String(value) : value),
      target => paintUiBossPlate(target, this.art, rect, drawn, (into, bounds) => { drawBossFace(into, model.kind, bounds); }));
  }
}
