import { expect, it } from 'vitest';
import { targetKind } from './target-kind.js';

it('tells the frame of a target what stands there', () => {
  expect(targetKind({ name: 'Caldera Warden II', enemy: { warden: true } })).toEqual({ kind: 'guardian' });
  expect(targetKind({ name: 'Crypt Guardian', enemy: { warden: false } })).toEqual({ kind: 'guardian' });
  expect(targetKind({ name: 'Cave Slime', enemy: { warden: false } })).toEqual({ kind: 'enemy' });
  expect(targetKind({ name: 'Fin' })).toEqual({ kind: 'person' });
  expect(targetKind({ name: 'Wooden Boat', mount: 'boat' })).toEqual({ kind: 'thing' });
});
it('names the animal only where its own name does not', () => {
  expect(targetKind({ name: 'Clover', species: 'cow' })).toEqual({ kind: 'animal', doing: 'Cow' });
  expect(targetKind({ name: 'cow', species: 'cow' })).toEqual({ kind: 'animal' });
  expect(targetKind({ name: 'Farm Horse', mount: 'horse' })).toEqual({ kind: 'animal' });
});
