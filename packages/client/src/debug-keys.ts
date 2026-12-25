export type DebugKey = 'panel' | 'collision' | 'entities';

/** The keys for looking under the picture. G and H work only while the F3 panel, which names them, is open: anybody who
 * types in the game hits them by chance, and a world without a single house, tree or person looks broken (BUG-254). */
export function debugKey(code: string, repeat: boolean, panelOpen: boolean): DebugKey | null {
  if (repeat) return null;
  if (code === 'F3') return 'panel';
  if (!panelOpen) return null;
  return code === 'KeyG' ? 'collision' : code === 'KeyH' ? 'entities' : null;
}
