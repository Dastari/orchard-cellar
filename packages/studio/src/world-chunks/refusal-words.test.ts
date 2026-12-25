import { mapChangeRefusal, type MapChangeRowReport } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { mapRefusalWords } from './refusal-words.js';

const row = (at: number): MapChangeRowReport => ({ table: 'world_chest', label: 'chest', key: `${at}`, what: '', owner: 'secret', tileX: at, tileY: 7, fate: 'cut-off', because: '' });

describe('the words for a map that the world does not take', () => {
  it('names each thing, where it is and what would happen to it', () => {
    expect(mapRefusalWords(`Error: ${mapChangeRefusal([row(3)])}`)).toBe('Not published: one thing is in the way. chest at 3, 7 could not be reached.');
  });
  it('names a few and counts the rest, and never says whose they are', () => {
    const words = mapRefusalWords(mapChangeRefusal(Array.from({ length: 60 }, (_, at) => row(at))));
    expect(words).toContain('60 things are in the way'); expect(words).toContain('chest at 4, 7'); expect(words).toContain('and 55 more'); expect(words).not.toContain('secret');
  });
  it('explains the other refusals and passes on what it does not know', () => {
    expect(mapRefusalWords('map_change_unchecked')).toContain('could not read the island');
    expect(mapRefusalWords('map_resource_destination_blocked:tree-12')).toContain('"tree-12"');
    expect(mapRefusalWords('live_map_revision_conflict')).toContain('somebody else went live first');
    expect(mapRefusalWords('terrain_picture_missing_wood:10,6')).toBe(
      'Not published: something changed in or near a painted forest around 168, 104, and its trees have to be painted first.',
    );
    expect(mapRefusalWords('terrain_picture_missing_wood')).toContain('painted forest');
    expect(mapRefusalWords('chunk_manifest_too_large')).toContain('4 MiB');
    expect(mapRefusalWords('developer_map_publishing_paused')).toContain('paused');
    expect(mapRefusalWords('developer_mode_disabled')).toContain('switched off');
    expect(mapRefusalWords('access_changed')).toContain('rights changed');
    expect(mapRefusalWords('something_new:3')).toBe('something_new:3');
    // A refusal of a procedure of the world, as it reaches the client.
    const from = 'The module instance encountered a fatal error: ';
    expect(mapRefusalWords(`${from}something_new:3`)).toBe('something_new:3'); expect(mapRefusalWords(`${from}live_map_revision_conflict`)).toContain('somebody else went live first');
    expect(mapRefusalWords(from + mapChangeRefusal([row(1)]))).toBe(mapRefusalWords(mapChangeRefusal([row(1)])));
  });
});
