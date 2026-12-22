import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Captured from the X3/X4 pre-move snapshots. Module specifiers are normalized
 * because package extraction changes their spelling without changing runtime
 * logic. Keep this list scoped to the sources which existed in those snapshots;
 * later feature files are intentionally outside the Phase 0 equivalence proof.
 */
const PHASE_ZERO_SOURCES = `
engine/animated-terrain.ts
engine/camera.ts
engine/collision.ts
engine/cute-fantasy-actor-catalog.generated.ts
engine/cute-fantasy-actor-library.ts
engine/display.ts
engine/editor-terrain.ts
engine/farmland.ts
engine/fishing-line.ts
engine/ground-cache.ts
engine/light-flood.ts
engine/light-occlusion.ts
engine/light-sources.ts
engine/lighting.ts
engine/live-map-runtime.ts
engine/loading-screen.ts
engine/metrics.ts
engine/overworld-art.ts
engine/particles.ts
engine/player-rig-assets.ts
engine/raised-terrain-depth.ts
engine/render-benchmark-scenarios.ts
engine/render-benchmark.ts
engine/renderer.ts
engine/stone-palette.ts
engine/terrain-cutaway.ts
engine/terrain-inspector.ts
engine/terrain.ts
engine/tilemap.ts
engine/weather-effects.ts
ui/assets.ts
ui/bounded-stepper.ts
ui/button.ts
ui/canvas-text-input.ts
ui/character-name-prompt.ts
ui/character-screen.ts
ui/chat-command.ts
ui/chat-overlay.ts
ui/compositions.ts
ui/container-binding.ts
ui/currency-display.ts
ui/design-system/book.ts
ui/design-system/fantasy-controls.ts
ui/design-system/frame.ts
ui/design-system/game-markdown.ts
ui/design-system/index.ts
ui/design-system/inventory.ts
ui/design-system/layout.ts
ui/design-system/rich-text.ts
ui/dom-panel-skin.ts
ui/drag-context.ts
ui/gateway-frame.ts
ui/geometry.ts
ui/help-book.ts
ui/homestead-build-palette.ts
ui/index.ts
ui/input-router.ts
ui/item-slot.ts
ui/layout.ts
ui/nine-slice.ts
ui/npc-interaction-ui.ts
ui/orchard-backdrop.ts
ui/overworld-ui.ts
ui/pixel-ui.ts
ui/player-resource-frame.ts
ui/progress-bar.ts
ui/progression-tabs.ts
ui/quest-log.ts
ui/quest-tracker.ts
ui/recipe-book.ts
ui/ribbon.ts
ui/roguelike-ui.ts
ui/scrollbar.ts
ui/selector.ts
ui/skill-point-notice.ts
ui/skill-tree-ui.ts
ui/skin.ts
ui/slider.ts
ui/speech-bubble.ts
ui/sprite.ts
ui/statistics-screen.ts
ui/storage-frame.ts
ui/toggle.ts
ui/touch-controls.ts
ui/trade-ui.ts
ui/ui-lab-catalog.ts
ui/widget.ts
`.trim().split('\n');

const STRUCTURAL_SEAMS = new Set([
  'engine/collision.ts',
  'engine/live-map-runtime.ts',
  'ui/index.ts',
  'ui/overworld-ui.ts',
  'ui/trade-ui.ts',
]);

