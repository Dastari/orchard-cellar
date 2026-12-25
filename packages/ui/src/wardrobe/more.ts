/**
 * Wardrobe pieces that come in files of their own: `packages/assets/wardrobe/more/<name>.json`, pictures beside it in
 * `more/native` and `more/detail`. Each file has its own small tables of frame lists and cell maps; here they are joined
 * to the big catalogue, so two people can add clothes without writing the same file.
 */
export interface WardrobeSheetRecord { readonly layout: number; readonly map: number; readonly cells: number; readonly size: number }
export interface WardrobePart {
  readonly pieces?: Readonly<Record<string, object>>;
  readonly held?: Readonly<Record<string, object>>;
  readonly layouts: readonly (readonly string[])[];
  readonly maps: readonly string[];
  readonly sheets: Readonly<Record<string, WardrobeSheetRecord>>;
}
/** The folder of a sheet below `packages/assets/wardrobe`: '' for the big catalogue, 'more/' for the added files. */
export interface JoinedWardrobe<T> { readonly catalogue: T; readonly folders: Readonly<Record<string, string>> }

export function joinWardrobe<T extends WardrobePart>(base: T, parts: readonly WardrobePart[]): JoinedWardrobe<T> {
  const pieces: Record<string, object> = { ...base.pieces }, held: Record<string, object> = { ...base.held }, sheets: Record<string, WardrobeSheetRecord> = { ...base.sheets };
  const layouts = [...base.layouts], maps = [...base.maps], folders: Record<string, string> = Object.fromEntries(Object.keys(sheets).map(name => [name, '']));
  const add = <V>(to: Record<string, V>, name: string, value: V): void => { if (Object.hasOwn(to, name)) throw new Error(`Two wardrobe files have ${name}`); to[name] = value; };
  for (const part of parts) {
    const firstLayout = layouts.length, firstMap = maps.length; layouts.push(...part.layouts); maps.push(...part.maps);
    for (const [name, piece] of Object.entries(part.pieces ?? {})) add(pieces, name, piece);
    for (const [name, design] of Object.entries(part.held ?? {})) add(held, name, design);
    for (const [name, sheet] of Object.entries(part.sheets)) { add(sheets, name, { ...sheet, layout: sheet.layout + firstLayout, map: sheet.map + firstMap }); folders[name] = 'more/'; }
  }
  return { catalogue: { ...base, pieces, held, layouts, maps, sheets }, folders };
}
