import { expect, it } from 'vitest';
import { villageBundle } from './village-browser-bundle.mjs';

// Run the actual browser build in CI, even on machines without Chrome or a local art atlas.
it('bundles the village dialogue and resident portraits with the current client (BUG-232)', async () => {
  expect(await villageBundle()).toContain('window.fixture');
}, 60_000);
