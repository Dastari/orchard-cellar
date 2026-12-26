/**
 * Styles of the mage tower's set (wiki: Roadmap/Mage Tower). A style is a property of the drawing: one colour map in
 * `engine/art-styles.ts`, no second picture. `tower` is the set as drawn; `grave` has green light, `frost` blue.
 * `country` gives the pieces of the old house (`old_*`) their pale colours and leaves everything else as drawn;
 * `castle` gives them grey stone, brown oak, red and blue cloth and gilt.
 */
export const ART_STYLES = ['tower', 'grave', 'frost', 'country', 'castle'] as const;
export type ArtStyle = typeof ART_STYLES[number];
export const isArtStyle = (value: unknown): value is ArtStyle => (ART_STYLES as readonly unknown[]).includes(value);
