import { accountOfIdentity } from '@orchard/sim/account-characters';
import { settledAppearance } from '@orchard/sim/stored-appearance';
import type { CampHero } from '@orchard/ui/camp';

/** What one browser tab remembers between the camp and the world. A refresh while playing returns to the world; a new
 * tab, or "Change character", begins at the camp. */
const IN_WORLD_KEY = 'orchard:camp:in-world';
const CONNECTIONS_KEY = 'orchard:camp:connections';
const REMEMBERED_CONNECTIONS = 8;

type TabStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const tabStorage = (): TabStorage | undefined => {
  try { return globalThis.sessionStorage; } catch { return undefined; }
};

export function playingInThisTab(storage = tabStorage()): boolean {
  try { return storage?.getItem(IN_WORLD_KEY) === '1'; } catch { return false; }
}
export function rememberPlaying(playing: boolean, storage = tabStorage()): void {
  try {
    if (playing) storage?.setItem(IN_WORLD_KEY, '1');
    else storage?.removeItem(IN_WORLD_KEY);
  } catch { /* a private window without storage starts at the camp again */ }
}

function readConnections(storage: TabStorage | undefined): readonly string[] {
  try {
    const value = JSON.parse(storage?.getItem(CONNECTIONS_KEY) ?? '[]') as unknown;
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch { return []; }
}
/** The host may take a while to notice that an earlier connection of this tab is gone, so the tab knows its own. */
export function rememberOwnConnection(connectionHex: string, storage = tabStorage()): void {
  const known = readConnections(storage).filter((id) => id !== connectionHex);
  try { storage?.setItem(CONNECTIONS_KEY, JSON.stringify([...known, connectionHex].slice(-REMEMBERED_CONNECTIONS))); } catch { /* as above */ }
}
export function isOwnConnection(connectionHex: string, storage = tabStorage()): boolean {
  return readConnections(storage).includes(connectionHex);
}

const HERO_KEY = 'orchard:camp:hero';
/** Who this tab plays, so a refresh and a lost connection show the same person at the fire. */
export function rememberHero(hero: CampHero, storage = tabStorage()): void {
  try { storage?.setItem(HERO_KEY, JSON.stringify(hero)); } catch { /* only a picture */ }
}
export function rememberedHero(storage = tabStorage()): CampHero | undefined {
  try {
    const { name, line, looks } = JSON.parse(storage?.getItem(HERO_KEY) ?? 'null') as CampHero;
    if (![name, line, looks.hairKind, looks.shirtKind, looks.pantsKind, looks.shoesKind].every(value => typeof value === 'string')) return undefined;
    const { worn, held } = looks, kinds = (list: unknown): readonly string[] => Array.isArray(list) ? list.filter(kind => typeof kind === 'string') : [];
    return { name, line, looks: { ...settledAppearance(looks), worn: kinds(worn), held: kinds(held) } };
  } catch { return undefined; }
}

let leaveCamp: (() => void) | null = null;
/** The camp keeps its connection until the world has one of its own, so the account is never gone in between. */
export function keepCampUntilWorld(leave: () => void): void { leaveCamp = leave; }
export function worldHandoffPending(): boolean { return leaveCamp !== null; }
export function worldTookOver(): void { leaveCamp?.(); leaveCamp = null; }

export type CampArrival = 'change' | 'elsewhere';
/** Address of the camp, keeping a local preview profile. */
export function campUrl(arrival: CampArrival, search = location.search): string {
  const slot = new URLSearchParams(search).get('slot');
  const parameters = new URLSearchParams(slot === null ? {} : { slot });
  parameters.set('camp', arrival);
  return `/?${parameters.toString()}`;
}

const accounts = new Map<string, string>();
/** Farms, crops, memberships and trains belong to the account, whichever of its characters is played. */
export function accountHexOf(identityHex: string): string;
export function accountHexOf(identityHex: string | null): string | null;
export function accountHexOf(identityHex: string | null): string | null {
  if (identityHex === null) return null;
  let account = accounts.get(identityHex);
  if (account === undefined) {
    account = /^[0-9a-f]{64}$/i.test(identityHex)
      ? accountOfIdentity(BigInt(`0x${identityHex}`)).toString(16).padStart(64, '0')
      : identityHex;
    if (accounts.size > 512) accounts.clear();
    accounts.set(identityHex, account);
  }
  return account;
}
