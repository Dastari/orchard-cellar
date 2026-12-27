import {
  DARTS, dragReach, isLearnedMove, isUndead, knowsLearnedMoves, QUIET_TOOLS, quietBalance, quietOutcome, quietReach, rankOf, TILE_SIZE_FIXED, townLawOf,
  type ContentRegistry, type Dart, type Direction, type ToolTarget, type Vec2Fixed, type WatcherFacing,
} from '@orchard/sim';
import { runtimeHearthEnemyDefinition } from '@orchard/sim/hearth-encounters';
import { QUIET_FRAMES } from '@orchard/ui/wardrobe';
import type { FailureWording } from './failure-wording.js';
import type { WorldInteraction } from './world-interactions.js';
import { CALM_ACTIVITIES } from './watch-marks.js';

/** What the E key offers with a blowpipe, a cosh or a cloth in the hand, and beside somebody who sleeps. The world decides; this only never offers what it would refuse. */
export const QUIET_FAILURES: FailureWording = [
  ['quiet_out_of_reach', 'Too far away, or something is in the way'], ['quiet_no_dart', 'You have no such dart'], ['quiet_no_use', 'That has no use here'], ['quiet_no_tool', 'Your hand is empty'], ['quiet_not_again_yet', 'Not again so soon'],
  ['hands_occupied', 'Your hands are full'], ['action_in_progress', 'One thing at a time'], ['mounted_action_forbidden', 'Get down first'],
];
export interface QuietPerson extends Vec2Fixed { readonly id: bigint; readonly spaceId: number; readonly kind: string; readonly displayName: string; readonly facing: string; readonly health: number; readonly wanderDirection: string }
export interface QuietView {
  readonly registry: ContentRegistry; readonly spaceId: number; readonly tick: bigint;
  readonly player: Vec2Fixed & { readonly low: boolean; readonly facing: Direction }; readonly identityHex: string | null;
  /** What the hand holds. */ readonly inHand: string;
  /** What is in the bag, from the first place to the last. */ readonly bag: readonly string[];
  readonly enemies: { get(id: bigint): { readonly enemyKind: string; readonly elite: string } | undefined } | undefined;
  readonly states: Iterable<{ readonly subject: string; readonly kind: string; readonly until: bigint }>;
}
export interface QuietCalls {
  readonly use: (npcId: bigint, item: string, towards: Direction) => void; readonly drag: (npcId: bigint) => void; readonly letGo: () => void;
  readonly tell: (words: string) => void;
}
const DART_WORDS: Readonly<Record<Dart, string>> = { plain: 'a dart', sleep: 'a sleep dart', poison: 'a poison dart', numbing: 'a numbing dart', waxed: 'a waxed dart' };
/** So long the second press on a guard counts. */
const SURE_TICKS = 80n;

export class QuietTools {
  private asked: { readonly npc: bigint; readonly who: string | null; readonly hand: string; readonly item: string; readonly until: bigint } | undefined;
  constructor(private readonly calls: QuietCalls, private readonly knows = knowsLearnedMoves) {}

