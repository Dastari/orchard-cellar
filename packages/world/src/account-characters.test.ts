import { readFileSync } from 'node:fs';
import { Identity } from 'spacetimedb';
import ts from 'typescript';
import { beforeEach, describe, expect, it } from 'vitest';
import * as rules from '@orchard/sim';
import * as characters from './account-characters.js';
import { IDENTITY_SCOPE } from './identity-scope.js';

const { accountOf, accountOnly, characterOf, playAsCharacters, playedCharacter, sameAccount, whileTrying } = characters;
const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const ACCOUNT = new Identity(0xc200n << 240n | 7n), STRANGER = new Identity(0xc200n << 240n | 8n);
const SECOND = characterOf(ACCOUNT, 1);

describe('who acts', () => {
  const played = (identity: Identity | null) => ({ account_active_character: { account: { find: () => identity && { identity } } } });

  it('finds the person behind every character', () => {
    expect(characterOf(ACCOUNT, 0)).toBe(ACCOUNT);
    expect(SECOND.isEqual(ACCOUNT)).toBe(false);
    expect(accountOf(SECOND).isEqual(ACCOUNT)).toBe(true);
    expect(sameAccount(SECOND, characterOf(ACCOUNT, 5))).toBe(true);
    expect(sameAccount(SECOND, characterOf(STRANGER, 1))).toBe(false);
    expect(playedCharacter(played(null), ACCOUNT)).toBe(ACCOUNT);
    expect(playedCharacter(played(SECOND), ACCOUNT)).toBe(SECOND);
  });

  it('runs actions as the character being played, and account actions as the account', () => {
    const declared: Record<string, (ctx: unknown) => unknown> = {};
    const declare = (kind: string) => (...args: unknown[]) => { declared[kind] = args.at(-1) as (ctx: unknown) => unknown; };
    const schema = { reducer: declare('reducer'), view: declare('view'), clientConnected: declare('connect'), clientDisconnected: declare('disconnect') };
    playAsCharacters(schema);
    const who = (ctx: { sender: Identity }) => ctx.sender;
    schema.reducer({}, who); schema.view({}, {}, who); schema.clientConnected(who); schema.clientDisconnected(who);
    const order: string[] = [];
    const context = () => {
      let sender = ACCOUNT;
      return { db: played(SECOND), get senderAuth() { order.push('auth'); return {}; }, get sender() { return sender; }, set sender(next) { order.push('sender'); sender = next; } };
    };
    for (const kind of ['reducer', 'connect', 'disconnect']) expect(declared[kind]!(context())).toBe(SECOND);
    // Sign-in details are worked out from the sender the first time they are read, so that must come first.
    expect(order.slice(0, 2)).toEqual(['auth', 'sender']);
    expect(declared['view']!(Object.freeze({ db: played(SECOND), sender: ACCOUNT }))).toBe(SECOND);
    schema.reducer({}, accountOnly(who)); schema.view({}, {}, accountOnly(who));
    expect(declared['reducer']!(context())).toBe(ACCOUNT);
    expect(declared['view']!(Object.freeze({ db: played(SECOND), sender: ACCOUNT }))).toBe(ACCOUNT);
  });

  it('refuses every action of a character who may do nothing now, except those that say otherwise', () => {
    const declared: Record<string, (ctx: unknown) => unknown> = {}, declare = (kind: string) => (...args: unknown[]) => { declared[kind] = args.at(-1) as (ctx: unknown) => unknown; };
    const schema = { reducer: declare('reducer'), view: declare('view'), clientConnected: declare('connect'), clientDisconnected: declare('disconnect') }, who = (ctx: { sender: Identity }) => ctx.sender, context = () => ({ db: played(SECOND), senderAuth: {}, sender: ACCOUNT });
    // It is asked about the character, not about the account.
    playAsCharacters(schema, (ctx) => { if (ctx.sender.isEqual(SECOND)) throw new Error('not now'); });
    schema.reducer({}, who); schema.view({}, {}, who); schema.clientConnected(who); schema.clientDisconnected(who); expect(() => declared['reducer']!(context())).toThrow('not now');
    for (const kind of ['view', 'connect', 'disconnect']) expect(declared[kind]!(context())).toBe(SECOND);
    schema.reducer({}, whileTrying((ctx: { sender: Identity }) => ctx.sender)); expect(declared['reducer']!(context())).toBe(SECOND); schema.reducer({}, accountOnly((ctx: { sender: Identity }) => ctx.sender)); expect(declared['reducer']!(context())).toBe(ACCOUNT);
  });
});

