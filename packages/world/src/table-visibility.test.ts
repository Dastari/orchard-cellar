import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Every client can read every row of a public table, so making one public is a
 * privacy decision. Private rows reach their owner through `own_*` views. Add a
 * table here only after checking that no column says something about a player
 * that others should not know.
 */
const PUBLIC_TABLES = [
  // Players as others see them.
  'player_public', 'player_appearance', 'player_position', 'player_jump_state', 'player_party', 'player_party_member',
  // Published content and the state of spaces.
  'content_head', 'content_definition', 'space_admin_flag', 'space_portal', 'world_chunk_head', 'world_chunk_shadow',
  'world_clock', 'world_environment', 'calendar_pace', 'world_wind', 'world_seed', 'homestead', 'cellar_excavation',
  // Kinds of things on a farm and their tiles, as anybody sees them there. Not what they hold, whose they are, or who is at home.
  'homestead_layout',
  // The land of a farm: hills, water, ground and where trees stood on the day it was founded. The island shows the same to everybody.
  'farm_plot',
  'farm_stair',
  // Things standing in the world.
  'world_tree', 'willow_cart', 'world_campfire_state', 'world_surface', 'world_resource', 'world_soil', 'world_crop',
  // What was done for a fruit tree on a farm: anybody near may see how it will bear.
  'plant_care',
  'world_item', 'world_chest', 'world_placeable', 'world_hive', 'world_merchant',
  // Creatures and combat.
  'world_npc', 'world_wildlife_profile', 'outdoor_enemy_profile', 'rogue_enemy_profile', 'enemy_attack',
  // What an enemy is doing in its fight, and ground it has left burning or poisoned. No player is named in either.
  'enemy_fight', 'enemy_patch',
  'world_projectile', 'world_combat_target', 'magic_cast', 'spell_state',
  // How a ship lies and moves and who steers it, as anybody near it sees. Not what it carries or whose it is.
  'ship_helm',
  // Horse carts: how they stand and move, the sort of load one sees on them, and who pulls. Never what they carry or whose they are.
  'horse_cart', 'horse_team',
  // The parts one sees on a ship and how full its hold is, as the load on deck shows it. Not what is in it or whose it is.
  'ship_outfit',
  // Goods adrift and wrecks, which lie there for everybody.
  'sea_drift',
  // What a village has been given for its works, all together, and what stands already. Never who gave.
  'village_work',
  // Which serpent hunts which ship, and the line of its ram, which everybody near must see in time.
  'sea_hunt',
  // Who rides on which ferry, as everybody on the quay sees it, and the fare that all pay.
  'passage_rider',
  // Travellers as others see them: who gathers light, and who has just come out where. Never what they carry or have woken.
  'travel_cast', 'travel_passage', 'travel_portal',
  // Ropes on the walls, which everybody sees and may climb.
  'climbing_rope',
  'thrown_lure',
  // Who holds a spyglass up, and which way, as anybody near sees it. The far land itself is public.
  'spyglass_look',
  // Hired hands of a farm as anybody there sees them: who, at what work, hay or a basket. Never the pay box or what is in the basket.
  'farmhand',
  // Stalls of the market and what lies on them for sale: whose, until when, and the price, as the slate says. Never what was earned.
  'market_stall', 'market_good',
  // How often a character came back up from the Delve: the marks on their planter show it to every visitor.
  'delve_wins',
  // A farm's animals as every visitor sees them: kind, age, how well kept and when they last gave. Never whose they are.
  'farm_animal',
];

interface DeclaredTable { readonly name: string; readonly visibility: 'public' | 'private' | 'unclear' }

/** Reads each `table({ name, public })` declaration from the syntax tree, so layout and order do not matter. */
function declaredTables(): readonly DeclaredTable[] {
  const root = new URL('./', import.meta.url), found: DeclaredTable[] = [];
  const files = (readdirSync(root, { recursive: true }) as string[])
    .filter((file) => file.endsWith('.ts') && !/\.(?:test|fixture|setup)\.ts$/u.test(file));
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(new URL(file, root), 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      const options = ts.isCallExpression(node) && node.expression.getText(source) === 'table' ? node.arguments[0] : undefined;
      if (options !== undefined) {
        const properties = ts.isObjectLiteralExpression(options) ? options.properties : [];
        const value = (key: string): string | undefined => {
          const property = properties.find((entry) => entry.name?.getText(source) === key);
          return property === undefined ? undefined : ts.isPropertyAssignment(property) ? property.initializer.getText(source) : '?';
        };
        const visible = value('public');
        const literal = ts.isObjectLiteralExpression(options) && !properties.some(ts.isSpreadAssignment);
        found.push({
          name: value('name')?.replaceAll("'", '') ?? `${file}: unnamed`,
          visibility: !literal || !['true', 'false', undefined].includes(visible) ? 'unclear' : visible === 'true' ? 'public' : 'private',
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

describe('table visibility', () => {
  const tables = declaredTables();
  const named = (visibility: DeclaredTable['visibility']) =>
    tables.filter((table) => table.visibility === visibility).map(({ name }) => name).sort();

  it('reads the real schema, and every declaration says plainly whether it is public', () => {
    expect(tables.length).toBeGreaterThan(150);
    expect(named('unclear')).toEqual([]);
    expect(named('private')).toEqual(expect.arrayContaining([
      'player_trade_session', 'player_trade_offer', 'player_quest', 'player_wallet', 'player_container_cell',
      'account_character', 'chat_message', 'live_map_document', 'world_resource_mining_claim',
    ]));
  });

  it('makes only the reviewed tables public', () => {
    expect(named('public')).toEqual([...PUBLIC_TABLES].sort());
  });
});
