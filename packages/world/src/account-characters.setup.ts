import { accountOfIdentity } from '../../sim/src/account-characters.js';

/** Test setup. Many world tests run single functions cut out of `index.ts` through `new Function` with their own small
 * fakes. Those functions ask who the account behind a character is, so the helpers of `account-characters.ts` are put
 * within reach here, in a form that accepts the fakes: an "identity" that is a string or a bare object is its own
 * account. Real modules import the real helpers; `account-characters.test.ts` tests those. */
type Fake = { readonly __identity__?: unknown; isEqual?(other: unknown): boolean };

function accountOf(identity: Fake): Fake {
  const value = identity?.__identity__;
  if (typeof value !== 'bigint') return identity;
  const account = accountOfIdentity(value);
  return account === value ? identity : new (identity.constructor as new (account: bigint) => Fake)(account);
}

function sameAccount(left: Fake, right: Fake): boolean {
  const a = accountOf(left), b = accountOf(right);
  return a === b || (typeof a?.isEqual === 'function' && a.isEqual(b));
}

function playedCharacter(db: { account_active_character?: { account: { find(account: Fake): { identity: Fake } | null } } }, account: Fake): Fake {
  return db?.account_active_character?.account.find(account)?.identity ?? account;
}

/** Nobody tries a scene in those tests, unless their fake has the table. */
const triesScene = (ctx: { db?: { scene_trial?: { identity: { find(identity: Fake): unknown } } } }, identity: Fake): boolean => ctx.db?.scene_trial != null && ctx.db.scene_trial.identity.find(identity) !== null;

Object.assign(globalThis, { accountOf, sameAccount, playedCharacter, accountOnly: <T>(action: T): T => action, whileTrying: <T>(action: T): T => action, triesScene });
