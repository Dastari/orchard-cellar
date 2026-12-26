import { expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { localWardrobe } from './testing.js';
import { actorPose, carriedLook, figureLayers, quietSheets, wornItemLook, type WardrobeLook } from './index.js';
import { QUIET_FRAMES } from './quiet-moves.js';

const art = await localWardrobe(256 * 1024 * 1024), wardrobe = art.wardrobe!, MOVES = Object.entries(QUIET_FRAMES), FACES = ['down', 'right', 'up'] as const;
const look = (weapon?: string, ...worn: string[]): WardrobeLook => ({ skin: 'tan', hair: null, beard: null, shirt: wardrobe.starters.shirt[0]!, pants: wardrobe.starters.pants[0]!, shoes: wardrobe.starters.shoes[0]!,
  worn: Object.fromEntries(worn.map(kind => wornItemLook(kind)!)), ...(weapon === undefined ? {} : { held: carriedLook(weapon)! }) }) as unknown as WardrobeLook;

it('has every step of every quiet move for the body and for everything players wear on it', () => {
  const missing: string[] = [], check = (sheet: string, who: string): void => {
    const drawn = wardrobe.sheets.get(`${sheet}_quiet`)?.groups;
    for (const [move, count] of MOVES) for (const face of FACES) if (drawn?.get(`quiet_${move}_${face}`)?.[1] !== count) missing.push(`${who} ${move} ${face}`);
  };
  for (const sheet of ['base', 'hands', ...wardrobe.starters.shirt.map(name => `start_shirt_${name}`)]) check(sheet, sheet);
  for (const { id, equip } of bootstrapContentRegistry().items.values()) {
    if (equip?.slot !== 'body' && equip?.slot !== 'hands') continue;
    const piece = wornItemLook(id.slice('item:'.length)); if (piece !== undefined) check(wardrobe.pieces[piece[1].piece]!.sheet, id);
  }
  expect(missing).toEqual([]);
});
it('shows the small tool of the move, and keeps weapon and shield on the back', () => {
  const armed = look('broadsword', 'hearth_rare_shield');
  for (const face of FACES) {
    const pose = actorPose(armed, { facing: face, moving: false, frame: 0, low: true, action: { kind: 'quiet_pipe', frame: 2 } }, wardrobe), layers = figureLayers(armed, pose.group, pose.index, wardrobe, () => true)!;
    expect(pose).toMatchObject({ group: `quiet_pipe_${face}`, index: 2, stride: { group: `crouch_${face}`, bob: 3 } });
    expect(layers.filter(({ part }) => part === 'held').map(({ sheet }) => sheet).sort()).toEqual([wardrobe.held[carriedLook('broadsword')!.design!]!.sheet, 'quiet_sparks', 'quiet_things'].sort());
    expect(layers.some(({ part }) => part === 'shield')).toBe(true); expect(layers.find(({ part }) => part === 'shirt')!.sheet).toMatch(/_quiet$/);
  }
  // A lantern is put away while both hands are at work.
  expect(figureLayers(look('lantern'), 'quiet_pick_right', 0, wardrobe, () => true)!.filter(({ part }) => part === 'held').map(({ sheet }) => sheet)).toEqual(['quiet_things', 'quiet_sparks']);
});
it('walks backwards while dragging somebody, and stands while nobody moves', () => {
  const drag = (moving: boolean, frame: number) => actorPose(look(), { facing: 'right', moving, frame, action: { kind: 'quiet_drag', frame: 0 } }, wardrobe).stride;
  expect([0, 1, 5].map(frame => drag(true, frame))).toMatchObject([5, 4, 0].map(index => ({ group: 'sneak_right', index }))); expect(drag(false, 3)).toMatchObject({ group: 'crouch_right', index: 0 });
});
it('fetches these pictures only for whoever does such a thing', () => {
  const sheets = quietSheets(look('broadsword'), wardrobe); expect(sheets).toContain('base_quiet'); expect(sheets).toContain('quiet_things'); expect(sheets.every(sheet => sheet.includes('quiet'))).toBe(true);
});
