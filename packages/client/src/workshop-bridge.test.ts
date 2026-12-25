import { describe, expect, it, vi } from 'vitest';
import { bootstrapMachineCatalogue, createWorks, type Site, type Tile } from '@orchard/sim/automation';
import { workshopWire } from './industry.js';
import { bridgeGoods, bridgePlace } from './workshop-bridge.js';
import { WORKSHOP_MENU, workshopMenu } from './workshop-panel.js';
import { Workshop } from './workshop.js';

const machines = bootstrapMachineCatalogue(), tile = (tileX: number, tileY: number): Tile => ({ spaceId: 1, tileX, tileY });
const site: Site = { machines, actor: 'a', automated: true, loaded: () => true, reachable: () => true, terrain: () => 'floor', claim: () => ({ type: 'plot', id: 'a', owner: 'a' }) };
const at = (direction: 'north' | 'east' | 'south' | 'west') => ({ kind: 'belt_bridge', ...tile(4, 4), direction });

describe('a belt bridge in the game', () => {
  it('is set down with one click, and turns before that', () => {
    const works = createWorks('a'), send = vi.fn(), ui = new Workshop(() => ({ works, site }), send);
    ui.choose('belt_bridge');
    expect(ui.hover(tile(4, 4))).toMatchObject({ error: null, plan: { direction: 'east', end: [6, 4] }, tiles: [tile(4, 4), tile(6, 4)] });
    ui.rotate();
    expect(ui.ghost?.plan).toMatchObject({ direction: 'south', end: [4, 6] });
    const { head } = workshopMenu(ui, { title: 'Workshop', art: undefined, cliffs: false }), rows = JSON.stringify(head);
    expect(rows).toContain('Belt Bridge · South');
    expect(head.flatMap((row) => (row.kind === 'buttons' ? row.buttons : [])).find(({ id }) => id === WORKSHOP_MENU.rotate)?.disabled).not.toBe(true);
    expect(ui.press(tile(4, 4))).toBe(true);
    const [command, revision] = send.mock.calls[0]!;
    expect(JSON.parse(workshopWire(command, revision))).toMatchObject({ op: 'place', kind: 'belt_bridge', direction: 'south', tileX: 4, tileY: 4 });
  });
  it('is drawn over its three tiles, whichever way it goes', () => {
    // The drawing is three tiles wide and four high; a way from left to right lies in its third row.
    expect(bridgePlace(at('east'))).toEqual({ middle: 88, bottom: 96 });
    expect(bridgePlace(at('west'))).toEqual({ middle: 56, bottom: 96 });
    expect(bridgePlace(at('south'))).toEqual({ middle: 72, bottom: 112 });
    expect(bridgePlace(at('north'))).toEqual({ middle: 72, bottom: 80 });
  });
  it('lifts its goods on the way up, and sets them down where the next belt begins', () => {
    const way = (direction: 'east' | 'north') => [0, 1.5, 3].map((tiles) => { const { x, y } = bridgeGoods(at(direction), tiles); return [x, y]; });
    expect(way('east')).toEqual([[64, 72], [88, 64], [112, 72]]);
    expect(way('north')).toEqual([[72, 80], [72, 48], [72, 32]]);
  });
});
