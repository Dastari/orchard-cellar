/**
 * Editor entry: the reviewed UI kit surface and nothing else (wiki: Decisions/61-Enforced UI-Kit Gate).
 *
 * Studio composes screens from `ui` factories. Kit types are exported as
 * types only, so `UiElement` can be named but not constructed here. Engine
 * painters (`draw*`), hand layout (`layoutUi*`) and the retired Studio shell
 * models are not reachable through this entry. When Studio needs something the
 * kit lacks, add it to the kit with a UI Lab specimen instead of widening this
 * list. The ESLint `orchard-ui-kit/*` rules enforce the same boundary in source.
 */
export type * from './kit/index.js';
export { ui } from './kit/components/index.js';
export { UI_STUDIO_CHOICE, UI_STUDIO_JOBS, UI_STUDIO_SCENE_HEAD, UI_STUDIO_SCENE_ROW, UI_STUDIO_SHELF, UI_STUDIO_TOP, UI_STUDIO_GLYPHS } from './kit/components/studio/index.js';
export { uiSlotArtByNeed } from './kit/components/slot-art.js';
export { uiFixed, uiOffset } from './kit/layout/box.js';
export { UiRoot } from './kit/runtime/root.js';
export { UiTextBridge } from './kit/runtime/text-bridge.js';
export { UI_ICON_CATALOG } from './kit/skin/icon-catalog.js';
export { loadUiKitArt } from './kit/components/art.js';
export { createUiFrameDesignerModel } from './kit/runtime/frame-designer.js';
export { inspectUiElements } from './kit/runtime/element.js';
export { scrollUiElement } from './kit/layout/scroll.js';

// Keep the specimen registry and its example scenes out of every other tool.
export function loadUiLab() {
  return import('./kit/lab/studio.js');
}

// Content loaders for spatial viewports and sprite previews.
export {
  loadGeneratedAsset, loadGeneratedAssetCatalog, loadGeneratedAssetRegistry,
  type LoadedAsset, type GeneratedAssetCatalog, type BuiltAssetRecord,
} from './assets.js';
export { selectAtlasFrame, type AtlasFrame } from './sprite.js';
export { CanvasTextEditor } from './kit/runtime/text-editor.js';
export type { UiPoint, UiRect } from './geometry.js';
/** World content for a viewport: the line of a private area, the same one that players see. */
export { paintPrivateLine } from './kit/components/private-sign.js';
export { uiIconFileName, type UiIconName, type UiIconAsset } from './skin.js';

// Studio tokens, tool icon choices and the map viewport's spatial art.
export { STUDIO_SKIN_TOKENS } from './studio/skin.js';
export { studioToolIcon, STUDIO_TOOL_ICON_IDS, type StudioToolIconId } from './studio/tool-icons.js';
export * from './studio/spatial-art.js';

// Explicit F1 public API; retained when the Studio kit gate narrows this barrel.
export { uiSchemaForm, uiArrayEditor, UiSchemaFormState, type UiSchemaFormOptions } from './kit/components/schema-form.js';
export { uiReferencePicker, uiUsedBy, type UiContentReference, type UiReferencePickerOptions } from './kit/components/reference-picker.js';

export { measurePixelText } from './pixel-ui.js';
