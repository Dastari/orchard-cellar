import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { LoadedAsset } from '@orchard/ui';
import { artSlot, setLazyArtLoaderForTests } from './lazy-art.js';
import { drawCart, drawCartLantern, drawShafts, type ShownCart } from './horse-cart-view.js';

interface Sprite { readonly size: [number, number]; readonly anchor: [number, number]; readonly frames: Record<string, unknown[]>; readonly frameKinds?: Record<string, string> }
/** As the build of the art packs it: a single picture is a state, wheels are variants, and only what moves by itself is an animation. */
async function packed(name: string): Promise<LoadedAsset> {
  const { size: [width, height], anchor, frames, frameKinds } = JSON.parse(readFileSync(new URL(`../../assets/props/${name}.sprite.json`, import.meta.url), 'utf8')) as Sprite;
  const groups = { animation: {}, variant: {}, state: {} } as Record<string, Record<string, unknown>>;
  let x = 0;
  for (const [group, pictures] of Object.entries(frames)) {
    const kind = frameKinds?.[group] ?? (pictures.length === 1 ? 'state' : 'animation'), all = pictures.map(() => ({ x: x++ * width, y: 0, width, height, durationTicks: 0, group }));
    groups[kind]![group] = kind === 'state' ? all[0] : all;
  }
  return { assetId: 1, name, image: { width: x * width, height, name }, anchor, collision: [], tags: [], atlasRevision: 1, metadata: { image: '', animations: groups.animation, animationMeta: {}, variants: groups.variant, states: groups.state } } as unknown as LoadedAsset;
}
const place = { cameraX: 0, cameraY: 0, zoom: 1 };
const cart = (more: Partial<ShownCart>): ShownCart => ({ id: '1', kind: 'dray', x: 100, y: 100, heading: 0, rolled: 0, loadKind: '', loadLevel: 0, built: 'whole', stands: true, ...more });
/** The names of the pictures drawn, in their order. */
async function drawn(names: readonly string[], draw: (context: CanvasRenderingContext2D) => void): Promise<string[]> {
  setLazyArtLoaderForTests(packed);
  try {
    const found: string[] = [], slots = await Promise.all(names.map(name => artSlot(name).load()));
    const context = { save() {}, restore() {}, translate() {}, scale() {}, setTransform() {}, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }), globalAlpha: 1, filter: 'none',
      drawImage(image: { name: string }, x: number, y: number) {
        const { animations, variants, states } = slots.find(slot => slot.name === image.name)!.metadata;
        found.push([...Object.values(animations), ...Object.values(variants ?? {}), ...Object.values(states ?? {}).map(state => [state])].flat().map(frame => frame as unknown as { x: number; y: number; group: string }).find(frame => frame.x === x && frame.y === y)!.group);
      } } as unknown as CanvasRenderingContext2D;
    draw(context);
    return found;
  } finally { setLazyArtLoaderForTests(null); }
}

it('draws a cart from the art as it is packed: the site, the wheels, the body and all of it', async () => {
  const names = ['vehicle_cart_dray', 'vehicle_cart_site', 'vehicle_cart_dray_crops'], shown = (more: Partial<ShownCart>) => drawn(names, context => drawCart(context, cart(more), place));
  expect(await shown({ built: 'site' })).toEqual(['base']);
  expect(await shown({ built: 'wheels' })).toEqual(['wheels_behind_side', 'wheels_before_side']);
  expect((await shown({})).sort()).toEqual(['side', 'stand_side', 'wheels_before_side', 'wheels_behind_side']);
  expect(await shown({ stands: false })).toEqual(['wheels_behind_side', 'side', 'wheels_before_side']);
  expect(await shown({ stands: false, loadKind: 'crops', loadLevel: 2 })).toEqual(['wheels_behind_side', 'side_half', 'wheels_before_side']);
  expect(await shown({ stands: false, heading: 90 })).toEqual(['wheels_behind_up', 'up']);
});
it('draws the shafts and the lantern', async () => {
  expect(await drawn(['vehicle_cart_shafts'], context => { drawShafts(context, 'behind', { x: 50, y: 50, facing: 'right' }, false, place); drawShafts(context, 'before', { x: 50, y: 50, facing: 'right' }, true, place); })).toEqual(['behind_side', 'hand_before_side']);
  expect(await drawn(['vehicle_cart_pedlar'], context => drawCartLantern(context, cart({ kind: 'pedlar' }), place))).toEqual(['lamp_side']);
});
