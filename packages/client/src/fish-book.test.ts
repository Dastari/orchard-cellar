import { bootstrapContentRegistry } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { fishBookRows, FishNews, fishWeight } from './fish-book.js';

const registry = bootstrapContentRegistry(), record = (itemKind: string, caught: number, heaviestGrams: number, lastGrams = heaviestGrams) => ({ itemKind, caught, heaviestGrams, lastGrams });

describe("the Angler's Notebook", () => {
  it('has a line for every kind, with the own catch and whether it bites now', () => {
    const rows = fishBookRows(registry, [record('eel', 3, 1_240)], [{ itemKind: 'eel', grams: 2_300, name: 'Ada' }, { itemKind: 'pike', grams: 900, name: '' }], { season: 'autumn', night: true, rain: false });
    expect(rows.map(({ name }) => name)).toEqual(['Bream', 'Perch', 'Trout', 'Carp', 'Eel', 'Pike', 'Burbot', 'Sturgeon']);
    expect(rows.filter(({ now }) => now).map(({ name }) => name)).toEqual(['Bream', 'Eel']);
    expect(rows.filter(({ caught }) => caught !== null)).toMatchObject([{ name: 'Eel', when: 'Summer and autumn, at night', caught: { heaviest: '1.2 kg', count: 3 }, best: 'Heaviest of all: 2.3 kg, Ada' }]);
    expect(rows.filter(({ best }) => best !== null)).toHaveLength(1);
  });
  it('says a weight as people do, and never more than there is', () => {
    expect([350, 999, 1_000, 3_299, 9_999, 41_800].map(fishWeight)).toEqual(['350 g', '999 g', '1.0 kg', '3.2 kg', '9.9 kg', '41 kg']);
  });
  it('tells of a catch once, not of what was caught before', () => {
    const news = new FishNews(), read = (rows: ReturnType<typeof record>[], session = 'a') => news.read(session, registry, rows);
    expect(read([record('pike', 2, 900)])).toBeNull();
    expect(read([record('pike', 3, 900, 800)])).toBe('A pike of 800 g'); expect(read([record('pike', 3, 900, 800)])).toBeNull();
    expect(read([record('pike', 4, 4_100)])).toBe('A pike of 4.1 kg, your heaviest yet');
    expect(read([record('pike', 4, 4_100), record('eel', 1, 600)])).toBe('Your first eel: 600 g');
    expect(read([record('pike', 4, 4_100), record('eel', 2, 600, 500)])).toBe('An eel of 500 g');
    expect(read([record('burbot', 7, 600)], 'b')).toBeNull();
  });
});
