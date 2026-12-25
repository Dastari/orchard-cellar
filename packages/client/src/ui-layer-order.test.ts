import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const main = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
const ui = readFileSync(new URL('../../ui/src/overworld-ui.ts', import.meta.url), 'utf8');
const trade = readFileSync(new URL('../../ui/src/trade-ui.ts', import.meta.url), 'utf8');
const npc = readFileSync(new URL('../../ui/src/npc-interaction-ui.ts', import.meta.url), 'utf8');
const characterName = readFileSync(new URL('../../ui/src/character-name-prompt.ts', import.meta.url), 'utf8');

describe('overworld UI compositing order', () => {
  it('draws the system cursor after every other scene overlay', () => {
    const frameStart = main.indexOf('touchControls.draw(uiContext)');
    const frameEnd = main.indexOf("if (!interfaceHidden && debugCollision", frameStart);
    const composite = main.slice(frameStart, frameEnd);
    const cursor = composite.indexOf('overworldUi.drawCursorOverlay(uiContext)');
    expect(cursor).toBeGreaterThan(composite.indexOf('onlineRoster.draw'));
    expect(cursor).toBeGreaterThan(composite.indexOf('npcInteractionUi.draw'));
    expect(cursor).toBeGreaterThan(composite.indexOf('tradeUi.draw'));
    expect(cursor).toBeGreaterThan(composite.indexOf('characterNamePrompt.draw'));
    expect(cursor).toBeGreaterThan(composite.indexOf('touchControls.draw'));
  });

  it('keeps the build toggle above joystick input and the open build catalogue', () => {
    const start = main.indexOf("canvas.addEventListener('pointerdown'");
    const end = main.indexOf("canvas.addEventListener('pointerup'", start);
    const input = main.slice(start, end);
    const build = input.indexOf('overworldUi.pointerBuildControl');
    expect(build).toBeGreaterThan(input.indexOf('overworldUi.blockingUpdatePromptVisible'));
    const trade = input.indexOf("retainedPointers.dispatch('down', event, 'player-trade')");
    const palette = input.indexOf("retainedPointers.dispatch('down', event, 'build-palette')");
    expect(trade).toBeGreaterThan(0); expect(palette).toBeGreaterThan(0);
    expect(build).toBeGreaterThan(trade);
    expect(build).toBeLessThan(input.indexOf("retainedPointers.dispatch('down', event, 'touch-controls')"));
    expect(build).toBeLessThan(palette);
    const frame = main.slice(main.indexOf('touchControls.draw(uiContext)'));
    expect(frame.indexOf('overworldUi.drawBuildControl')).toBeGreaterThan(frame.indexOf('touchControls.draw'));
    expect(frame.indexOf('overworldUi.drawBuildControl')).toBeGreaterThan(frame.indexOf('homesteadBuildPalette.draw'));
  });

  it('keeps one cursor renderer while modals retain only their hover state', () => {
    expect(trade).not.toContain('this.skin.cursor');
    expect(npc).not.toContain('this.skin.cursor');
    expect(characterName).not.toContain('this.skin.cursor');
    expect(ui.match(/drawUiSkinNatural\(context, this\.skin\.cursor,/g)).toHaveLength(1);
    const overlayStart = ui.indexOf('drawCursorOverlay(');
    const overlayEnd = ui.indexOf('systemCursorMove(', overlayStart);
    const overlay = ui.slice(overlayStart, overlayEnd);
    // The kit's held stack (item slot S3) is composited just under the cursor.
    expect(overlay.indexOf('drawHeldStack(')).toBeGreaterThan(0);
    expect(overlay.indexOf('drawHeldStack(')).toBeLessThan(overlay.indexOf('this.drawCursor(context)'));
    expect(ui).not.toMatch(/drawDraggedItem|drawQuickCraftTargets/u);
  });

  it('updates the system cursor before modal routing and clears it when the window blurs', () => {
    const pointerMoveStart = main.indexOf("canvas.addEventListener('pointermove'");
    const pointerMoveEnd = main.indexOf("canvas.addEventListener('pointerleave'", pointerMoveStart);
    const pointerMove = main.slice(pointerMoveStart, pointerMoveEnd);
    expect(pointerMove.indexOf("retainedPointers.dispatch('move', event, 'player-trade')")).toBeGreaterThan(0);
    expect(pointerMove.indexOf('overworldUi.systemCursorMove')).toBeLessThan(pointerMove.indexOf("retainedPointers.dispatch('move', event, 'player-trade')"));
    expect(pointerMove.indexOf('overworldUi.systemCursorMove')).toBeLessThan(pointerMove.indexOf("retainedPointers.dispatch('move', event, 'npc-interaction')"));

    const blurStart = main.indexOf("window.addEventListener('blur'");
    const blurEnd = main.indexOf('function dispatchTouchControlAction', blurStart);
    expect(main.slice(blurStart, blurEnd)).toContain('clearPointerPresentation()');
  });

  it('retires legacy roster draw and input together', () => {
    expect(ui).not.toMatch(/drawOnlinePlayers|pointerOnlinePlayersDown|onlinePlayersScrollBar/);
    expect(main).toContain('onlineRoster.draw(uiContext)');
    expect(main).toContain('onManage: manageOnlinePlayer');
  });

});

it('routes adopted modal roots through every central uncaptured input entry', () => {
  for (const host of ['character-character', 'character-statistics', 'character-skills', 'npc-interaction', 'update-ready', 'delve-rewards', 'delve-confirmation', 'hud-zoneMinimap', 'hud-hotbarVitals', 'hud-targetEffects', 'chat', 'online-players', 'village-board', 'mail', 'fish-book', 'company', 'field-map', 'small-windows', 'work-board']) {
    expect(main).toContain(`retainedUi.key(event, '${host}')`);
    expect(main).toContain(`retainedPointers.dispatch('move', event, '${host}')`);
    expect(main).toContain(`retainedPointers.dispatch('down', event, '${host}')`);
    expect(main).toMatch(new RegExp(`retainedUi\\.wheel\\([\\s\\S]*?, '${host}'\\)`));
  }
});

 it('paints the quest tracker over the HUD to match its higher pointer priority', () => {
  const start = main.indexOf('overworldUi.drawHud(uiContext)');
  const frame = main.slice(start, main.indexOf('overworldUi.drawCursorOverlay(uiContext)', start));
  expect(start).toBeGreaterThan(0);
  expect(frame.indexOf('questTracker.draw')).toBeGreaterThan(frame.indexOf('overworldUi.drawHud'));
  expect(frame.indexOf('overworldUi.draw(uiContext, false)')).toBeGreaterThan(frame.indexOf('questTracker.draw'));
});

it('routes foreground quest gestures before underlying HUD scopes at each actual input entry', () => {
  for (const type of ['down','move']) {
    const event = type === 'down' ? 'pointerdown' : 'pointermove';
    const start = main.indexOf(`canvas.addEventListener('${event}'`);
    const end = main.indexOf('canvas.addEventListener(',start+10);
    const body = main.slice(start,end);
    expect(body.indexOf(`retainedPointers.dispatch('${type}', event, 'hud-zoneMinimap')`)).toBeGreaterThan(body.indexOf(`retainedPointers.dispatch('${type}', event, 'quest-tracker')`));
  }
});

it('retires legacy chat input and preserves retained ownership through native capture', () => {
  expect(main).not.toContain('chatInputElement');
  expect(main).not.toMatch(/chatOverlay\.(pointerDown|pointerUp|pointerCancel|pointerMove|pointerLeave|wheel)\(/);
  expect(main).toContain("retainedUi.focus('chat'); syncRetainedText()");
  expect(main).toContain('nativeChatOwner && !retainedPointers.hasCapture');
  expect(main).toContain("props['editor'] === chatOverlay.editor");
});

it('keeps touch controls on one retained multi-pointer route and leaves world keys authoritative', () => {
 expect(main).toContain('new TouchControls(kitArt, dispatchTouchControlAction)');
 expect(main).toContain("retainedPointers.dispatch('down', event, 'touch-controls')");
 expect(main).not.toMatch(/touchControls\.(pointerDown|pointerUp|pointerCancel|pointerMove|ownsPointer)\(/);
 expect(main).not.toContain("retainedUi.key(event, 'touch-controls')");
 expect(main).toContain('touchControls.setBounds(width, height)');
 expect(main).toContain('touchControls.dispose()');
});


it('paints thumb controls beneath the HUD and quest tracker', () => {
 const touch=main.indexOf('touchControls.draw(uiContext)');
 expect(touch).toBeLessThan(main.indexOf('overworldUi.drawHud(uiContext)'));
 expect(touch).toBeLessThan(main.indexOf('questTracker.draw(uiContext)'));
});

it('gives the doors of the Delve their press before the HUD and the thumb controls, and paints them over the HUD', () => {
  for (const type of ['down', 'move']) {
    const start = main.indexOf(`canvas.addEventListener('${type === 'down' ? 'pointerdown' : 'pointermove'}'`, type === 'down' ? main.indexOf('const industryPointers') : 0), own = main.indexOf(`retainedPointers.dispatch('${type}', event, 'delve-run')`, start);
    expect(own).toBeGreaterThan(start); expect(own).toBeLessThan(main.indexOf(`retainedPointers.dispatch('${type}', event, 'hud-zoneMinimap')`, own)); expect(own).toBeLessThan(main.indexOf(`retainedPointers.dispatch('${type}', event, 'touch-controls')`, own));
  }
  const hud = main.indexOf('overworldUi.drawHud(uiContext)');
  expect(main.indexOf('delve.drawRun(uiContext)', hud)).toBeLessThan(main.indexOf('overworldUi.draw(uiContext, false)', hud));
});
