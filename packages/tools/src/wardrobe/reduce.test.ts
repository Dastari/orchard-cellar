import { expect, it } from 'vitest';
import { decodeSheetPng } from '@orchard/ui/wardrobe/testing';
import { reduceCell, type Cell } from './reduce.js';
import { encodeSheet } from './sheet-format.js';

const INK = 0xff100808, RED = 0xff3030d0, PINK = 0xff9090f0;
const LETTERS: Readonly<Record<string, number>> = { '.': 0, o: INK, r: RED, p: PINK };
const cell = (...rows: string[]): Cell => ({ width: rows[0]!.length, height: rows.length, rgba: Uint32Array.from(rows.join(''), letter => LETTERS[letter]!) });
const text = ({ width, rgba }: Cell): string[] => { const letters = Array.from(rgba, colour => Object.keys(LETTERS).find(letter => LETTERS[letter] === colour)!); return Array.from({ length: letters.length / width }, (_, row) => letters.slice(row * width, (row + 1) * width).join('')); };

it('keeps a closed outline and the common colour inside it', () => {
  expect(text(reduceCell(cell('..oooooo..', '.orrrrrro.', '.orrpprro.', '.orrpprro.', '.orrrrrro.', '.orrrrrro.', '.orrrrrro.', '..oooooo..', '..........', '..........'))))
    .toEqual(['.ooo.', 'orpro', 'orrro', '.ooo.', '.....']);
});
it('gives a thin blade its own colour, not only its outline', () => {
  expect(text(reduceCell(cell('............', '............', '.oooooooooo.', '.orrrrrrrro.', '............', '............')))).toEqual(['......', 'orrrro', '......']);
  expect(text(reduceCell(cell('............', '.oooooooooo.', '.orrrrrrrro.', '.oooooooooo.', '............', '............')))[1]).toContain('oooo');
});
it('lets a half-covered pixel of the face show, but not one of a hat over nothing', () => {
  const fringe = cell('oooo', 'oooo', 'oooo', '....'), face: Cell = { width: 2, height: 2, rgba: Uint32Array.from([0, 0, RED, RED]) };
  expect(text(reduceCell(fringe, face, true))).toEqual(['oo', '..']); expect(text(reduceCell(fringe, face))).toEqual(['oo', 'oo']);
});
it('writes a sheet that the game reads back exactly, and refuses soft edges', async () => {
  const cells = [cell('or', '.p'), cell('..', 'ro'), cell('pp', 'pp')], { width, indices, palette } = await decodeSheetPng(encodeSheet(cells));
  expect(width).toBe(6); expect([...indices].map(index => palette[index])).toEqual([0, 1].flatMap(y => cells.flatMap(({ rgba }) => [...rgba.slice(y * 2, y * 2 + 2)])));
  expect(() => encodeSheet([{ width: 1, height: 1, rgba: Uint32Array.from([0x80ffffff]) }])).toThrow('half-transparent');
});
