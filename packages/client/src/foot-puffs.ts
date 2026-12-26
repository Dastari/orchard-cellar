import { drawAuthoredOverworldObject, type WorldVisualBounds } from '@orchard/engine/overworld-art';
import { worldPointVisible } from '@orchard/engine/camera';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { loadGeneratedAsset, type LoadedAsset } from '@orchard/ui';

/**
 * What a foot throws up: dust on a path, sand, snow, a splash in water, blades of grass, dry leaves in autumn. Only a
 * picture: it tells nobody anything that the figure itself does not show, and with reduced motion there is none.
 *
 * Water splashes at every pace. Everything else needs a run or a hoof, so that a walk through the village stays quiet.
 */
export type FootPuffKind = 'dust' | 'sand' | 'snow' | 'water' | 'grass' | 'leaves';

export const FOOT_PUFF_ASSET = 'effect_foot_puff';
export const FOOT_PUFF_FRAMES = 6;
const FRAME_MS = 72;
export const FOOT_PUFF_LIFE_MS = FOOT_PUFF_FRAMES * FRAME_MS;
/** Between the fastest walk and the slowest run: 60 and 90 pixels a second, or 68 and 79 with the calmer base speeds and every perk for walking. */
export const RUN_PIXELS_PER_SECOND = 72;
/** Pixels between two puffs, about one step of a run; a horse sets its hooves down wider. */
const STRIDE = 17, HOOF_STRIDE = 22, SWIM_STRIDE = 20;
/** Farther than this in one picture is no step: a door, a road stone, a correction from the server. */
const SNAP = 16;
/** Pixels from the middle of a horse to its hind hooves; the dust of a person rises under them. */
const HIND_HOOVES = 9;
const MOST = 48;

/** The ground has the names that the footstep sounds use. `null`: nothing flies up from it (boards, stone, moss). */
export function footPuffKind(ground: string, season: string): FootPuffKind | null {
  if (/lava|board|deck|wood|stone|slab|bridge|paving|setts|brick|cobble|ridge|cliff|rock|moss/u.test(ground)) return null;
  if (/water|river/u.test(ground)) return 'water';
  if (/snow|frost/u.test(ground)) return 'snow';
  if (/beach|sand|desert|shore|dune/u.test(ground)) return 'sand';
  if (/dirt|ash|trail|yard|trodden|clay/u.test(ground)) return 'dust';
  if (/forest|pine|oak/u.test(ground)) return season === 'autumn' ? 'leaves' : 'grass';
  if (/grass|plain|meadow|lawn|lush|valley|savanna|oasis|highland/u.test(ground)) return 'grass';
  return null;
}

export interface Walker {
  readonly id: string;
  /** Where the feet stand, in pixels of the world. */
  readonly x: number;
  readonly y: number;
  readonly mounted: boolean;
}

interface Puff { readonly kind: FootPuffKind; readonly second: boolean; readonly x: number; readonly y: number; readonly bornMs: number; readonly serial: number }
interface Track { x: number; y: number; stride: number; stepMs: number; left: boolean; seen: number }

export interface FootPuffScene {
  readonly context: CanvasRenderingContext2D;
  readonly visible: WorldVisualBounds;
  readonly cameraX: number;
  readonly cameraY: number;
  readonly scale: number;
  readonly enqueueWorldDepth: (x: number, footY: number, item: WorldDepthItem) => void;
}

export class FootPuffs {
  private readonly tracks = new Map<string, Track>();
  private puffs: Puff[] = [];
  private round = 0;
  private serial = 0;
  private art: LoadedAsset | null = null;
  private asked = false;

  constructor(private readonly load: (name: string) => Promise<LoadedAsset> = loadGeneratedAsset) {}

  get active(): readonly { readonly kind: FootPuffKind; readonly x: number; readonly y: number }[] { return this.puffs; }

  /** Once for every picture: who stands where now. Somebody left out (in the air, in a boat) begins anew when they are back. */
  step(walkers: Iterable<Walker>, nowMs: number, groundAt: (x: number, y: number) => string, season: string): void {
    this.round += 1;
    if (this.puffs.some(puff => nowMs - puff.bornMs >= FOOT_PUFF_LIFE_MS)) this.puffs = this.puffs.filter(puff => nowMs - puff.bornMs < FOOT_PUFF_LIFE_MS);
    for (const walker of walkers) {
      const track = this.tracks.get(walker.id);
      const moved = track === undefined ? Infinity : Math.hypot(walker.x - track.x, walker.y - track.y);
      if (track === undefined || moved > SNAP) {
        this.tracks.set(walker.id, { x: walker.x, y: walker.y, stride: 0, stepMs: nowMs, left: false, seen: this.round });
        continue;
      }
      const back = walker.mounted && moved > 0 ? HIND_HOOVES / moved : 0;
      const heelX = walker.x - (walker.x - track.x) * back, heelY = walker.y - (walker.y - track.y) * back;
      track.x = walker.x; track.y = walker.y; track.seen = this.round;
      // Who stands still begins the next step from here, or the first step after a rest would count as slow.
      if (moved === 0) { if (nowMs - track.stepMs > 400) { track.stride = 0; track.stepMs = nowMs; } continue; }
      track.stride += moved;
      if (track.stride < (walker.mounted ? HOOF_STRIDE : STRIDE)) continue;
      const kind = footPuffKind(groundAt(walker.x, walker.y), season);
      if (kind === 'water' && track.stride < SWIM_STRIDE) continue;
      const pace = track.stride / Math.max(1, nowMs - track.stepMs) * 1_000;
      track.stride = 0; track.stepMs = nowMs; track.left = !track.left;
      if (kind === null || kind !== 'water' && !walker.mounted && pace < RUN_PIXELS_PER_SECOND) continue;
      if (this.puffs.length >= MOST) this.puffs.shift();
      this.serial += 1;
      this.puffs.push({ kind, second: track.left, x: heelX + (track.left ? -2 : 2), y: heelY, bornMs: nowMs, serial: this.serial });
    }
    for (const [id, track] of this.tracks) if (track.seen !== this.round) this.tracks.delete(id);
  }

  /** Reduced motion, another place: nothing hangs in the air. */
  clear(): void {
    this.tracks.clear();
    this.puffs = [];
  }

  enqueue(scene: FootPuffScene, nowMs: number): void {
    if (this.puffs.length === 0) return;
    if (this.art === null) {
      if (!this.asked) {
        this.asked = true;
        this.load(FOOT_PUFF_ASSET).then(art => { this.art = art; }).catch(() => { this.asked = false; });
      }
      return;
    }
    const art = this.art;
    for (const puff of this.puffs) {
      if (!worldPointVisible(puff.x, puff.y, scene.visible)) continue;
      const frame = Math.min(FOOT_PUFF_FRAMES - 1, Math.max(0, Math.floor((nowMs - puff.bornMs) / FRAME_MS)));
      // A ring in the water runs round the legs, a cloud of dust stays behind the heel.
      const footY = puff.y + (puff.kind === 'water' ? 1 : -1);
      scene.enqueueWorldDepth(puff.x, puff.y, {
        footY, tie: `foot-puff:${puff.serial}`,
        draw: () => drawAuthoredOverworldObject(scene.context, art, puff.second ? `${puff.kind}_2` : puff.kind, frame,
          puff.x, puff.y, scene.cameraX, scene.cameraY, scene.scale),
      });
    }
  }
}
