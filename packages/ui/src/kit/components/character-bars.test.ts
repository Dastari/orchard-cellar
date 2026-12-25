import { createCanvas } from '@napi-rs/canvas';
import { expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, runtimePlayerAppearanceCatalog } from '@orchard/sim';
import type { UiRect } from '../../geometry.js';
import { uiTestArt } from '../lab/testing/art.js';
import { UiRoot } from '../runtime/root.js';
import { uiCharacter } from './character.js';
import type * as Parts from './parts.js';

const bars = vi.hoisted((): UiRect[] => []);
vi.mock('./parts.js', async original => { const real = await original<typeof Parts>(); return { ...real, paintUiBar: (...given: Parameters<typeof real.paintUiBar>) => { if (given[4] === 'power') bars.push(given[2]); real.paintUiBar(...given); } }; });

it('ends the bars of all professions at one place in a low window, whatever stands behind them', async () => {
  const root = new UiRoot({ scale: 1, art: await uiTestArt() }); root.resize(480, 270);
  root.mount(uiCharacter({ page: { width: 204, height: 206, single: false }, model: { appearanceCatalog: runtimePlayerAppearanceCatalog(bootstrapContentRegistry())!, playerId: 'mara', displayName: 'Mara',
    appearance: { hairKind: 'mop', shirtKind: 'farmer_green', pantsKind: 'farmer_white_brown', shoesKind: 'brown', hairColour: 'brown', skin: 'light', eyes: 'natural', beard: 'none' },
    baseAttributes: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, resolvedAttributes: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, health: 1, maxHealth: 1, mana: 1, maxMana: 1, vigour: 1, maxVigour: 1,
    tracks: [{ track: 'farming', experience: 400_000n, spentPoints: 0, bonusPoints: 0 }, { track: 'combat', experience: 0n, spentPoints: 0, bonusPoints: 0 }], effects: [], equipment: [] } })); root.arrange();
  bars.length = 0; root.draw(createCanvas(480, 270).getContext('2d') as unknown as CanvasRenderingContext2D);
  expect(bars).toHaveLength(5); expect(bars[0]!.x).toBeGreaterThan(20); expect(new Set(bars.map(({ width }) => width)).size).toBe(1); root.dispose();
});
