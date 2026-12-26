import { beforeAll, describe, expect, it, vi } from 'vitest';
import { GameHud, type GameHudModel } from '../../game-host/hud.js';
import { GameFeedback, type GameFeedbackModel } from '../../game-host/feedback.js';
import { measurePixelText } from '../../pixel-ui.js';
import { uiTestArt } from '../lab/testing/art.js';
import type { UiKitArt } from './art.js';
import { PRIVATE_PALM, paintPrivateLine, paintPrivateMark, uiPrivateSignSize, type UiPrivateSignModel } from './private-sign.js';
import type { UiRect } from '../../geometry.js';

let art: UiKitArt; beforeAll(async () => { art = await uiTestArt(); });
const SEEN: UiPrivateSignModel = { place: 'Private: the store room', says: 'Tavi sees you. Please leave', seen: true, left: .5 };
const ALONE: UiPrivateSignModel = { place: 'Private: the store room', says: 'Nobody has seen you', seen: false };
const hud = (width: number, height: number, touch: boolean, quests: number, sign: UiPrivateSignModel = SEEN, more: Partial<GameHudModel> = {}) => {
  const host = new GameHud(art, { selectHotbar: vi.fn(), toggleInventory: vi.fn(), toggleCrafting: vi.fn(), openSystem: vi.fn(), openOnlinePlayers: vi.fn(), openCharacter: vi.fn(), toggleMenu: vi.fn() } as unknown as ConstructorParameters<typeof GameHud>[1],
    { itemLabel: () => '', drawItem: vi.fn(), drawPlayerHead: vi.fn(), drawTargetPortrait: vi.fn(), drawMinimap: vi.fn(), drawMoon: vi.fn(), drawEffect: vi.fn() });
  host.resize(width, height);
  host.update({ sessionKey: 'one', zone: { title: 'Willowharbour', onlineCount: 2 }, minimapTrackingEnabled: true, trackedQuestCount: quests, ...(touch ? { touchControls: { enabled: true, preferences: { swapped: false, bottomOffset: 0 } } } : {}),
    inventory: { hotbar: [], mainHand: null, selectedSlot: 0, balanceBronze: 12_345n }, player: { id: 'self', values: { health: 80, maxHealth: 100, mana: 1, maxMana: 1, vigour: 1, maxVigour: 1 } },
    target: { id: 'other', name: 'Tavi', values: { health: 8, maxHealth: 10 } }, effects: ['tea', 'pie', 'soup', 'wine'].map(id => ({ id, effectKind: id, name: id, remainingTicks: 200, durationTicks: 1000, stacks: 1 })), ticksPerSecond: 20,
    arrival: { title: 'The Quays' }, privateSign: sign, ...more } as unknown as GameHudModel);
  const { zoneMinimap, targetEffects } = host.roots; zoneMinimap.arrange(); targetEffects.arrange();
  const rect = (id: string): UiRect => zoneMinimap.entries().find(({ element }) => element.id === id)!.element.rect;
  return { host, sign: rect('hud.private-sign'), arrival: rect('hud.arrival') };
};
const meet = (a: UiRect, b: UiRect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('the sign of a private place', () => {
  it.each([[320, 180], [400, 225], [480, 270], [640, 360], [960, 540], [1280, 720], [270, 480], [195, 422], [216, 468], [422, 195]] as const)('covers nothing that stands there already at %i x %i, with and without touch', (width, height) => {
    for (const touch of [false, true]) for (const quests of [0, 2]) for (const sign of [SEEN, ALONE]) {
      const it = hud(width, height, touch, quests, sign), name = JSON.stringify({ width, height, touch, quests, sign: it.sign }), { map, target, effects, rest } = it.host.places, region = quests > 0 ? it.host.questTrackerRegion : undefined;
      expect(it.sign.x, name).toBeGreaterThanOrEqual(0); expect(it.sign.x + it.sign.width, name).toBeLessThanOrEqual(width); expect(it.sign.y, name).toBeGreaterThanOrEqual(0);
      for (const [what, other] of Object.entries({ map, target, effects, region, rest: rest[0] })) if (other && other.width > 0) expect(meet(it.sign, other), `${what} ${JSON.stringify(other)} ${name}`).toBe(false);
      expect(meet(it.sign, it.arrival), `arrival ${name}`).toBe(false);
      // The player stands in the middle and stays in sight.
      expect(it.sign.y + it.sign.height, name).toBeLessThanOrEqual(height / 2 - 20);
      it.host.dispose();
    }
  });
  it('has its words wherever there is room for them, in the middle', () => {
    for (const [width, height] of [[480, 270], [640, 360], [960, 540]] as const) { const it = hud(width, height, false, 0); expect(it.sign.width).toBe(uiPrivateSignSize(SEEN).width); expect(Math.abs(it.sign.x + it.sign.width / 2 - width / 2)).toBeLessThanOrEqual(1); expect(it.sign.y).toBe(4); it.host.dispose(); }
  });
  it('keeps off the followed quests where the player has put them', () => {
    const questsAt = { x: 240, y: 4, width: 170, height: 90 }, it = hud(640, 360, false, 2, SEEN, { questsAt }); expect(meet(it.sign, questsAt)).toBe(false); it.host.dispose();
  });
  it('is not there without a private place, and lets every click through', () => {
    const it = hud(640, 360, false, 0), { zoneMinimap } = it.host.roots; expect(zoneMinimap.pointer({ type: 'down', point: { x: it.sign.x + 20, y: it.sign.y + 10 }, pointerId: 1, button: 0 })).toBe(false); it.host.dispose();
  });
  it('is wide enough for what it says', () => { expect(uiPrivateSignSize(SEEN).width).toBeGreaterThanOrEqual(measurePixelText(SEEN.place) + 36); expect(uiPrivateSignSize(SEEN).height).toBeGreaterThan(uiPrivateSignSize(ALONE).height); });
});

/** What a pen has filled, as rectangles. */
const pen = () => { const boxes: (UiRect & { readonly ink: string })[] = []; return { boxes, fillStyle: '', fillRect(x: number, y: number, width: number, height: number) { boxes.push({ x, y, width, height, ink: this.fillStyle }); } }; };
describe('the palm and the line', () => {
  it('draws the palm in its own small box, light on a dark rim, so that its shape is enough', () => {
    const it = pen(); paintPrivateMark(it, 10, 10); expect(it.boxes.length).toBeGreaterThan(20); expect(new Set(it.boxes.map(({ ink }) => ink)).size).toBe(3);
    for (const { x, y, width, height } of it.boxes) { expect(x).toBeGreaterThanOrEqual(9.5); expect(y).toBeGreaterThanOrEqual(9.5); expect(x + width).toBeLessThanOrEqual(10.5 + PRIVATE_PALM.width); expect(y + height).toBeLessThanOrEqual(10.5 + PRIVATE_PALM.height); }
  });
  it.each([[{ x: 0, y: 40 }, { x: 24, y: 40 }], [{ x: 40, y: 0 }, { x: 40, y: 48 }]])('keeps the dashes between the ends of the line', (from, to) => {
    const it = pen(); paintPrivateLine(it, from, to); const along = to.x > from.x, dashes = it.boxes.filter(box => box.ink === '#f2cb5e' && (along ? box.height === 1.5 && box.width === 3 : box.width === 1.5 && box.height === 3)); expect(dashes.length).toBeGreaterThan(3);
    // The red line is the yellow one in red, dash for dash. What tells them apart without a colour is the mark over it.
    const line = (kind: 'asked' | 'attacked') => { const drawn = pen(); paintPrivateLine(drawn, from, to, 1, false, kind); return drawn.boxes; }, shape = (kind: 'asked' | 'attacked') => line(kind).map(({ x, y, width, height }) => [x, y, width, height]), inks = (kind: 'asked' | 'attacked') => new Set(line(kind).map(({ ink }) => ink));
    expect(shape('attacked')).toEqual(shape('asked')); expect([...inks('attacked')].filter(ink => inks('asked').has(ink)), 'only the dark edge is the same').toHaveLength(1);
    const marks = (['asked', 'attacked'] as const).map(kind => { const mark = pen(); paintPrivateMark(mark, 0, 0, 1, kind); return JSON.stringify(mark.boxes.map(({ x, y, width, height }) => [x, y, width, height])); }); expect(marks[0]).not.toBe(marks[1]);
    for (const dash of dashes) { const at = along ? dash.x : dash.y, end = along ? to.x : to.y; expect(at).toBeGreaterThanOrEqual(0); expect(at + 3).toBeLessThanOrEqual(end); }
  });
});

describe('the note of a prompt', () => {
  const show = (prompt: GameFeedbackModel['hud']['prompt']) => {
    const host = new GameFeedback(art, { onOpenRewards: vi.fn(), onOpenSkillNotice: vi.fn(), onDismissSkillNotice: vi.fn() }); host.setBounds({ worldWidth: 480, worldHeight: 270, hudWidth: 480, hudHeight: 270 }, 1);
    host.update({ sessionKey: 'one', world: { nameplates: [], feedback: [], speech: [], hint: null, fishing: null }, hud: { prompt, toast: null, tooltip: null, notice: null, rewards: null } } as unknown as GameFeedbackModel);
    const all = Object.values(host.roots).flatMap(root => { root.arrange(); return root.entries().map(({ element }) => element); }), of = (id: string) => all.find(element => element.id === id && element.visible);
    return { frame: of('game.feedback.prompt.frame')?.rect, note: of('game.feedback.prompt.note')?.rect, dispose: () => host.dispose() };
  };
  const anchor = { x: 240, y: 200 };
  it('stands under what the key does, or alone, and takes no room without a reason', () => {
    const plain = show({ text: '[E] Enter Harbour Provisions', anchor }), both = show({ text: '[E] Enter Harbour Provisions', note: { kind: 'asked', words: 'Closed, opens at 7' }, anchor }), alone = show({ text: '', note: { kind: 'asked', words: 'Private: the store room' }, anchor }), none = show({ text: '', anchor });
    expect(plain.note).toBeUndefined(); expect(both.frame!.height).toBeGreaterThan(plain.frame!.height + 10); expect(both.frame!.width).toBe(plain.frame!.width);
    expect(both.note!.y + both.note!.height).toBeLessThanOrEqual(both.frame!.y + both.frame!.height); expect(alone.frame!.width).toBeGreaterThanOrEqual(alone.note!.width); expect(alone.frame!.height).toBeLessThan(both.frame!.height); expect(none.frame).toBeUndefined();
    for (const it of [plain, both, alone, none]) it.dispose();
  });
});
