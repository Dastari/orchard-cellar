import { cost, type MachineCatalogue, type MachineSpec, type Stack } from '@orchard/sim/automation';
import type { GameDockModel, GameDockTile } from '@orchard/ui/game';
import { drawWorkshopIcon, type WorkshopArt } from './workshop-render.js';
import type { Workshop } from './workshop.js';
import './workshop.css';

function label(value: string) {
  return value.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
}
function name(kind: string, machines: MachineCatalogue) {
  return machines.machines.get(kind)?.definition.displayName ?? label(kind);
}
function stock(items: readonly Stack[]) {
  return items.map((s) => s.count + ' × ' + label(s.kind)).join(', ') || 'Empty';
}
type Carried = (kind: string) => number;
function missing(items: readonly Stack[], available: Carried) {
  const short = items
    .map(({ kind, count }) => ({ kind, count: count - available(kind) }))
    .filter((item) => item.count > 0);
  return short.length ? 'Missing ' + stock(short) : '';
}
export function workshopCost(items: readonly Stack[], available?: Carried) {
  return ['Cost · ' + stock(items), available ? missing(items, available) : ''].filter(Boolean).join(' · ');
}
/** One thing to build, with its price in pictures, red where the bag holds too little. */
export function buildTile(id: string, title: string, price: readonly Stack[], available: Carried | undefined, selected: boolean, picture?: GameDockTile['picture']): GameDockTile {
  return {
    id, name: title, words: title + ' · ' + workshopCost(price, available), selected,
    price: price.map(({ kind, count }) => ({ itemKind: kind, count, ...(available && available(kind) < count ? { short: true } : {}) })),
    ...(picture ? { picture } : {}),
  };
}

/** What one more piece of the way costs, for a part that stands in two places. */
function byLength(kind: string, machines: MachineCatalogue) {
  const span = machines.machines.get(kind)?.span;
  if (!span?.cost.length) return '';
  const { kind: between, tiles } = span, [piece, unit] = between === 'cliff' ? ['step', 'height'] : ['tile', between === 'trestle' ? 'water' : 'way'];
  return ` · And ${stock(span.cost)} for ${tiles === 1 ? `each ${piece}` : `every ${tiles} ${piece}s`} of ${unit}`;
}
/** What to do next with a part that stands in two places, or how long it gets. */
function spanWords(controller: Workshop, part: string, machines: MachineCatalogue, lacks: string, available: Carried | undefined, touch: boolean): string {
  const { ghost, halfway, span } = controller, trestle = span?.kind === 'trestle', title = name(part, machines);
  if (span?.kind === 'cliff') return ghost?.plan.drop
    ? [title, `${ghost.plan.drop} of ${span.reach} steps high`, stock(ghost.cost), available ? missing(ghost.cost, available) : ''].filter(Boolean).join(' · ')
    : [title, 'Choose the edge of a cliff, or the ground below it', lacks].filter(Boolean).join(' · ');
  if (!halfway) return [title, trestle ? 'Choose a tile beside the water' : 'Choose where the first wheel stands', lacks].filter(Boolean).join(' · ');
  if (!ghost?.plan.end) return `${title} · ${trestle ? 'Now choose the water, or the other bank' : 'Now choose where the other wheel stands'}, up to ${span?.reach} tiles${
    touch && !trestle ? '. Too far? Close this menu, walk there and open it again' : ''}`;
  const { tileX, tileY, end } = ghost.plan, tiles = trestle ? ghost.tiles.length - 2 : Math.ceil(Math.hypot(end[0] - tileX, end[1] - tileY));
  return [`${tiles} of ${span?.reach} tiles`, stock(ghost.cost), ghost.error === 'materials' && available ? missing(ghost.cost, available) : ghost.reason].filter(Boolean).join(' · ');
}

/** For somebody who can add to a workshop but take nothing out. */
export const VISITOR_NOTE = 'What you put in stays in this workshop.';

