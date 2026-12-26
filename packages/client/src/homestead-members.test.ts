import { characterIdentity } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { homesteadOfRoster, homesteadOfSpace, homesteadRoleOn } from './homestead-members.js';

const hex = (value: bigint) => value.toString(16).padStart(64, '0');
const account = (seed: bigint) => 0xc200n << 240n | seed << 64n, id = (value: string) => ({ toHexString: () => value });
const ann = hex(account(1n)), ben = hex(account(2n)), cat = hex(account(3n)), catSecond = hex(characterIdentity(account(3n), 1)), dan = hex(account(4n));
const homes = [{ spaceId: 10001, residenceSpaceId: 30002, owner: id(ann) }, { spaceId: 10002, residenceSpaceId: undefined, owner: id(ben) }];

describe('roles on farms', () => {
  // What Ben's client holds: Cat helps on Ben's farm, Ben builds on Ann's.
  const ofBen = [{ spaceId: 10002, guest: id(catSecond), role: 'worker' }, { spaceId: 10001, guest: id(ben), role: 'builder' }];
  it('counts a role only on the farm it is for', () => {
    expect(homesteadRoleOn(ofBen, 10001, ben)).toBe('builder');
    expect(homesteadRoleOn(ofBen, 10002, ben)).toBeNull();
    expect(homesteadRoleOn(ofBen, 10001, cat)).toBeNull();
    expect(homesteadRoleOn(ofBen, 10001, dan)).toBeNull();
    expect(homesteadRoleOn([{ ...ofBen[1]!, role: 'king' }], 10001, ben)).toBeNull();
  });
  it('knows a helper by the account, whichever character they play', () => {
    expect(catSecond).not.toBe(cat);
    expect(homesteadRoleOn(ofBen, 10002, cat)).toBe('worker');
    expect(homesteadRoleOn(ofBen, 10002, catSecond)).toBe('worker');
  });
  it('finds the farm of the land, the house and the cellar', () => {
    expect([10001, 30002, 30003, 10002].map(space => homesteadOfSpace(homes, space)?.spaceId)).toEqual([10001, 10001, 10001, 10002]);
    expect(homesteadOfSpace(homes, 0)).toBeUndefined();
  });
  it('lists the helpers of your own farm, or your own role on the farm you visit', () => {
    expect(homesteadOfRoster(homes, 0, ben)).toBe(10002);
    expect(homesteadOfRoster(homes, 30002, ben)).toBe(10001);
    expect(homesteadOfRoster(homes, 0, cat)).toBeNull();
    expect(homesteadOfRoster(homes, 0, null)).toBeNull();
  });
});