const PRE_EXTRACTION_STRUCTURAL_SEAM_DIGEST = '78799177788c0b958e490dddfaaaa2fcc2ed5cdae125305de0f86cd1d95a1c05';
// Re-reviewed after the authoring-suite runtime registry, shared Studio UI,
// generic portable-light lit-state rendering, authored frame-action dispatch,
// registry-fed farming/recipe skill availability, private process-job frame projection,
// crafting composition slot/hit-bound alignment, fixed game window sizing,
// blocking-update native cursor/input ownership, and immediate service-worker
// modal readiness and viewport synchronization independent of world readiness
// explicitly prepared terrain collision reused by the game instance,
// and retained mobile-control placement settings
// landed across these package seams. This remains a source-shape tripwire: any later change must be
// reviewed and deliberately re-captured here.
// Render-recovery (plan 59) preflight pins the supplied 0.5.7 baseline, including seasonal lighting's
// shared frame-source export and complete Basic/Classic/Dynamic Video selector.
// All five seams are unchanged from the preserved pre-implementation snapshot;
// import-direction and ownership assertions below remain independent gates.
// Plan 59 P0 adds the required touch-accessible Render-panel capture action.
// Plan 59 P1 adds the persisted World scale control in the same Video panel.
// Plan 59 P3 deletes the filtered-frame export and keeps only shared frame metadata.
// Plan 59 P6 shares the outer painter state pair with authored-map sprites.
// Plan 59 P7 adds the presentation cap and ordered HUD caches.
// Plan 59 P8 adds the experimental backend control and fallback footer.
// Hearth Harbour and Embers adds reviewed equipment/reward/ferry UI and explicit private stash
// slot bindings. Native fixtures and interaction tests accompany this re-capture.
// Includes the subsequent reviewed residence architecture/seating controls and
// protected-boundary ribbon. Source/art review: wiki History/Hearth Harbour and Embers.
// Phase 6 resolves visible authored effects from the subscribed registry and
// gives unknown effect slugs a neutral HUD icon rather than another effect's art.
// Live inventory slots also reject retained artwork for missing or retired
// definitions before selecting an authored animation frame.
// Chest controls restore sort/search within shared authored frames, retaining
// physical slot custody. Review: wiki Content/Objects & Machines (chests); interaction
// and browser-canvas checks accompany this re-capture.
// Gameplay 0.8.1 keeps tool labels to one line and delays bounded equipment
// details above the hotbar. Review: wiki History/Releases 0.7-0.8; tooltip layout,
// dwell, and real item-label regressions accompany this re-capture.
// Mobile build access adds the reviewed hammer HUD callback and overlay hit priority.
// Review and controls: wiki Systems/Cellar & Processing; touch routing tests accompany this update.
// Kenmi icon refresh shares Build/Crafting button chrome and preserves purse inventory.
// Review: wiki Art/Icons; HUD interaction tests cover the change.
// Studio integration shares the player-rig asset contract through the game-safe
// UI barrel; the workbench stays behind @orchard/ui/studio and the client build guard.
// Delve keepsake review: wiki Decisions/ADR-003 Delve Completion Keepsake. Against main 2aee1799 / Orchard b8870362,
// all five seams differ only in the admission label announcing the first-win
// home recipe; package ownership and acyclic-import gates remain unchanged.
// Willowharbour binds native streetlamps to the authored lighting definition.
// Review: wiki History/Willowharbour Town Passes; fixture-light tests cover this seam.

