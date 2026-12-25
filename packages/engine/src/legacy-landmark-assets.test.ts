import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {LEGACY_LANDMARK_ASSET_NAMES} from './legacy-landmark-assets.js';

it('preserves the exact legacy landmark asset compatibility catalog',()=>{
  expect(Object.keys(LEGACY_LANDMARK_ASSET_NAMES)).toHaveLength(33);
  expect(createHash('sha256').update(JSON.stringify(LEGACY_LANDMARK_ASSET_NAMES)).digest('hex'))
    .toBe('8a9bfa9a61c2c8dab765f3603fb9cc4388937092a7e046cd40b382481edb03b2');
});
