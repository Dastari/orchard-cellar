import { readFileSync } from 'node:fs';
import * as sim from '@orchard/sim';
import { isPrivateSpace, PRIVATE_SPACES } from '@orchard/sim/private-places';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const text = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), file = ts.createSourceFile('index.ts', text, ts.ScriptTarget.Latest, true);
const declared = (name: string): string => file.statements.find(node => ts.isFunctionDeclaration(node) ? node.name?.text === name
  : ts.isVariableStatement(node) && node.declarationList.declarations[0]!.name.getText(file) === name)!.getText(file);

const region = (id: string, name: string, kind: sim.MapRegionKind, rows: number[][], parentId?: string): sim.MapRegion => ({ id, name, kind, rows, ...(parentId === undefined ? {} : { parentId }) });
const harbour = sim.HEARTH_ISLANDS.willowharbour, hy = harbour.minY + 5, hx = harbour.minX + 5;
const regions = [region('main', '', 'island', []), region('meadows', 'The Home Meadows', 'region', [[366, 340, 360]], 'main'), region('quays', 'The Quays', 'region', [[hy, hx, hx + 3]])];
const manifest = (list?: readonly sim.MapRegion[]): string => JSON.stringify({ metadata: { document: list === undefined ? {} : { regions: list } } });

/** Where the camp says somebody on this tile stands. */
function camp() {
  let shadow: { revision: number; contentHash: string; manifestJson: string } | null = null, spot = { x: 0, y: 0, spaceId: sim.TOPSIDE_SPACE_ID };
  const code = ts.transpileModule(`${['readMapRegions', 'publishedMapRegions', 'characterPlace'].map(declared).join('\n')}\nreturn characterPlace;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const deps = { ...sim, isPrivateSpace, activeSpaceDefinition: () => ({ generator: 'homestead', name: '' }), instanceForSpace: () => null };
  const place = new Function(...Object.keys(deps), code)(...Object.values(deps)) as (ctx: unknown, identity: unknown) => string;
  const db = { player_position: { identity: { find: () => spot } }, world_chunk_shadow: { spaceId: { find: () => shadow } } };
  return { publish: (revision: number, manifestJson: string) => { shadow = { revision, contentHash: 'same', manifestJson }; },
    at: (tileX: number, tileY: number, spaceId: number = sim.TOPSIDE_SPACE_ID) => { spot = { x: tileX * sim.TILE_SIZE_FIXED, y: tileY * sim.TILE_SIZE_FIXED, spaceId }; return place({ db }, {}); } };
}

describe('the place the camp names for a character', () => {
  it('is the region of the published map, then the island, else nothing', () => {
    const c = camp(); c.publish(1, manifest(regions));
    expect(c.at(350, 366)).toBe('The Home Meadows'); expect(c.at(hx, hy)).toBe('The Quays');
    expect(c.at(harbour.minX, harbour.minY)).toBe(harbour.name);
    expect(c.at(350, 380)).toBe(''); expect(c.at(350, 366, 7)).toBe('farm');
  });
  it('never names a private place', () => { const c = camp(); expect(c.at(1, 1, PRIVATE_SPACES.first)).toBe(''); });
  it('says nothing on the main island before there are names, and follows a new publication', () => {
    const c = camp(); expect(c.at(350, 366)).toBe('');
    c.publish(1, manifest()); expect(c.at(350, 366)).toBe('');
    c.publish(2, manifest(regions)); expect(c.at(350, 366)).toBe('The Home Meadows');
    c.publish(3, manifest()); expect(c.at(350, 366)).toBe('');
  });
});