export const WORKSHOP_MENU = { inspect: 'inspect', rotate: 'rotate', staff: 'staff', part: 'part:' } as const;
export interface WorkshopMenuFacts {
  readonly title: string;
  readonly art: WorkshopArt | undefined;
  /** Whether the land here has a cliff. Without one, parts that stand at a cliff are not in the list. */
  readonly cliffs: boolean;
  /** What the button to the people of the workshop says, where there is one. */
  readonly staff?: string | undefined;
  /** Without a mouse and keys the menu lies over the controls to walk with. */
  readonly touch?: boolean | undefined;
  /** What went wrong. */
  readonly message?: string | undefined;
}
/** The headings over the parts, in the order one builds a works. The kind of engine says where a part belongs, so a new row needs nothing here. */
const PLACES = ['Machines', 'Belts and boxes', 'Turning power', 'Shafts and gears', 'Pipes and tanks'] as const;
export function partPlace({ engine: { type }, definition }: MachineSpec): (typeof PLACES)[number] {
  if (type === 'process') return 'Machines';
  if (type === 'shaft') return 'Shafts and gears';
  if (type === 'pump' || type === 'pipe' || type === 'store' && definition.stores.some(({ medium }) => medium === 'liquid')) return 'Pipes and tanks';
  return type === 'belt' || type === 'store' ? 'Belts and boxes' : 'Turning power';
}
/** What somebody can build: what everybody is offered, and the machines that are made at the workbench and lie in the bag. */
export function partsFor({ offered, machines }: MachineCatalogue, available: ((kind: string) => number) | undefined): readonly MachineSpec[] {
  const made = [...machines.values()].filter(({ definition, cost }) => definition.hidden === true && definition.retired !== true && definition.item !== undefined && cost.every(({ kind, count }) => (available?.(kind) ?? 0) >= count));
  return made.length ? [...offered, ...made].sort((a, b) => a.definition.order - b.definition.order || (a.kind < b.kind ? -1 : 1)) : offered;
}
/** The parts to build. What a machine does is in its own window. */
export function workshopMenu(controller: Workshop, facts: WorkshopMenuFacts): GameDockModel {
  const { available, site: { machines } } = controller.read(), { part, ghost } = controller, { art } = facts;
  const offer = partsFor(machines, available);
  const facing = label(ghost?.plan.direction ?? controller.direction), warning = ghost?.reason ?? null;
  const lacks = part && available ? missing(cost(part, machines), available) : '';
  const words = part && controller.span && controller.span.kind !== 'bridge' && (controller.halfway || !warning || ghost?.error === 'materials')
    ? spanWords(controller, part, machines, lacks, available, facts.touch === true)
    : ghost?.pieces
    ? [ghost.pieces.length + ' belts', stock(ghost.cost), warning].filter(Boolean).join(' · ')
    : warning ?? (part
      ? [name(part, machines), facing, lacks].filter(Boolean).join(' · ')
      : 'Choose a part to build, or select a machine to open it.');
  const tileOf = ({ kind, definition }: MachineSpec): GameDockTile => {
    const tile = buildTile(WORKSHOP_MENU.part + kind, definition.displayName, cost(kind, machines), available, kind === part, art && ((context, { x, y }) => {
      context.save();
      context.translate(x, y);
      drawWorkshopIcon(context, art, machines, kind);
      context.restore();
    }));
    return { ...tile, words: tile.words + byLength(kind, machines) };
  };
  return {
    title: facts.title,
    head: [
      ...(facts.staff === undefined ? [] : [{ kind: 'buttons' as const, buttons: [{ id: WORKSHOP_MENU.staff, label: facts.staff, tone: 'warning' as const }] }]),
      { kind: 'buttons', buttons: [
        { id: WORKSHOP_MENU.inspect, label: 'Inspect', icon: 'search', selected: !part },
        { id: WORKSHOP_MENU.rotate, label: 'Rotate', icon: 'turn', disabled: !part || (controller.span !== undefined && !['cliff', 'bridge'].includes(controller.span.kind)) },
      ] },
      { kind: 'text', text: words, tone: warning ? 'warn' : 'muted' },
      ...(facts.message ? [{ kind: 'text' as const, text: facts.message, tone: 'warn' as const }] : []),
    ],
    body: PLACES.flatMap((place) => {
      const parts = offer.filter((spec) => partPlace(spec) === place && (facts.cliffs || spec.span?.kind !== 'cliff'));
      return parts.length ? [{ kind: 'heading' as const, text: place }, { kind: 'tiles' as const, tiles: parts.map(tileOf) }] : [];
    }),
  };
}
