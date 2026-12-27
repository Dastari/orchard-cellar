import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import type { AlchemyKnown, AlchemyWork, AlchemyWay } from '@orchard/sim/alchemy';
import { EMPTY_ALCHEMY_DESK, type AlchemyDesk, type OwnAlchemy } from '@orchard/sim/alchemy-desk';
import { itemDefinition } from '@orchard/sim/item-containers';
import { AlchemyBench, type AlchemyFacts } from '../../game-host/alchemy-bench.js';
import { uiAlchemyBench, type UiAlchemyElement } from '../components/alchemy-bench.js';
import { uiLabItemArtwork } from './inventory-mock.js';
import type { UiLabMocks } from './registry.js';

/** Notes for pictures and tests. What the plants do here is made up and is not what they do in the game. */
export const LAB_ALCHEMY_KNOWN: AlchemyKnown = {
  traits: {
    'parsley:ground': { property: 'cool', grain: { from: 450, to: 645 } }, 'valerian:ground': { property: 'cool', grain: { from: 240, to: 450 } },
    'fireleaf:heated': { property: 'biting', heat: { from: 475, to: 730 }, turns: 3 }, 'honeycomb:heated': { property: 'cleansing', heat: { from: 240, to: 475 }, turns: 5 },
    'garlic:heated': { property: 'warm', heat: { from: 400, to: 730 }, turns: 2 }, 'moonwort:distilled': { property: 'lively', grain: { from: 450, to: 645 }, heart: { from: 300, to: 700 } },
  },
  mixtures: [
    { id: 'lab_draught', pair: ['cool', 'biting'], bases: ['water'], outputs: ['health_potion_minor', 'health_potion_standard', 'health_potion_greater'], fine: [{ itemKind: 'crystal_shard', quantity: 1 }], hand: 'healing', track: 'magic', experience: 8, first: true, clean: true },
    { id: 'lab_drops', pair: ['warm', 'cleansing'], bases: ['water'], outputs: ['compost'], hand: 'farmers', track: 'farming', experience: 8, clean: false },
    { id: 'lab_spirit', pair: ['lively', 'warm'], bases: ['water', 'clear_spirit'], outputs: ['moon_oil'], hand: 'mages', track: 'magic', experience: 8, clean: false },
  ],
  barren: ['cool+warm@water'], stirs: [], oilGoods: [],
};
const NOW = 100_000n, registry = bootstrapContentRegistry();
const goods = (itemKind: string, way: AlchemyWay, more: Partial<AlchemyWork['goods'][0]> = {}): AlchemyWork['goods'][0] => ({ itemKind, way, grain: 0, inPot: false, cookedTicks: 0, scaldTicks: 0, ...more });
const work = (pair: AlchemyWork['goods'], more: Partial<AlchemyWork>): AlchemyWork => ({ id: 1, base: 'water', size: 1, goods: pair, step: 'grind', at: 0, fire: 0, fireTick: NOW, runTick: null, tapTick: null, settleTick: null, poured: 0, steps: [], freeTick: 0n, ...more });
const DRAUGHT = [goods('parsley', 'ground', { grain: 540 }), goods('fireleaf', 'heated')] as const, BOTH = [goods('garlic', 'heated', { inPot: true, cookedTicks: 50 }), goods('honeycomb', 'heated', { inPot: true, cookedTicks: 130 })] as const;
const BAG = [['parsley', 34], ['fireleaf', 16], ['honeycomb', 9], ['garlic', 22], ['moonwort', 12], ['water', 5], ['glass_tube', 12], ['bone', 40], ['slime_gel', 30], ['crystal_shard', 1]] as const;
/** The moments the sheets show. `known: false` is somebody who has nothing in the notebook but the first recipes. */
export const LAB_ALCHEMY_MOMENTS = {
  choose: { desk: { ...EMPTY_ALCHEMY_DESK, jars: [work(DRAUGHT, { step: 'settle', settleTick: NOW - 4_000n }), work(BOTH, { step: 'settle', settleTick: NOW - 600n, size: 0 })] } },
  try: { desk: EMPTY_ALCHEMY_DESK, known: false }, short: { desk: EMPTY_ALCHEMY_DESK, poor: true },
  grind: { desk: { ...EMPTY_ALCHEMY_DESK, work: work([goods('parsley', 'ground', { grain: 360 }), goods('fireleaf', 'heated')], {}) } },
  heat: { desk: { ...EMPTY_ALCHEMY_DESK, work: work(BOTH, { step: 'heat', fire: 452, size: 0 }) } },
  unknown: { desk: { ...EMPTY_ALCHEMY_DESK, work: work([goods('bone', 'heated', { inPot: true }), goods('slime_gel', 'heated')], { step: 'heat', fire: 820, size: 0 }) } },
  distil: { desk: { ...EMPTY_ALCHEMY_DESK, work: work([goods('moonwort', 'distilled', { grain: 540 }), goods('garlic', 'heated')], { step: 'distil', runTick: NOW - 100n, tapTick: NOW - 36n, steps: [{ step: 'grind', clean: true }, { step: 'heat', clean: false }] }) } },
  mix: { desk: { ...EMPTY_ALCHEMY_DESK, work: work(DRAUGHT, { step: 'mix', poured: 320, steps: [{ step: 'grind', clean: true }, { step: 'heat', clean: true }, { step: 'settle', clean: true }] }) } },
} as const satisfies Readonly<Record<string, { readonly desk: AlchemyDesk; readonly known?: false; readonly poor?: true }>>;
export type LabAlchemyMoment = keyof typeof LAB_ALCHEMY_MOMENTS;
export const labAlchemyFacts = (moment: LabAlchemyMoment): AlchemyFacts => {
  const { desk, known, poor } = LAB_ALCHEMY_MOMENTS[moment] as { readonly desk: AlchemyDesk; readonly known?: false; readonly poor?: true }, carried = BAG.map(([itemKind, quantity]) => ({ itemKind, quantity: poor ? Math.ceil(quantity / 6) : quantity }));
  const own: OwnAlchemy = { desk, known: known === false ? { ...LAB_ALCHEMY_KNOWN, traits: {}, mixtures: LAB_ALCHEMY_KNOWN.mixtures.slice(0, 1) } : LAB_ALCHEMY_KNOWN, forgiven: [] };
  return { registry, title: 'Alchemy Bench', alchemy: own, count: (itemKind) => carried.find((one) => one.itemKind === itemKind)?.quantity ?? 0, carried, level: () => 9 };
};
/** Every item these sheets show, so the renderer can load their pictures. */
export const UI_LAB_ALCHEMY_ITEMS: readonly string[] = [...BAG.map(([itemKind]) => itemKind), 'health_potion_minor', 'health_potion_standard', 'health_potion_greater', 'compost', 'moon_oil'];
export function uiLabAlchemy(mocks: UiLabMocks, moment: LabAlchemyMoment, screen: { readonly width: number; readonly height: number; readonly touch: boolean }): UiAlchemyElement {
  const nothing = () => {}, mind = new AlchemyBench({ begin: nothing, hand: (act) => mocks.activate(act), fill: nothing, take: nothing, putAway: nothing }, () => NOW, () => 100_000, nothing);
  mind.update(labAlchemyFacts(moment)); if (moment === 'try') { mind.choose('try'); mind.pick('garlic'); mind.pick('bone'); }
  const window = uiAlchemyBench({ model: mind.model(), motion: () => mind.motion(), artwork: uiLabItemArtwork(mocks, UI_LAB_ALCHEMY_ITEMS), iconAnimation: ({ itemKind }) => itemDefinition(itemKind)?.iconAnimation ?? 'idle',
    onChoose: (id) => mind.choose(id), onPick: (itemKind) => mind.pick(itemKind), onGoods: (at) => mind.goods(at), onWay: (at, way) => mind.way(at, way), onBase: (id) => mind.setBase(id), onSize: (id) => mind.setSize(id), onBegin: () => mind.begin(false), onAgain: () => mind.begin(true),
    onJar: (at) => mind.jar(at), onAct: (id) => mind.act(id), onPut: (at) => mind.put(at), onAway: () => mind.away(), onClose: nothing });
  window.arrangeAlchemy(screen.width, screen.height, screen.touch); return window;
}