// Combined review: wiki History/Gameplay Loop Stack (branch integration); retain all three approved seam edits.
// Live editor review: shared authored-object adjacency retains original-art fallback
// and complete-document topology. See wiki World/Tiles & Rules.
// Connected town lamps resolve one authoritative state and skip static duplicates.
// Review: wiki History/Willowharbour Town Passes.
// Empty hotbar sentinels no longer render missing-art icons; collision now uses
// shared authored footprint cells. Review: wiki Systems/Crafting (workbench, world interactions).
// Smart object state resolves growth/appearance through the shared renderer.
// Review: wiki Studio/Map Editor (Smart and Exact modes); parser, delta and visual regressions.
// Retain the separately reviewed Update Ready button inset of 21px.
// D6 review: wiki World/Traversal; additive shared media channels,
// actor-specific prediction/projectiles and independent solid geometry. Shadow preserves legacy.
// Object runtime review: wiki Content/Objects & Machines; map appearance bindings
// replace asset light lists and prefix shadows; canvas transform/depth tests pass.
// Combined runtime review: wiki History/Release 2026-09-23; retain both D6 channels and object appearance.
// Docs retirement (2026-09-24) re-captures one comment in ui/overworld-ui.ts that now cites the wiki
// page Systems/Lighting & Seasons instead of retired doc 27; no code changed.
// BUG-017 (PR104): reviewed OverworldUi touch arbitration resolves vertical
// scrolling before pickup and locks horizontal drag ownership. Actual-host
// regressions pass; the other four seams and all import-direction gates are unchanged.
// September24 inventory/storage adoption extracts the existing gesture authority
// into shared helpers and binds four retained compositions. Actual-host regressions
// cover cursor custody, restrictions, touch/focus and reconnect; other seams remain unchanged.
// Trade adoption retires the old drawing/native input paths; two-identity reducer,
// revision, money and reconnect tests cover the replacement wrapper.
// Processor adoption extends only reviewed frame routes and forwards authoritative
// process progress; actual frame/slot/timing/command regressions cover the seam.
// Reviewed quest/help host integration removes both legacy draw/input paths; actual host tests
// cover deep links, parent shortcuts, focus/resize, one command and cancelled touch custody.
// Reviewed system-menu command adapter and retirement of its production legacy dispatch.
// Reviewed shared character/statistics adapters, appearance rejection and legacy path retirement.
// Reviewed skills host: shared navigation, actual parent deep links and captured reconnect tails.
// Reviewed shared overlay lifecycle: synchronous PWA readiness, input priority and confirmation scope.
// Reviewed shared HUD projections, legacy hit-path retirement and foreground tracker ordering.
// Reviewed roster replacement removes legacy rendering, scroll/role hit paths together.
// Actual inventory coexistence, scoped management and touch-release regressions cover this seam.
// Reviewed feedback projection preserves dwell/notification authority and retires
// legacy production drawing and notice hits together; real-parent geometry and
// actual-source privacy/timing/scope regressions pass independently.
// BUG029 forwards actual touch placement and explicit compact-page keyboard ownership.
// Actual-parent runtime tests cover layout, one target command and Escape focus return.
// Game UI redesign: the retained inventory snapshot passes the paper-doll portrait painter (drawPlayerDoll);
// inventory-menus host and container-binding tests cover fitted windows and bindings.
// Recipe-book rows carry output, status and per-ingredient need/have; crafting-frame and host tests cover the book.
// Player book: character, skills and records navigate across all four chapters (UiGameBookChapter, now including quests)
// and the quest log's chapter tabs open them; character, skill, records, quest and reading host tests cover the tabs.
// Dialogue, merchant, merchant panels and trade render approved uiWindow compositions; the trade host no longer
// sizes its window (it centres and the window caps itself). NPC, merchant, seal-panel and trade host tests cover the seam.
// Review fixes: crafting recipes carry a visible reason (skill rank or station), the game menu opens the character
// book, and the client's dodge key reads the shared TOUCH_ACTION_KEY_CODES; crafting, menu and touch tests cover them.
// Static world S4e moves map-object drawing, lights and occluders out of engine/live-map-runtime.ts into
// engine/map-object-presentation.ts (plain object records, injected terrain sampler); live-map-runtime keeps
// document-based adapters with unchanged names. Parity and import-boundary tests cover the move; no behaviour change.
// BUG-037: ghostFillCraftingRecipe may return the authority's promise so a refused recipe placement
// rolls the selection back; crafting-frame and overworld-ui tests cover it.
// Static world S6a (PR #169) rewrites only the @orchard/sim value imports in ui/overworld-ui.ts: the same
// bindings now come from generator-free @orchard/sim/<module> subpaths (types stay on the barrel), which
// splits two import statements into several. No code changed; the other four seams are unchanged.
// Subpath identity (=== barrel exports) and generator-free boundary tests cover the rewrite.
// Static world S4d (PR #184) makes engine/collision.ts origin-aware for chunk windows and adds the chunk
// collision builder path; whole maps (no origin) behave as before. Chunk-collision parity and pinned
// whole-map collision digests cover it; the other four seams are unchanged.
// BUG-037 follow-up: a refused recipe placement falls back to the last authority-confirmed pattern (request
// sequence), and the legacy row click shares that path. Inventory-menus and overworld-ui tests cover it.
// Uint8Array flag planes (S4f follow-up) store engine/collision.ts's blocked planes as 0/1 bytes instead
// of boolean[] (cellar boundary, water, dock correction; built with cellFlagsWhere). The pinned whole-map collision digests cover
// it (the same bytes); the other four seams are unchanged.
// One item-slot look: ui/overworld-ui.ts passes icon-only painters (drawItemIcon) to the HUD hotbar and
// character equipment; the kit slot draws count, wear bar and hotkey; the inventory tooltip sits above the hovered
// slot (owner item 7). Slot, character, HUD and feedback tests cover it.
// PR #188 review: ui/overworld-ui.ts hangs the hovered slot's details below it when they don't fit above, and passes
// the live content registry to the HUD hotbar, character equipment and inventory menus for wear bars. Feedback,
// character and HUD tests (short viewports, a Studio-only item) cover it; the other four seams are unchanged.
// BUG-037 review: closing the crafting window or clicking away retires in-flight recipe placements, so a
// late success can't restore a dismissed ghost; overworld-ui tests cover it.
// Integration #188 + #189 + #190: the digest covers both overworld-ui.ts changes together.
// Slot position B (owner 2026-09-26, wiki Roadmap/Item Slot Component): ui/overworld-ui.ts moves its legacy slot
// icon well, stack count and wear bar up 1px with the kit slot (icon 6 down, count 15 and wear 8 above the foot).
// Overworld-ui tests pin the three offsets; the other four seams are unchanged.
// Item slot S2 (wiki Roadmap/Item Slot Component): ui/overworld-ui.ts hands its inventory gesture state machine
// (pickup threshold, click, spread, Shift quick move, double-click, drop and return) to the kit's UiSlotGestures and
// keeps only the reducer callbacks and predictions; its slots take the authority's rules (BUG-050: equipment rules on
// equipment, none on other self panes) and the window footer shows the selected hotbar slot. The existing
// inventory-menus, overworld-ui and lab tests pin the gestures unchanged; the other four seams are unchanged.
// Item slot S3 (wiki Roadmap/Item Slot Component): ui/overworld-ui.ts deletes its held-stack and spread-corner painters
// (drawDraggedItem, drawQuickCraftTargets); the kit's uiHeldStack is composited in their place, legacy windows mark
// their own spread targets, and a drop the server refuses flashes its slot. held-stack, inventory-menus-held-stack,
// overworld-ui and ui-layer-order tests cover it; the other four seams are unchanged.
// S3 review (#226): ui/overworld-ui.ts keeps its retained slot set and a by-ref index per model, layout and window
// instead of rebuilding them per lookup, and drops late refusals from a closed window; ui/item-slot.ts keeps its
// one-slot rule container instead of allocating one per check. inventory-menus-held-stack (frame and rule parity),
// item-slot and overworld-ui tests cover it; the other four seams are unchanged.
// BUG-063 (#248): ui/overworld-ui.ts runs each retained view's sync, focus and paint through `contained`, so a view
// that throws (the owner's duplicate UI id) is reported once and skipped instead of aborting the frame and every key.
// overworld-ui-character and game-host runtime tests cover it; the other four seams are unchanged.
// BUG-066: ui/overworld-ui.ts's `contained` rethrows under the kit failure policy's `throw` (development, the lab
// and tests) and contains only in production builds; overworld-ui-character tests cover both; other seams unchanged.
// BUG-066 review: ui/overworld-ui.ts records contained view failures in a capped UiFailureLog and reports them
// through reportUiFailure (console and the client's error telemetry); failure-policy tests cover it.
// BUG-067: ui/overworld-ui.ts adopts the hearth stash frame into the retained kit inventory (the shared player
// inventory pane) and aliases its entity pane to 'stash'; inventory-menus and the player-inventory boundary test cover it.
// Item slot S9 (BUG-067 part 4): ui/overworld-ui.ts owns its retained kit inventory from construction and no longer
// draws the player's inventory itself (drawInventory, drawCrafting, drawChest, the station windows and chestPaneSlots
// are gone); overworld-ui, content-frame-overworld and the player-inventory boundary tests cover it.
// BUG-067 part 4: every entity-surface frame is the kit's; the host content-frame item path is deleted
// Uncapped Storage step 2 (wiki Roadmap/Uncapped Storage): ui/overworld-ui.ts looks its host slots up by container and
// index (ItemSlotTable) instead of fixed-length arrays; ui/index.ts exports uiGamepadPagingKeys for the client's
// shoulder-button paging. item-slot, inventory-menus, overworld-ui and gamepad-paging tests cover it; the other three
// seams are unchanged.
// Uncapped Storage step 3 (wiki Roadmap/Uncapped Storage): ui/overworld-ui.ts resolves a retained pane bound to
// `entitySlots: all` over the open entity's container (openEntityCapacity) and hands that size to the kit menus.
// inventory-menus-held-stack (256-slot chest and stash) covers it; the other four seams are unchanged.
// Uncapped Storage step 4c (wiki Roadmap/Uncapped Storage): ui/overworld-ui.ts reads the player's items by container and
// index (OverworldUiInventorySlot is { container, index }, open chest/station/stash rows are { index }), resolves the Main
// Hand through MAIN_HAND_SELECTED_SLOT / isMainHandSelectedSlot, and hands the HUD its hotbar cells and main-hand stack;
// ui/index.ts exports player-cells and the one legacy-slot boundary (legacy-global-slots). overworld-ui, hud,
// hotbar-empty-slots, player-cells and the player-inventory boundary tests cover it; lab snapshot hashes are unchanged;
// the other three seams are unchanged.
// Uncapped Storage step 5 (wiki Roadmap/Uncapped Storage): ui/index.ts drops the legacy-slot boundary export
// (legacy-global-slots is deleted); the sim loadout and use_selected's equipmentIndex take container cells directly.
// player-cells, equipment-description and the player-inventory boundary tests cover it; the other four seams are unchanged.
// Uncapped Storage step 5 part 2 (raise the ceiling): ui/overworld-ui.ts drops BACKPACK_SLOT_COUNT. A retained pane bound
// to the backpack lists every cell the bag opens (modelBackpackCapacity, no 20 clamp), the legacy frame-less host grid
// is its own 20-rect layout constant, and a model without a projected capacity falls back to the shipped bag's authored
// capacity. inventory-menus-held-stack (a 1,000-slot bag) and overworld-ui tests cover it; lab snapshot hashes are
// unchanged; the other four seams are unchanged.
// Static world S6: engine/collision.ts takes the island generator's whole-map inputs by injection
// (collision-island.ts) and live-map-runtime re-exports the generator-free terrain sampler.
// Owner-requested Rewards menu removal (wiki Roadmap/Player Guide and Starter Discovery 2026-10-01):
// overworld-ui drops the obsolete menu control and fits the remaining actions; the four other seams are unchanged.
// Retained/legacy menu and Character tests cover the change; all five exact source guards remain enforced.
// Illustrated player guide: overworld-ui shares its existing lazy artwork through UiSlotArt; HelpBook renders uiSlot.
// Guide/host layout, icon and item-slot boundary tests cover that wiring; all five source and import guards remain enforced.
// Ship inventory changes only overworld-ui.ts. The inventory menu tests cover the cargo pane,
// transfers, sorting, vessel changes and dismounts. The other four sources are unchanged.
// PR #443 adjusts HUD spacing, text fitting, skill bounds and touch navigation in
// overworld-ui.ts and forwards viewport width in trade-ui.ts. Overworld, HUD and
// trade host tests cover these changes. The other three seams are unchanged.
// The mobile follow-up passes the touch flag to HelpBook.setBounds in overworld-ui.ts.
// Help tests exercise topic scrolling and rotation. The other four sources are unchanged.
// Reuse stable HUD frame geometry and announce the touch action in overworld-ui.ts.
// Layout invalidation and input-specific announcements are covered by overworld-ui.test.ts.
// The optional Field Map callback forwards the minimap action to the client.
// Hovered furniture adds a second tooltip line saying it goes inside a home (BUG-015).
// Detail art (wiki Decisions/ART-D1): overworld-ui.ts draws its two cropped images through drawArt and adds
// artDetailVersion to the HUD cache key. art-density and overworld-ui tests cover it; the other four seams are unchanged.
// Hearth letters (wiki Decisions/UI-D2): overworld-ui.ts measures its ribbon and purse text instead of counting
// letters. pixel-ui and overworld-ui tests cover it; the other four seams are unchanged.
// Normal-case wording (wiki Decisions/UI-D2): overworld-ui.ts writes its titles, tooltips and labels in sentence case
// through the shared sentenceCase helper. overworld-ui tests cover the wording; the other four seams are unchanged.
// Redrawn world art (wiki Decisions/ART-D1): ui/index.ts exports art-density.ts, which the engine's world pass asks for
// the denser copy of a page. world-art and world-detail tests cover it; the other four seams are unchanged.
// The character camp (wiki Decisions/UI-D2): overworld-ui.ts forwards the game menu's change-character action to
// the client. world-gate and camp tests cover it; the other four seams are unchanged.
// Blade Dancer (wiki Systems/Progression & Skills): overworld-ui.ts shows the skill's own icon for its blade_rhythm effect.
// combat-skills tests cover the effect; the other four seams are unchanged.
// Station fuel (wiki Roadmap/Interface and Character Camp): the overworld-ui.ts model gains the optional
// activeStationFire view for the machine windows. No drawing changes; the other four seams are unchanged.
// Spells on the hotbar (wiki Roadmap/Magic Tree): overworld-ui.ts shows learned spells in hotbar slots through the
// shared slot gestures, and ui/index.ts exports spell-bar.ts. spell-bar tests cover it; the other three are unchanged.
// Collision audit: engine/collision.ts and engine/live-map-runtime.ts take their boxes from the shared foot areas
// (sim object-bounds). object-bounds, collision and live-map-runtime tests cover it; the three ui seams are unchanged.
const STRUCTURAL_SEAM_DIGEST = '9fa98deedf5d55351d57721de78d214df3f673f43e130c8f0a307ac1a17834c3';
// Shared authored timing pane: optional projection model and game-safe kit bridge exports.
// Review: wiki Systems/Weather & Time (timing clock domains); frame, settlement and bundle tests cover the seam.

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function normalizedSource(source: string): string {
  return source
    .replaceAll('\r\n', '\n')
    .replace(/(from\s+|import\s*\()(['"])[^'"]+\2/g, '$1"<module>"');
}

function currentDigest(paths: readonly string[]): string {
  const rows = paths.map((sourcePath) => {
    const [workspace, ...relativeParts] = sourcePath.split('/');
    const sourceUrl = new URL(`../../${workspace}/src/${relativeParts.join('/')}`, import.meta.url);
    return `${sourcePath}:${sha256(normalizedSource(readFileSync(sourceUrl, 'utf8')))}`;
  });
  return sha256(rows.join('\n'));
}

function typescriptSources(root: URL): readonly { readonly path: string; readonly source: string }[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const entryUrl = new URL(entry.isDirectory() ? `${entry.name}/` : entry.name, root);
    if (entry.isDirectory()) return typescriptSources(entryUrl);
    return entry.name.endsWith('.ts')
      ? [{ path: entryUrl.pathname, source: readFileSync(entryUrl, 'utf8') }]
      : [];
  });
}

function importsMatching(root: URL, forbidden: RegExp): readonly string[] {
  return typescriptSources(root).flatMap(({ path, source }) => {
    const moduleSpecifiers = [...source.matchAll(/(?:from\s+|import\s*\()(['"])([^'"]+)\1/g)]
      .map((match) => match[2]!);
    return moduleSpecifiers.filter((specifier) => forbidden.test(specifier))
      .map((specifier) => `${path}: ${specifier}`);
  });
}

describe('Phase 0 extraction equivalence', () => {
  it('keeps every extracted non-seam source under shared package ownership', () => {
    const unchanged = PHASE_ZERO_SOURCES.filter((source) => !STRUCTURAL_SEAMS.has(source));
    expect(unchanged).toHaveLength(82);
    for (const sourcePath of unchanged) {
      const [workspace, ...relativeParts] = sourcePath.split('/');
      const sourceUrl = new URL(`../../${workspace}/src/${relativeParts.join('/')}`, import.meta.url);
      expect(existsSync(sourceUrl), sourcePath).toBe(true);
    }
  });

  it('locks the five reviewed structural package-boundary seams', () => {
    const seams = PHASE_ZERO_SOURCES.filter((source) => STRUCTURAL_SEAMS.has(source));
    expect(seams).toHaveLength(5);
    expect(currentDigest(seams)).toBe(STRUCTURAL_SEAM_DIGEST);
    expect(STRUCTURAL_SEAM_DIGEST).not.toBe(PRE_EXTRACTION_STRUCTURAL_SEAM_DIGEST);
  });

  it('leaves no extracted implementation tree in the game client', () => {
    for (const path of ['./render/', './ui/', './auth/', './net/generated/', './editor/']) {
      expect(existsSync(new URL(path, import.meta.url)), path).toBe(false);
    }
    for (const path of [
      '../editor.html', '../audio-preview.html', './editor-main.ts', './audio-preview.ts',
      './character-studio.ts', './ui-lab.ts',
    ]) expect(existsSync(new URL(path, import.meta.url)), path).toBe(false);
  });

  it('keeps the game entry free of Studio routes and compatibility branches', () => {
    const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
    expect(main).not.toMatch(/\/editor(?:\/|['"])/u);
    expect(main).not.toMatch(/(?:ui[_-]lab|character[_-]studio|item[_-]studio|offline[_-]editor)/iu);
  });

  it('uses the shared owner-or-admin rule at every game administration gate', () => {
    const overworld = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
    expect(overworld.match(/\bcanAdministerWorld\(/g)).toHaveLength(4);
    expect(overworld).not.toMatch(/membership\?\.role\s*[!=]==?\s*['"]owner['"]/);
  });

  it('keeps client, Studio, renderer, UI, bindings, and auth boundaries acyclic', () => {
    const client = new URL('./', import.meta.url);
    const studio = new URL('../../studio/src/', import.meta.url);
    const engine = new URL('../../engine/src/', import.meta.url);
    const ui = new URL('../../ui/src/', import.meta.url);
    expect(importsMatching(client, /^@orchard\/studio(?:\/|$)/)).toEqual([]);
    expect(importsMatching(client, /^@orchard\/ui\/studio(?:\/|$)/)).toEqual([]);
    expect(importsMatching(studio, /^@orchard\/client(?:\/|$)/)).toEqual([]);
    expect(importsMatching(engine, /^@orchard\/(?:auth|world-bindings)(?:\/|$)/)).toEqual([]);
    expect(importsMatching(ui, /^@orchard\/(?:auth|world-bindings)(?:\/|$)/)).toEqual([]);
  });
});
