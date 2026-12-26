import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { changesOf, clientReceives, written, type ClientReceives } from './client-receives-list.js';

const names = (...list: string[]) => ({ Product: { elements: list.map(some => ({ name: { some } })) } });
const schema = {
  typespace: { types: [names('identity', 'name'), names('id', 'secret'), names('coins')] },
  tables: [{ name: 'player', product_type_ref: 0, table_access: { Public: [] } }, { name: 'plan', product_type_ref: 1, table_access: { Private: [] } }],
  misc_exports: [{ View: { name: 'own_purse', is_public: true, is_anonymous: false, return_type: { Sum: { variants: [{ algebraic_type: { Ref: 2 } }] } } } }, {}],
};
const list: ClientReceives = { ...clientReceives(schema), showOthers: ['player'] };

describe('the list of what a client receives', () => {
  it('holds the public tables and views with their columns, and no private table', () => {
    expect(list).toEqual({ tables: { player: ['identity', 'name'] }, views: { own_purse: { columns: ['coins'], perCaller: true } }, showOthers: ['player'] });
    expect(() => clientReceives({ ...schema, tables: [] })).toThrow('gives a client nothing');
  });
  it('names every new or lost table, column and view, and every place where one player shows to another', () => {
    expect(changesOf(list, list)).toEqual([]);
    expect(changesOf(list, { tables: { player: ['identity', 'mood'], weather: ['rain'] }, views: { own_purse: { columns: ['coins'], perCaller: false } }, showOthers: ['weather'] })).toEqual([
      'new column player.mood', 'column player.name is gone', 'new public table weather: rain', 'view own_purse is now worked out once for everybody',
      'weather now shows one player to another', 'player no longer shows one player to another']);
    expect(changesOf(list, { ...list, tables: {} })).toEqual(['public table player is gone']);
  });
  it('is written with one line for each, and reads back the same', () => {
    expect(JSON.parse(written(list))).toEqual(list);
    const committed = readFileSync(new URL('../packages/world/client-receives.json', import.meta.url), 'utf8');
    expect(written(JSON.parse(committed) as ClientReceives)).toBe(committed);
  });
  it('is held against a running world by every pull request, after the module is built', () => {
    const steps = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
    expect(steps.indexOf('- run: npm run world:client-receives\n')).toBeGreaterThan(steps.indexOf('- run: npm run build -w @orchard/world\n'));
  });
});
