export interface LandProof {
  readonly names: readonly string[];
  readonly holes: number;
  readonly wrong: number;
  readonly straight: number;
  readonly off: number;
  readonly shares: number;
  readonly hoods: readonly number[];
}

export const PAIRS: readonly (readonly string[])[];
export const TRIPLES: readonly (readonly string[])[];
export function proof(names: readonly string[], seed: number): LandProof;
