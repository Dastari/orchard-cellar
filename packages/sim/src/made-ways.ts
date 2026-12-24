/**
 * Ways that a painter draws over any ground, from the rock and ash of the volcanic land. A map cell names one in a `path:<id>` part; its ground, its height
 * and who may walk there stay as they are. Beside each other they run into one another: laid slabs thin out into the trodden ash within a few tiles.
 */
export interface MadeWay {
  readonly id: string;
  readonly label: string;
  /** For the brush. */
  readonly words: string;
  /** What another land makes of it when that land is painted over it with its paths. */
  readonly like: string;
}
export const MADE_WAYS: readonly MadeWay[] = Object.freeze([
  { id: 'ashway', label: 'Trodden ash', words: 'A track worn into ash and cinder. One to three tiles wide', like: 'track' },
  { id: 'oldroad', label: 'Broken old road', words: 'Basalt slabs, many of them gone. Runs out into trodden ash', like: 'cobble' },
  { id: 'court', label: 'Old basalt slabs', words: 'Nearly whole slabs: courts, stairs and bridges over lava', like: 'paved' },
]);
/** The land whose stone they are. */
export const MADE_WAY_LAND = 'volcanic';
const BY_SLOT: ReadonlyMap<string, MadeWay> = new Map(MADE_WAYS.map(way => [`path:${way.id}`, way]));

export const madeWayOf = (parts: readonly { readonly slot: string }[] | undefined): MadeWay | null => { for (const { slot } of parts ?? []) { const way = BY_SLOT.get(slot); if (way !== undefined) return way; } return null; };
