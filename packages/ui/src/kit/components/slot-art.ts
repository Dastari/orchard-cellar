import type { ContentRegistry, ItemPolicyResolver, ItemStack } from '@orchard/sim';
import { itemDefinition, itemPolicyResolver } from '@orchard/sim/item-containers';
import type { LoadedAsset } from '../../assets.js';
import { selectAtlasFrame, type AtlasFrame } from '../../sprite.js';

/** Item art as surfaces hand it to a slot. Surfaces pass item art and item ids to `uiSlot` and never draw it:
 * the artwork map lives in a module-private table, so a `UiSlotArt` can be passed on but not painted.
 * Only the slot module (`inventory.ts`) resolves it to pixels, through `resolveUiSlotIcon`. */
export interface UiSlotArt { readonly kind: 'ui-slot-art' }

export type UiSlotArtwork = Readonly<Record<string, LoadedAsset>>;

export interface UiSlotArtOptions {
  /** Item art keyed by item kind, or a getter for art that loads or changes at runtime. */
  readonly artwork?: UiSlotArtwork | (() => UiSlotArtwork | undefined);
  /** Overrides the item definition's icon animation (for example Studio or live content icons). */
  readonly iconAnimation?: (item: ItemStack) => string;
  /** The live content registry: wear bars and slot rules then follow published or Studio content.
   * Omitted, slots fall back to the bootstrap registry, as they do today. */
  readonly contentRegistry?: () => ContentRegistry | undefined;
}

interface UiSlotArtSource {
  readonly artwork: () => UiSlotArtwork | undefined;
  readonly iconAnimation?: (item: ItemStack) => string;
  readonly contentRegistry?: () => ContentRegistry | undefined;
}

/** Lies over what cannot be used here, or is not what the player looks for. */
export const UI_SLOT_DUSK = 'rgba(43, 25, 29, 0.66)';

const sources = new WeakMap<UiSlotArt, UiSlotArtSource>();

/** Wraps item art for slots. See `UiSlotArt`. */
export function uiSlotArt(options: UiSlotArtOptions = {}): UiSlotArt {
  const art: UiSlotArt = Object.freeze({ kind: 'ui-slot-art' });
  const artwork = options.artwork;
  sources.set(art, {
    artwork: typeof artwork === 'function' ? artwork : () => artwork,
    ...(options.iconAnimation ? { iconAnimation: options.iconAnimation } : {}),
    ...(options.contentRegistry ? { contentRegistry: options.contentRegistry } : {}),
  });
  return art;
}

/** Item art that is fetched when a slot first shows it. `art` answers undefined until the asset has arrived.
 * With a live registry (Studio), items take the picture they have there. */
export function uiSlotArtByNeed(art: (name: string) => LoadedAsset | undefined, contentRegistry?: () => ContentRegistry | undefined): UiSlotArt {
  const live = (kind: string) => contentRegistry?.()?.items.get(`item:${kind}`)?.icon;
  return uiSlotArt({ artwork: new Proxy<Record<string, LoadedAsset>>({}, {
    get: (_, kind) => typeof kind === 'string' ? art(live(kind)?.asset ?? itemDefinition(kind)?.iconKey ?? kind) : undefined,
  }), ...(contentRegistry ? { contentRegistry, iconAnimation: (item: ItemStack) => live(item.itemKind)?.animation ?? itemDefinition(item.itemKind)?.iconAnimation ?? 'base' } : {}) });
}

/** The picture of the item an effect comes from, for its place in the status row: a wine and its effect share a name. */
export function uiEffectItemArt(artwork: UiSlotArtwork | undefined, effectKind: string): LoadedAsset | undefined {
  return artwork?.[effectKind];
}

/** Icon frame for an item asset: its declared animation, then the idle or closed pose. */
export function uiItemFrame(asset: LoadedAsset, animation?: string): AtlasFrame | null {
  return selectAtlasFrame(asset.metadata, animation ?? 'base', 0) ?? selectAtlasFrame(asset.metadata, 'base', 0)
    ?? selectAtlasFrame(asset.metadata, 'idle', 0) ?? selectAtlasFrame(asset.metadata, 'closed', 0);
}

/** Slot module only (the boundary test forbids it elsewhere): the image and frame to paint for a stack. */
export function resolveUiSlotIcon(art: UiSlotArt, item: Pick<ItemStack, 'itemKind'> & Partial<ItemStack>):
  { readonly image: CanvasImageSource; readonly source: AtlasFrame } | null {
  const entry = sources.get(art), asset = entry?.artwork()?.[item.itemKind];
  if (!entry || !asset) return null;
  const source = uiItemFrame(asset, entry.iconAnimation?.(item as ItemStack) ?? itemDefinition(item.itemKind)?.iconAnimation);
  return source ? { image: asset.image, source } : null;
}

/** The content registry the art was bound to, for wear bars. */
export function uiSlotArtRegistry(art: UiSlotArt | undefined): ContentRegistry | undefined {
  return art === undefined ? undefined : sources.get(art)?.contentRegistry?.();
}

/** The item policy slot rules are checked with: the live registry's, or undefined when the art has none. Slots
 * without a registry skip their own rule narrowing and keep the controller's verdict, rather than checking live
 * rules against bootstrap content (wiki Roadmap/Item Slot Component, S1). */
export function uiSlotArtPolicy(art: UiSlotArt | undefined): ItemPolicyResolver | undefined {
  const registry = uiSlotArtRegistry(art);
  if (!registry) return undefined;
  // One policy per content registry, shared by every slot, so drop checks allocate nothing per paint.
  let policy = policies.get(registry); if (!policy) { policy = itemPolicyResolver(registry); policies.set(registry, policy); }
  return policy;
}
const policies = new WeakMap<ContentRegistry, ItemPolicyResolver>();
