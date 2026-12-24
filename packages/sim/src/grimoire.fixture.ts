import type { ItemContentDefinition, SupportedContentDefinition } from './content/definitions.js';
import { buildContentRegistry, type ContentRegistry } from './content/registry.js';
import type { SpellContentDefinition } from './content/spell-definition.js';
import type { SpellPageState, SpellTrailContentDefinition } from './content/spell-trail-definition.js';
import { GRIMOIRE_SPELL_PAGES_BALANCE_ID } from './grimoire.js';

/**
 * TEST-ONLY fixture: one plainly invented three-page spell (`spell:test_prism_spark`), its chapter,
 * its loose pages (covering whole, faded, torn, and optional sealed states), and the grimoire feature switch.
 * Never loaded into production content.
 */
export const TEST_GRIMOIRE_SPELL_ID = 'spell:test_prism_spark' as const;
export const TEST_GRIMOIRE_SPELL_SLUG = 'test_prism_spark' as const;
export const TEST_GRIMOIRE_TRAIL_ID = 'spell_trail:test_prism_spark' as const;
export const TEST_GRIMOIRE_TRAIL_SLUG = 'test_prism_spark' as const;
export const TEST_GRIMOIRE_CHAPTER_ID = 'item:test_prism_chapter' as const;
export const TEST_GRIMOIRE_CHAPTER_KIND = 'test_prism_chapter' as const;

export interface TestGrimoireOptions {
  /** Switch `balance:grimoire_spell_pages_enabled` on (default true) or off (false). */
  readonly enabled?: boolean;
  /** Override page 3 state to test `'sealed'` alongside `'whole'`, `'faded'`, `'torn'`. */
  readonly page3State?: Extract<SpellPageState, 'torn' | 'sealed'>;
  /** Minimum self-found pages required to bind (default 0). */
  readonly minSelfFound?: number;
  /** Minimum Magic level required to cast from a grimoire (default 0). */
  readonly minLevel?: number;
  /** Binding duration in ticks (default 100 for fast tests). */
  readonly bindTicks?: number;
  /** Mending duration in ticks (default 40 for fast tests). */
  readonly mendTicks?: number;
}

