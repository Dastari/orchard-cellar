// Ledger and farm records cross the world storage boundary as JSON. The
// SpacetimeDB JS runtime does not require browser structuredClone support.
export function snapshot<T>(record: T): T {
  return JSON.parse(JSON.stringify(record)) as T;
}