  interactions(view: QuietView, people: Iterable<QuietPerson>): WorldInteraction<never>[] {
    const own = new Map<string, bigint>(); for (const { subject, kind, until } of view.states) if (until > view.tick && (kind === 'dragging' || kind === 'steady')) own.set(`${subject}|${kind}`, until);
    const { player, registry } = view;
    if (view.identityHex !== null && own.has(`player:${view.identityHex}|dragging`)) return [{ kind: 'quiet', stableId: 'quiet:let_go', x: player.x, y: player.y, prompt: '[E] Let go', exclusive: true, activate: () => this.calls.letGo() }];
    const tool = QUIET_TOOLS[view.inHand], { dartTiles } = quietBalance(registry), darts = tool === 'pipe' ? [...new Set(view.bag)].filter(item => DARTS[item] !== undefined) : [''];
    const guards = new Set((townLawOf(registry)?.guards ?? []).map(({ npc }) => registry.npcs.get(npc)?.runtimeId)), found: WorldInteraction<never>[] = [];
    let best: { readonly npc: QuietPerson; readonly item: string; readonly what: ToolTarget; readonly far: number } | undefined;
    for (const npc of people) {
      if (npc.spaceId !== view.spaceId || npc.health <= 0 || Math.abs(npc.x - player.x) > dartTiles * TILE_SIZE_FIXED || Math.abs(npc.y - player.y) > dartTiles * TILE_SIZE_FIXED) continue;
      const what = this.whatIs(view, npc, guards.has(String(npc.id)), own); if (what === null) continue;
      if (what.asleep && dragReach(player, npc)) { found.push({ kind: 'quiet', stableId: `quiet:drag:${npc.id}`, priority: 3, x: npc.x, y: npc.y, prompt: `[E] Drag ${npc.displayName} away`, activate: () => this.calls.drag(npc.id) }); continue; }
      if (tool === undefined) continue;
      const at = { x: npc.x, y: npc.y, facing: npc.facing as WatcherFacing }, item = darts.find(one => { const dart = DARTS[one] ?? null;
        return quietOutcome(tool, dart, what) !== null && quietReach(tool, player, at, dartTiles, dart) && (!isLearnedMove(tool, dart) || this.knows()); }); if (item === undefined) continue;
      // The one ahead comes first: somebody behind one's back counts as twice as far away.
      const far = Math.hypot(npc.x - player.x, npc.y - player.y) * (ahead(player, npc) ? 1 : 2);
      if (best === undefined || far < best.far) best = { npc, item, what, far };
    }
    if (tool !== undefined && best !== undefined) {
      const { npc, item, what } = best, name = npc.displayName, words = tool === 'pipe' ? `Blow ${DART_WORDS[DARTS[item]!]} at ${name}` : tool === 'cosh' ? `Strike ${name} down` : tool === 'line' ? `Draw the string tight on ${name}` : `Hold the cloth over ${name}'s mouth`;
      found.push({ kind: 'quiet', stableId: `quiet:use:${npc.id}`, priority: 3, x: npc.x, y: npc.y, prompt: `[E] ${words}`, activate: () => {
        // Nobody does this to a guard by mistake.
        const sure = this.asked?.npc === npc.id && this.asked.who === view.identityHex && this.asked.hand === view.inHand && this.asked.item === item && this.asked.until > view.tick;
        if (what.nature === 'guard' && !sure) { this.asked = { npc: npc.id, who: view.identityHex, hand: view.inHand, item, until: view.tick + SURE_TICKS }; this.calls.tell('That is a guard of the town. Press again if you mean it.'); return; }
        this.asked = undefined; this.calls.use(npc.id, item, towards(player, npc));
      } });
    }
    return found;
  }
  private whatIs(view: QuietView, npc: QuietPerson, guard: boolean, states: ReadonlyMap<string, bigint>): ToolTarget | null {
    const asleep = npc.wanderDirection === 'asleep';
    if (guard) return { nature: 'guard', might: 'common', calm: npc.wanderDirection !== 'sleep', asleep, wary: states.has(`npc:${npc.id}|steady`) };
    const row = view.enemies?.get(npc.id), authored = row === undefined ? null : runtimeHearthEnemyDefinition(view.registry, row.enemyKind); if (row === undefined || authored === null) return null;
    const rank = rankOf(authored);
    return { nature: isUndead(npc.kind) || (authored.resist?.poisoned ?? 0) >= 1_000 ? 'lifeless' : authored.outfit === undefined ? 'beast' : 'person',
      might: rank === 'boss' ? 'boss' : rank === 'elite' || row.elite !== '' || authored.strong ? 'strong' : 'common', calm: CALM_ACTIVITIES.has(npc.wanderDirection), asleep, wary: false };
  }
}
const WAYS: Readonly<Record<Direction, readonly [number, number]>> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], upLeft: [-1, -1], upRight: [1, -1], downLeft: [-1, 1], downRight: [1, 1] };
const ahead = (player: QuietView['player'], npc: Vec2Fixed): boolean => { const [x, y] = WAYS[player.facing]; return (npc.x - player.x) * x + (npc.y - player.y) * y > 0; };
const towards = (from: Vec2Fixed, to: Vec2Fixed): Direction => Math.abs(to.x - from.x) > Math.abs(to.y - from.y) ? to.x < from.x ? 'left' : 'right' : to.y < from.y ? 'up' : 'down';

/** How long each move is seen, in ticks. The dart leaves the pipe after a second, and the pipe comes down after that. */
const SEEN: Readonly<Record<string, readonly [frames: number, ticks: number]>> = { quiet_pipe: [QUIET_FRAMES.pipe, 28], quiet_cosh: [QUIET_FRAMES.cosh, 12], quiet_cloth: [QUIET_FRAMES.cloth, 28], quiet_line: [QUIET_FRAMES.line, 48] };
/** The frame of a quiet move that somebody is in, or null. Whoever drags stays in it until they let go. */
export function quietAction(actionKind: string, ticks: number, moving: boolean): { readonly kind: string; readonly frame: number } | null {
  if (actionKind === 'quiet_drag') return { kind: actionKind, frame: 0 };
  const seen = SEEN[actionKind];
  return seen === undefined || moving || ticks >= seen[1] ? null : { kind: actionKind, frame: Math.floor(Math.max(0, ticks) * seen[0] / seen[1]) };
}