type Row = Record<string, unknown>;
/** A table whose rows are found by any column; identities compare by value. */
function table(key: string, rows: Row[] = []) {
  const same = (a: unknown, b: unknown) => a === b || (a instanceof Identity && b instanceof Identity && a.isEqual(b));
  const by = (column: string) => ({
    find: (value: unknown) => rows.find((row) => same(row[column], value)) ?? null,
    filter: (value: unknown) => rows.filter((row) => same(row[column], value)),
    update: (row: Row) => { rows[rows.findIndex((old) => same(old[column], row[column]))] = row; return row; },
    delete: (value: unknown) => { const at = rows.findIndex((row) => same(row[column], value)); if (at >= 0) rows.splice(at, 1); return at >= 0; },
  });
  return { rows, [key]: by(key), by_account: by('account'), by_identity: by('identity'), insert: (row: Row) => { rows.push(row); return row; } };
}

describe('choosing, making and deleting characters', () => {
  const connection = { isEqual: (other: unknown) => other === connection }, elsewhere = { isEqual: (other: unknown) => other === elsewhere };
  const names = ['accountCharacters', 'accountCharacterRow', 'createCharacter', 'renameCharacter', 'setCharacterAppearance', 'enterAsCharacter', 'deleteCharacter', 'restoreCharacter'];
  const file = ts.createSourceFile('index.ts', source, ts.ScriptTarget.Latest, true);
  const body = names.map((name) => file.statements.find((node) => (ts.isFunctionDeclaration(node) && node.name?.text === name)
    || (ts.isVariableStatement(node) && node.declarationList.declarations[0]!.name.getText(file) === name))!.getText(file)).join('\n').replaceAll('export const ', 'const ');
  const code = ts.transpileModule(`${body}\nreturn { ${names.slice(2).join(', ')} };`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

  type World = ReturnType<typeof world>;
  function world() {
    const calls: [string, Identity][] = [];
    const note = (name: string) => (ctx: { sender: Identity }) => { calls.push([name, ctx.sender]); };
    const db = {
      membership: table('identity'), account_active_character: table('account'),
      connection_notice: table('connectionId', [{ connectionId: connection, identity: ACCOUNT, kind: 'motd' }]),
      character_profile: table('identity', [{ identity: ACCOUNT, nameChosen: true }]),
      account_character: table('identity', [{ identity: ACCOUNT, account: ACCOUNT, number: 0 }]),
      player_public: table('identity', [{ identity: ACCOUNT, displayName: 'Hazel', online: true }]),
      connection_presence_v2: table('connectionId', [{ connectionId: connection, identity: ACCOUNT }]),
      player_combat_state: table('identity'), world_clock: table('id', [{ id: 0, authorityTick: 100n }]),
    };
    const left: Identity[] = [], entries: Row[] = [];
    const deps = {
      ...rules, ...characters, SenderError: Error,
      t: new Proxy({}, { get: () => () => null }), APPEARANCE_ARGS: {}, spacetimedb: { reducer: (_args: unknown, action: unknown) => action },
      requireAuthorizedSender: () => {}, flushPlayerStatisticTime: () => {},
      prepareCharacter: (ctx: { sender: Identity }) => { note('prepare')(ctx); if (!db.character_profile.rows.some((row) => (row['identity'] as Identity).isEqual(ctx.sender))) db.character_profile.insert({ identity: ctx.sender, nameChosen: true }); },
      changeAppearance: note('look'), settleLeavingCharacter: note('settle'),
      enterWorld: (ctx: { sender: Identity }, entry: Row) => {
        note('enter')(ctx); entries.push(entry); db.player_public.rows.find((row) => (row['identity'] as Identity).isEqual(ctx.sender))!['online'] = true;
      },
      chooseCharacterName: (ctx: { sender: Identity }, name: string) => { db.player_public.rows.find((row) => (row['identity'] as Identity).isEqual(ctx.sender))!['displayName'] = name; },
      freeCharacterName: (_ctx: unknown, name: string) => { if (name === 'Taken') throw new Error('display_name_taken'); return name; },
      takeCharacterOutOfWorld: (_ctx: unknown, identity: Identity) => {
        left.push(identity); db.player_public.rows.find((row) => (row['identity'] as Identity).isEqual(identity))!['online'] = false;
      },
    };
    const reducers = new Function(...Object.keys(deps), code)(...Object.values(deps)) as Record<string, (ctx: unknown, args: Row) => void>;
    const state = { db, calls, left, entries, now: 1_000n, run(name: string, args: Row) {
      reducers[name]!({ sender: ACCOUNT, senderAuth: {}, connectionId: connection, db, timestamp: { microsSinceUnixEpoch: state.now } }, args);
    } };
    return state;
  }
  const look = { hairKind: 'a', shirtKind: 'b', pantsKind: 'c', shoesKind: 'd' };
  const make = (w: World, displayName: string) => w.run('createCharacter', { displayName, ...look });
  let w: World;
  beforeEach(() => { w = world(); });

  it('makes a character of its own, with a name and looks, and leaves the played one alone', () => {
    make(w, 'Rowan');
    expect(w.db.account_character.rows[1]).toMatchObject({ number: 1, account: ACCOUNT, lastEnteredAt: undefined });
    expect(w.db.player_public.rows.at(-1)).toMatchObject({ displayName: 'Rowan', online: false });
    expect(w.calls.map(([name, who]) => [name, who.isEqual(SECOND)])).toEqual([['prepare', true], ['look', true]]);
    expect(w.db.account_active_character.rows).toEqual([]);
  });

  it('stops at six living characters', () => {
    for (let n = 1; n < rules.ACCOUNT_CHARACTER_LIMIT; n += 1) make(w, `Farmer ${n}`);
    expect(() => make(w, 'One too many')).toThrow('character_limit');
  });

  it('changes who is played: the old one settles and leaves, every open tab follows', () => {
    make(w, 'Rowan'); w.calls.length = 0;
    w.db.connection_presence_v2.rows.push({ connectionId: { isEqual: () => false }, identity: ACCOUNT });
    w.run('enterAsCharacter', { number: 1 });
    expect(w.calls.map(([name, who]) => [name, who.isEqual(SECOND)])).toEqual([['settle', false], ['settle', false], ['enter', true]]);
    expect(w.left).toEqual([ACCOUNT]);
    expect(w.db.connection_presence_v2.rows.every((row) => (row['identity'] as Identity).isEqual(SECOND))).toBe(true);
    expect((w.db.account_active_character.rows[0]!['identity'] as Identity).isEqual(SECOND)).toBe(true);
    w.calls.length = 0;
    w.run('enterAsCharacter', { number: 1 });
    expect(w.calls).toEqual([]);
    w.run('enterAsCharacter', { number: 0 });
    expect(w.db.account_active_character.rows).toEqual([{ account: ACCOUNT, identity: ACCOUNT }]);
  });

  it('refuses a character that is not there, and changing in the middle of a blow', () => {
    expect(() => w.run('enterAsCharacter', { number: 3 })).toThrow('character_not_found');
    make(w, 'Rowan');
    w.db.player_combat_state.rows.push({ identity: ACCOUNT, kind: 'swing', readyTick: 101n });
    expect(() => w.run('enterAsCharacter', { number: 1 })).toThrow('combat_recovery');
    expect(w.left).toEqual([]);
  });

  /** This connection stands at the camp; whoever plays does so on another device. */
  const atCamp = (played: boolean) => {
    w.db.connection_notice.rows[0]!['kind'] = 'camp';
    w.db.connection_presence_v2.rows.length = 0;
    w.db.player_public.rows[0]!['online'] = played;
    if (played) {
      w.db.connection_presence_v2.rows.push({ connectionId: elsewhere, identity: ACCOUNT });
      w.db.connection_notice.rows.push({ connectionId: elsewhere, identity: ACCOUNT, kind: 'motd' });
    }
  };

  it('names the first character instead of making another while it has no name', () => {
    w.db.character_profile.rows[0]!['nameChosen'] = false;
    w.db.player_public.rows.length = 0;
    make(w, 'Hazel');
    expect(w.db.account_character.rows).toHaveLength(1);
    expect(w.db.player_public.rows).toMatchObject([{ identity: ACCOUNT, displayName: 'Hazel', online: false }]);
    expect(w.calls.map(([name, who]) => [name, who])).toEqual([['prepare', ACCOUNT], ['look', ACCOUNT]]);
  });

  it('enters from the camp: also as the one played last, and only then stands in the world', () => {
    atCamp(false);
    w.run('enterAsCharacter', { number: 0 });
    expect(w.calls).toEqual([['enter', ACCOUNT]]);
    expect(w.left).toEqual([]);
    expect(w.db.connection_presence_v2.rows).toMatchObject([{ connectionId: connection, identity: ACCOUNT }]);
    expect(w.db.connection_notice.rows).toMatchObject([{ connectionId: connection, kind: 'motd' }]);
    expect(w.entries[0]).toMatchObject({ firstLiveConnection: true });
  });

  it('sends another device back to the camp when the account plays here instead', () => {
    make(w, 'Rowan'); atCamp(true); w.calls.length = 0;
    w.run('enterAsCharacter', { number: 0 });
    expect(w.calls.map(([name]) => name)).toEqual(['settle', 'enter']);
    expect(w.entries[0]).toMatchObject({ firstLiveConnection: false });
    expect(w.left).toEqual([]);
    expect(w.db.connection_notice.rows.map((row) => row['kind'])).toEqual(['motd', 'camp']);
    expect(w.db.connection_presence_v2.rows).toMatchObject([{ connectionId: connection }]);
    w = world(); make(w, 'Rowan'); atCamp(true); w.calls.length = 0;
    w.run('enterAsCharacter', { number: 1 });
    expect(w.left).toEqual([ACCOUNT]);
    expect(w.db.connection_presence_v2.rows).toHaveLength(1);
    expect((w.db.connection_presence_v2.rows[0]!['identity'] as Identity).isEqual(SECOND)).toBe(true);
  });

  it('renames and dresses any living character of the account', () => {
    make(w, 'Rowan'); w.calls.length = 0;
    w.run('renameCharacter', { number: 1, displayName: 'Isolde' });
    expect(w.db.player_public.rows.at(-1)).toMatchObject({ displayName: 'Isolde' });
    expect(() => w.run('renameCharacter', { number: 1, displayName: 'Taken' })).toThrow('display_name_taken');
    expect(() => w.run('renameCharacter', { number: 2, displayName: 'Nobody' })).toThrow('character_not_found');
    w.run('setCharacterAppearance', { number: 1, ...look });
    expect(w.calls.map(([name, who]) => [name, who.isEqual(SECOND)])).toEqual([['look', true]]);
  });

  it('deletes the one played last once nobody plays it, even while it still stands in the world', () => {
    atCamp(true);
    expect(() => w.run('deleteCharacter', { number: 0, typedName: 'Hazel' })).toThrow('character_in_world');
    w.db.connection_notice.rows.pop();
    w.run('deleteCharacter', { number: 0, typedName: 'Hazel' });
    expect(w.left).toEqual([ACCOUNT]);
    expect(w.db.connection_presence_v2.rows).toEqual([]);
  });

  it('deletes only with the name typed and never the one being played, and restores for thirty days', () => {
    make(w, 'Rowan');
    expect(() => w.run('deleteCharacter', { number: 0, typedName: 'Hazel' })).toThrow('character_in_world');
    expect(() => w.run('deleteCharacter', { number: 1, typedName: 'rowan' })).toThrow('character_name_mismatch');
    w.run('deleteCharacter', { number: 1, typedName: 'Rowan' });
    expect(() => w.run('enterAsCharacter', { number: 1 })).toThrow('character_deleted');
    w.now += rules.CHARACTER_RESTORE_MICROS - 1n;
    w.run('restoreCharacter', { number: 1 });
    w.run('deleteCharacter', { number: 1, typedName: 'Rowan' });
    w.now += rules.CHARACTER_RESTORE_MICROS;
    expect(() => w.run('restoreCharacter', { number: 1 })).toThrow('character_restore_expired');
  });
});

/** The two mistakes this design allows are asking an account table about a character, and running an action about the
 * person as a character. Both would quietly answer for somebody else, so the source is checked for them. */
describe('the module keeps account and character apart', () => {
  const declarations = [...source.matchAll(/^(?:export )?(?:const|function) (\w+)[\s\S]*?(?=^(?:export )?(?:const|function) |(?![\s\S]))/gmu)];

  it('never looks up an account by a character', () => {
    // Runs only inside administration, which keeps the account.
    const administration = new Set(['supportAdminMutationCountInLastHour']);
    const wrong: string[] = [];
    let checked = 0;
    for (const [text, name] of declarations) {
      for (const [, tableName, index, argument] of text.matchAll(/\bctx\.db\.(\w+)\.(\w+)\.(?:find|filter)\(([^\n]*)/gu)) {
        const column = index!.replace(/^by_/u, '').replace(/_(\w)/gu, (_match, letter: string) => letter.toUpperCase());
        if (IDENTITY_SCOPE[tableName!]?.[column] !== 'account') continue;
        checked += 1;
        if (argument!.startsWith('ctx.sender') && !text.includes('accountOnly(') && !administration.has(name!)) wrong.push(`${name}: ${tableName}.${index}`);
      }
    }
    expect(checked).toBeGreaterThan(200);
    expect(wrong).toEqual([]);
  });

  it('runs every administration action as the account', () => {
    const actions = declarations.filter(([text, name]) => /^admin[A-Z]/u.test(name!) && /spacetimedb\.(?:reducer|view)\(/u.test(text));
    expect(actions.length).toBeGreaterThan(40);
    expect(actions.filter(([text]) => !text.includes('accountOnly(')).map(([, name]) => name)).toEqual([]);
  });
});

describe('changing a character\'s looks', () => {
  const file = ts.createSourceFile('index.ts', source, ts.ScriptTarget.Latest, true);
  const body = file.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'changeAppearance')!.getText(file);
  const code = ts.transpileModule(`${body}\nreturn changeAppearance;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const clothes = { shirtKind: 'farmer_red', pantsKind: 'farmer_black', shoesKind: 'black' };
  function change(stored: Row, wanted: Row) {
    let counted = 0; const rows = table('identity', [stored]);
    const deps = { ...rules, contentRegistry: () => rules.bootstrapContentRegistry(), SenderError: Error, recordPlayerStatistic: () => { counted += 1; } };
    const run = new Function(...Object.keys(deps), code)(...Object.values(deps)) as (ctx: unknown, look: Row) => void;
    run({ sender: ACCOUNT, db: { player_appearance: rows, world_clock: table('id') } }, wanted);
    return { row: rows.rows[0]!, counted };
  }
  const old = { identity: ACCOUNT, hairKind: 'hair_2_black', ...clothes, visibleGear: 'hearth_common_head', hairColour: '', skin: 'light', eyes: 'natural', beard: 'none' };

  it('stores all eight choices and nothing else that a caller passes along', () => {
    const look = { hairKind: 'twin_braids', ...clothes, hairColour: 'rose', skin: 'ebony', eyes: 'amber', beard: 'goatee' };
    const { row, counted } = change(old, { ...look, identity: SECOND, visibleGear: 'crown', number: 3 });
    expect(row).toEqual({ identity: ACCOUNT, visibleGear: 'hearth_common_head', ...look });
    expect(counted).toBe(1);
  });

  it('leaves a row alone when its looks are the same under the old and the new names', () => {
    const { row, counted } = change(old, { hairKind: 'quiff', ...clothes, hairColour: 'black', skin: 'light', eyes: 'natural', beard: 'none' });
    expect(row).toBe(old); expect(counted).toBe(0);
  });

  it('refuses names that the content does not offer', () => {
    const look = { hairKind: 'mop', ...clothes, hairColour: 'brown', skin: 'light', eyes: 'natural', beard: 'none' };
    for (const field of Object.keys(look)) expect(() => change(old, { ...look, [field]: 'gold' }), field).toThrow('invalid_appearance');
  });

  it('adds the new columns at the end of the row, each with a default, so that a normal update can add them', () => {
    const declared = source.slice(source.indexOf('const player_appearance = table('));
    const columns = [...declared.slice(0, declared.indexOf('\n);')).matchAll(/^ {4}(\w+): t\.(.*),$/gmu)].map(([, name, type]) => [name, type]);
    expect(columns.slice(0, 5).map(([name]) => name)).toEqual(['identity', 'hairKind', 'shirtKind', 'pantsKind', 'shoesKind']);
    expect(columns.slice(5).map(([name, type]) => [name, type!.includes('.default(')])).toEqual([
      ['visibleGear', true], ['hairColour', true], ['skin', true], ['eyes', true], ['beard', true]]);
  });
});
