/** Where the shared world lives, for the camp's connection and the world's. */
export const WORLD_HOST: string = import.meta.env['VITE_SPACETIMEDB_URI'] ?? globalThis.location?.origin ?? '';
export const WORLD_DATABASE: string = import.meta.env['VITE_SPACETIMEDB_DATABASE'] ?? 'orchard-cellar-world';
/** A local preview profile keeps its own anonymous sign-in under this key. */
export function worldTokenKey(host: string, database: string, slot: string): string {
  return `orchard:world:${host}:${database}:${slot}:token`;
}
