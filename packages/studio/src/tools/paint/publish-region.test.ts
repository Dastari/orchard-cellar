import { expect, it } from 'vitest';
import type { MapRegion } from '@orchard/sim';
import { publishRegion } from './publish-region.js';

it('labels only the place or region that actually covers the edited tile', () => {
  const at = { tileX: 381, tileY: 379 };
  const regions: MapRegion[] = [
    { kind: 'region', id: 'fields', name: 'Fields', rows: [[379, 379, 383]] },
    { kind: 'place', id: 'farm', parentId: 'fields', name: 'Farm', rows: [[379, 380, 382]] },
  ];
  expect(publishRegion(regions, at)).toBe(', Farm');
  expect(publishRegion(regions, { ...at, tileX: 383 })).toBe(', Fields');
  expect(publishRegion(regions, { ...at, tileX: 384 })).toBe('');
  expect(publishRegion(undefined, at)).toBe('');
});