export function testGrimoireDefinitions(
  base: ContentRegistry,
  options: TestGrimoireOptions = {},
): readonly SupportedContentDefinition[] {
  const enabled = options.enabled ?? true;
  const page3State = options.page3State ?? 'torn';
  const bindTicks = options.bindTicks ?? 100;
  const mendTicks = options.mendTicks ?? 40;
  const paper = base.items.get('item:paper')!;
  const fire = base.spells.get('spell:fire')!;
  const firstEnemy = [...base.enemies.values()].find((enemy) => enemy.retired !== true);

  const item = (slug: string, displayName: string, more: Partial<ItemContentDefinition>): ItemContentDefinition => ({
    ...paper,
    id: `item:${slug}`,
    displayName,
    economy: { buy: null, sell: 1 },
    ...more,
  });

  const testSpell: SpellContentDefinition = {
    ...fire,
    id: TEST_GRIMOIRE_SPELL_ID,
    name: 'Test Prism Spark',
    order: 9901,
    learn: {},
  };

  const items: ItemContentDefinition[] = [
    item(TEST_GRIMOIRE_CHAPTER_KIND, 'Test Prism Chapter', { tags: ['spell.chapter'], maxStack: 1 }),
    item('test_prism_page_1', 'Test Prism Page I', { tags: ['spell.page'], maxStack: 10 }),
    item('test_prism_page_2', 'Test Prism Page II', { tags: ['spell.page'], maxStack: 10 }),
    item('test_prism_page_2_faded', 'Faded Test Prism Page II', { tags: ['spell.page'], maxStack: 10 }),
    item('test_prism_page_3', 'Test Prism Page III', { tags: ['spell.page'], maxStack: 10 }),
    ...(page3State === 'torn'
      ? [
        item('test_prism_page_3_a', 'Torn Test Prism Page III (Left)', { tags: ['spell.page'], maxStack: 10 }),
        item('test_prism_page_3_b', 'Torn Test Prism Page III (Right)', { tags: ['spell.page'], maxStack: 10 }),
      ]
      : [
        item('test_prism_page_3_sealed', 'Sealed Test Prism Page III', { tags: ['spell.page'], maxStack: 10 }),
      ]),
  ];

  const trail: SpellTrailContentDefinition = {
    id: TEST_GRIMOIRE_TRAIL_ID,
    kind: 'spell_trail',
    schemaVersion: 1,
    spell: TEST_GRIMOIRE_SPELL_ID,
    chapter: TEST_GRIMOIRE_CHAPTER_ID,
    pageCount: 3,
    ...(options.minSelfFound === undefined ? {} : { minSelfFound: options.minSelfFound }),
    ...(options.minLevel === undefined ? {} : { minLevel: options.minLevel }),
    pages: [
      {
        number: 1,
        item: 'item:test_prism_page_1',
        hint: 'Test hint one: resting on a stone marker at tile (10, 10).',
        state: 'whole',
        spots: [{ id: 'marker_one', kind: 'world_tile', item: 'item:test_prism_page_1', spaceId: 0, tileX: 10, tileY: 10, reachTiles: 2 }],
      },
      {
        number: 2,
        item: 'item:test_prism_page_2',
        hint: 'Test hint two: faded ink found beside tile (14, 10).',
        state: 'faded',
        fadedItem: 'item:test_prism_page_2_faded',
        mendTicks,
        spots: [
          { id: 'shelf_two', kind: 'surface', item: 'item:test_prism_page_2_faded', spaceId: 0, tileX: 14, tileY: 10, reachTiles: 2 },
          ...(firstEnemy === undefined ? [] : [{ id: 'drop_two', kind: 'enemy_drop' as const, item: 'item:test_prism_page_2_faded' as const, enemy: firstEnemy.id }]),
        ],
      },
      page3State === 'torn'
        ? {
          number: 3,
          item: 'item:test_prism_page_3',
          hint: 'Test hint three: two torn halves at (18, 10) and (20, 10).',
          state: 'torn',
          halves: ['item:test_prism_page_3_a', 'item:test_prism_page_3_b'],
          mendTicks,
          spots: [
            { id: 'half_left', kind: 'world_tile', item: 'item:test_prism_page_3_a', spaceId: 0, tileX: 18, tileY: 10, reachTiles: 2 },
            { id: 'half_right', kind: 'dig', item: 'item:test_prism_page_3_b', spaceId: 0, tileX: 20, tileY: 10, reachTiles: 2 },
          ],
        }
        : {
          number: 3,
          item: 'item:test_prism_page_3',
          hint: 'Test hint three: sealed in fire wax at tile (18, 10).',
          state: 'sealed',
          sealedItem: 'item:test_prism_page_3_sealed',
          seal: { kind: 'road', road: 'fire' },
          spots: [{ id: 'sealed_three', kind: 'world_tile', item: 'item:test_prism_page_3_sealed', spaceId: 0, tileX: 18, tileY: 10, reachTiles: 2 }],
        },
    ],
    binding: {
      materials: [
        { item: 'item:paper', count: 1 },
        { item: 'item:string', count: 2 },
        { item: 'item:glue', count: 1 },
        { item: 'item:leather', count: 1 },
      ],
      ticks: bindTicks,
      apprenticeAllowed: true,
    },
  };

  const definitions = [...base.definitions.values()].map((definition) => (
    definition.id === GRIMOIRE_SPELL_PAGES_BALANCE_ID && 'value' in definition
      ? { ...definition, value: enabled ? 1 : 0 }
      : definition
  ));
  return [...definitions, testSpell, ...items, trail];
}

/** Builds a fully validated ContentRegistry with the test-only 3-page spell trail and Field Grimoire. */
export function registryWithTestGrimoire(base: ContentRegistry, options: TestGrimoireOptions = {}): ContentRegistry {
  const definitions = testGrimoireDefinitions(base, options);
  const built = buildContentRegistry(definitions.map((definition) => ({ id: definition.id, kind: definition.kind, json: definition })));
  if (!built.report.valid) {
    throw new Error(`test_grimoire_registry_invalid:${built.report.errors.map((e) => `${e.definitionId}:${e.path}:${e.message}`).join('; ')}`);
  }
  return built.registry;
}
