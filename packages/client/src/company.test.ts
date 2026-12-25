import { describe, expect, it } from 'vitest';
import { companyGroups, CompanyNews, type CompanyFacts } from './company.js';

const who = (hex: string) => ({ toHexString: () => hex });
const facts = (change: Partial<CompanyFacts> = {}): CompanyFacts => ({ me: 'me', nowTick: 100n, party: [], invites: [], friends: [], mostInParty: 5,
  players: [{ identity: who('me'), displayName: 'Me' }, { identity: who('ann'), displayName: 'Ann' }, { identity: who('ben'), displayName: 'Ben' }], ...change });
const words = (change: Partial<CompanyFacts> = {}) => companyGroups(facts(change)).map(({ id, rows, action }) => [id, action?.id ?? '', rows.map(({ name, caption, actions }) => `${name}: ${caption} [${actions.map((entry) => entry.id).join(' ')}]`)]);
const member = (hex: string, leads = false, online = true) => ({ identity: who(hex), name: hex, online, leads });
const friend = (id: bigint, hex: string, state = 'friend', online = true) => ({ id, state, identity: who(hex), name: hex, online });

describe('friends and party', () => {
  it('begins with everybody who plays now, without yourself', () => {
    expect(words()).toEqual([['party', '', []], ['friends', '', []], ['others', '', ['Ann:  [invite ask]', 'Ben:  [invite ask]']]]);
  });
  it('lets only who leads ask others in and send them away, and nobody when it is full', () => {
    expect(words({ party: [member('me', true), member('ann', false, false)] })[0]).toEqual(['party', 'leave', ['me: You lead the party []', 'ann: Away [remove]']]);
    expect(words({ party: [member('ann', true), member('me')] })).toEqual([
      ['party', 'leave', ['ann: Leads the party []', 'me: You []']], ['friends', '', []], ['others', '', ['Ann:  [ask]', 'Ben:  [ask]']]]);
    const full = ['me', 'c', 'd', 'e', 'f'].map((hex) => member(hex, hex === 'me'));
    expect(words({ party: full }).at(-1)).toEqual(['others', '', ['Ann:  [ask]', 'Ben:  [ask]']]);
  });
  it('puts friends who play first and offers only what works with them', () => {
    expect(words({ party: [member('me', true), member('cid')], friends: [friend(1n, 'abe', 'friend', false), friend(2n, 'ben'), friend(3n, 'cid'), friend(4n, 'dot', 'you_ask', false)] })[1])
      .toEqual(['friends', '', ['ben: Plays now [invite whisper drop]', 'cid: In your party [whisper drop]', 'abe: Away [drop]', 'dot: has not answered yet [drop]']]);
  });
  it('shows what others ask on top, forgets old invitations, and no yes to a second party', () => {
    const invites = [{ partyId: 4n, name: 'Cid', expiresTick: 200n }, { partyId: 5n, name: 'Old', expiresTick: 100n }];
    expect(words({ invites, friends: [friend(1n, 'eva', 'asks_you', false)] }).slice(0, 2)).toEqual([
      ['invites', '', ['Cid: asks you to join their party [join no]']], ['asked', '', ['eva: wants to be friends [yes drop]']]]);
    expect(words({ invites, party: [member('me', true)] })[0]).toEqual(['invites', '', ['Cid: asks you to join their party [no]']]);
  });
  it('asks twice before something ends', () => {
    const groups = companyGroups(facts({ party: [member('me', true), member('ann')], friends: [friend(1n, 'ben')] }));
    const sure = groups.flatMap(({ action, rows }) => [...(action ? [action] : []), ...rows.flatMap(({ actions }) => actions)]).filter((entry) => entry.sure).map(({ id }) => id);
    expect(sure).toEqual(['leave', 'remove', 'drop']);
  });
  it('tells once when somebody asks, and all of it after coming back', () => {
    const news = new CompanyNews(), invite = { partyId: 4n, name: 'Cid', expiresTick: 200n }, eva = friend(1n, 'eva', 'asks_you');
    expect(news.read('a', facts())).toBeNull();
    expect(news.read('a', facts({ invites: [invite] }))).toBe('Cid asks you to join their party');
    expect(news.read('a', facts({ invites: [invite] }))).toBeNull();
    expect(news.read('a', facts({ invites: [invite], friends: [eva] }))).toBe('eva wants to be friends');
    expect(news.read('b', facts({ invites: [invite], friends: [eva] }))).toBe('2 players wait for your answer');
    // Asked again after the first invitation ran out.
    expect(news.read('b', facts({ invites: [{ ...invite, expiresTick: 300n }], friends: [eva] }))).toBe('Cid asks you to join their party');
  });
});

it('names the titles the village gave', () => {
  const who = (hex: string) => ({ toHexString: () => hex }), titleOf = (hex: string) => hex === 'x' ? null : `Friend of ${hex}`;
  const groups = companyGroups({ me: 'me', nowTick: 0n, party: [], invites: [], mostInParty: 5, titleOf, friends: [{ id: 1n, state: 'friend', identity: who('a'), name: 'Ann', online: true }], players: [{ identity: who('b'), displayName: 'Ben' }, { identity: who('x'), displayName: 'Xia' }] });
  expect(groups.flatMap(({ rows }) => rows.map(({ name, caption }) => [name, caption]))).toEqual([['Ann', 'Plays now, Friend of a'], ['Ben', 'Friend of b'], ['Xia', '']]);
});
