/** Name and English name; the third says what it is for or where it belongs. */
export type Named = readonly [name: string, english: string, where?: string];
/** Name, English name, how much of it, and where it belongs. */
export type Counted = readonly [name: string, english: string, often: number, where?: string];

/** One land: what a brush of that name lays down. The first of a list is what it takes by itself. */
export interface LandRow {
  readonly name: string;
  /** Rough share of open land each ground takes by itself; 0 = laid by hand, or by a rule. */
  readonly grounds: readonly Counted[];
  /** Ground that comes by itself beside a water; `any` stands for all waters not named. */
  readonly bank: Readonly<Record<string, string>>;
  readonly paths: readonly Named[];
  readonly waters: readonly Named[];
  readonly rocks: readonly string[];
  readonly woods: readonly string[];
  /** Single trees at the loose edge, and the share of each. */
  readonly trees: readonly (readonly [name: string, share: number])[];
  /** Things that stand and block, and things that never do: how many on 100 open tiles. */
  readonly plants: readonly Counted[];
  readonly small: readonly Counted[];
  /** Grounds that run ahead where the land thins out into another, the thinnest first. */
  readonly first: readonly string[];
  /** The land whose paths it takes when it has none of its own. */
  readonly looks?: string;
  readonly sets?: Readonly<Record<string, string>>;
  /** Width of its belt where a map does not say, else `USUAL_BELT`. */
  readonly belt?: number;
  /** The owner has not said yes to this land yet: not for a map that players see. */
  readonly draft?: true;
  /** Its page in the wiki. */
  readonly page: string;
}

export const TABLE: Readonly<Record<string, LandRow>>;
export const LAND_NAMES: readonly string[];
/** A water that makes its own bank, whatever land it runs through. */
export const OWN_BANK: Readonly<Record<string, string>>;
