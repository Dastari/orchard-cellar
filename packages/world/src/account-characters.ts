import { Identity } from 'spacetimedb';
import { accountOfIdentity, characterIdentity } from '@orchard/sim';

/** Several characters on one account: who is asking, and who are they playing.
 *
 * `ctx.sender` is the CHARACTER in every reducer and view, because nearly all of them are about the one being played.
 * The swap happens once, where the action is declared (`playAsCharacters`). `accountOf` gives the person behind any
 * identity without a lookup; use it for everything marked `account` in `identity-scope.ts`. Actions about the person,
 * such as administration, Studio and choosing a character, are declared with `accountOnly` and keep the account. */

/** The account behind a character. Accounts, and identities that belong to nobody, stay as they are. */
export function accountOf(identity: Identity): Identity {
  const account = accountOfIdentity(identity.__identity__);
  return account === identity.__identity__ ? identity : new Identity(account);
}

export function characterOf(account: Identity, number: number): Identity {
  return number === 0 ? account : new Identity(characterIdentity(account.__identity__, number));
}

export function sameAccount(left: Identity, right: Identity): boolean {
  return accountOf(left).isEqual(accountOf(right));
}

export interface ActiveCharacterDb {
  readonly account_active_character: {
    readonly account: { find(account: Identity): { readonly identity: Identity } | null };
  };
}

/** The character an account plays now, or played last. Accounts that never chose one play their first. */
export function playedCharacter(db: ActiveCharacterDb, account: Identity): Identity {
  return db.account_active_character.account.find(account)?.identity ?? account;
}

type Action = (...args: never[]) => unknown;
interface CallContext { sender: Identity; readonly senderAuth?: unknown; readonly db: ActiveCharacterDb }
const accountActions = new WeakSet<Action>();

/** Declares an action about the person instead of the character: `ctx.sender` stays the account. */
export function accountOnly<F extends Action>(action: F): F {
  accountActions.add(action);
  return action;
}

/** Changes who a reducer acts as for the rest of the call. Sign-in details are read first: they belong to the account. */
export function actAs(ctx: { sender: Identity; readonly senderAuth: unknown }, identity: Identity): void {
  void ctx.senderAuth;
  ctx.sender = identity;
}

const trialActions = new WeakSet<Action>();
/** Declares an action that somebody may use while they only try a scene (`quest-scene.ts`): to walk, to answer, to go
 * back to Studio. Every other one is refused then, also those that nobody has written yet. */
export function whileTrying<F extends Action>(action: F): F {
  trialActions.add(action);
  return action;
}

function asCharacter(action: Action, frozen: boolean, refuse?: (ctx: CallContext) => void): Action {
  if (accountActions.has(action)) return action;
  const act = action as (ctx: CallContext, ...rest: unknown[]) => unknown;
  const run: typeof act = refuse === undefined || trialActions.has(action) ? act : (ctx, ...rest) => { refuse(ctx); return act(ctx, ...rest); };
  return ((ctx: CallContext, ...rest: unknown[]) => {
    const identity = playedCharacter(ctx.db, ctx.sender);
    if (identity === ctx.sender || identity.isEqual(ctx.sender)) return run(ctx, ...rest);
    if (frozen) return run({ ...ctx, sender: identity }, ...rest);
    actAs(ctx as CallContext & { senderAuth: unknown }, identity);
    return run(ctx, ...rest);
  }) as unknown as Action;
}

/** Makes every reducer and view declared on the schema afterwards run as the character being played. Procedures are
 * administration only and keep the account. `refuse` throws for a character who may do nothing now. */
export function playAsCharacters(schema: object, refuse?: (ctx: CallContext) => void): void {
  const target = schema as Record<string, (...args: unknown[]) => unknown>;
  for (const [kind, frozen] of [['reducer', false], ['clientConnected', false], ['clientDisconnected', false], ['view', true]] as const) {
    const declare = target[kind]!.bind(schema);
    target[kind] = (...args) => declare(...args.slice(0, -1), asCharacter(args.at(-1) as Action, frozen, kind === 'reducer' ? refuse : undefined));
  }
}
