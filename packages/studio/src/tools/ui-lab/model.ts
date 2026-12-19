import { loadUiLab } from '@orchard/ui/studio';

export const UI_LAB_TOOL_REGISTRATION = Object.freeze({
  id: 'ui-lab', label: 'UI Lab', mode: 'author' as const, icon: 'editor.ui',
  routes: Object.freeze(['/author/ui-lab'] as const),
  docks: Object.freeze(['tool_registry', 'inspector', 'validation'] as const),
  commands: Object.freeze([{ id: 'ui.scale', label: 'Change UI scale' }] as const),
});

export async function createUiLabSnapshot() {
  const { UI_LAB_SPECIMENS } = await loadUiLab();
  return { specimens: UI_LAB_SPECIMENS };
}
