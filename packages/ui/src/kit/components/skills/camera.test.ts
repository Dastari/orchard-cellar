import { describe, expect, it } from 'vitest';
import { SKILL_NODE_DEFINITIONS, skillExperienceForLevel } from '@orchard/sim';
import { clampRoadPose, ensurePlaceVisible, initialRoadPose, SkillRoadCamera, skillRoadMinZoom, skillRoadZoomSteps, zoomRoadAt, type SkillRoadBounds } from './camera.js';
import { placeSkillRoad } from './roads.js';
import { readSkillTrack } from './state.js';

const bounds: SkillRoadBounds = { viewW: 1208, viewH: 412, bgW: 1196, bgH: 410 };

describe('SkillRoadCamera', () => {
  it('computes minZoom so the background always fills the frame and clamping never shows its edge', () => {
    const min = skillRoadMinZoom(bounds);
    expect(bounds.bgW * min).toBeGreaterThanOrEqual(bounds.viewW - 1e-6);
    expect(bounds.bgH * min).toBeGreaterThanOrEqual(bounds.viewH - 1e-6);

    const clamped = clampRoadPose({ x: -50, y: 9999, zoom: 0.2 }, bounds);
    expect(clamped.zoom).toBeCloseTo(min, 5);
    expect(clamped.x).toBe(0);
    expect(clamped.y + bounds.viewH / clamped.zoom).toBeCloseTo(bounds.bgH, 4);

    const zoomed = clampRoadPose({ x: 9999, y: 9999, zoom: 2 }, bounds);
    expect(zoomed.x + bounds.viewW / zoomed.zoom).toBeLessThanOrEqual(bounds.bgW + 1e-6);
    expect(zoomed.y + bounds.viewH / zoomed.zoom).toBeLessThanOrEqual(bounds.bgH + 1e-6);
  });

  it('prefers zoom steps that keep whole screen pixels per art pixel', () => {
    const at1 = skillRoadZoomSteps(bounds, 1);
    expect(at1[0]).toBeCloseTo(skillRoadMinZoom(bounds), 5);
    expect(at1.slice(1)).toEqual([2, 3]);

    const at2 = skillRoadZoomSteps(bounds, 2);
    expect(at2.slice(1)).toEqual([1.5, 2, 2.5, 3]);
  });

  it('zooms toward the pointer, keeping the road coordinate under the pointer stationary', () => {
    const wide: SkillRoadBounds = { viewW: 1000, viewH: 360, bgW: 1400, bgH: 410 };
    const start = clampRoadPose({ x: 120, y: 20, zoom: 1 }, wide);
    const pointerX = 640, pointerY = 210;
    const roadXBefore = start.x + pointerX / start.zoom;
    const roadYBefore = start.y + pointerY / start.zoom;

    const after = zoomRoadAt(start, 2, pointerX, pointerY, wide);
    expect(after.x + pointerX / after.zoom).toBeCloseTo(roadXBefore, 3);
    expect(after.y + pointerY / after.zoom).toBeCloseTo(roadYBefore, 3);
  });

  it('frames learnable skills in view when a tree first opens', () => {
    const extra = { ...SKILL_NODE_DEFINITIONS.find(n => n.id === 'steady_draw')!, id: 'far_learnable', name: 'Far Skill', requiresLevel: 20, prerequisites: ['perfect_volley'], connects: ['perfect_volley'] };
    const nodes = [...SKILL_NODE_DEFINITIONS, extra];
    const road = placeSkillRoad('combat', nodes, nodes);
    const wide: SkillRoadBounds = { viewW: 900, viewH: 340, bgW: Math.max(1196, road.width), bgH: road.height };
    const model = {
      nodes,
      tracks: [{ track: 'combat' as const, experience: skillExperienceForLevel(20), spentPoints: 0, bonusPoints: 0, respecCount: 0 }],
      ranks: [
        'combat_root', 'archery_basics', 'steady_draw', 'critical_eye', 'piercing_shot', 'multishot', 'perfect_volley',
        'blade_training', 'quick_recovery', 'power_swing', 'blade_dancer',
        'battle_conditioning', 'shield_discipline', 'battle_hardened', 'hunters_stride', 'soft_step',
      ].map(nodeId => ({ nodeId, rank: 5 })),
      balanceBronze: 0n,
    };
    const state = readSkillTrack(model, 'combat', []);
    const pose = initialRoadPose(road, state, state.skills.get('far_learnable') ?? null, wide);
    const place = road.places.get('far_learnable')!;
    expect(place.x).toBeGreaterThanOrEqual(pose.x);
    expect(place.x).toBeLessThanOrEqual(pose.x + wide.viewW / pose.zoom);
  });

  it('glides smoothly when motion is enabled and jumps immediately under reduced motion', () => {
    const cam = new SkillRoadCamera(bounds, { x: 0, y: 0, zoom: skillRoadMinZoom(bounds) });
    expect(cam.stepZoom(1, 600, 200, false)).toBe(true);
    expect(cam.gliding).toBe(true);
    const mid = cam.step(100, false);
    expect(mid.zoom).toBeCloseTo(skillRoadMinZoom(bounds), 3);
    const half = cam.step(180, false);
    expect(half.zoom).toBeGreaterThan(mid.zoom);
    expect(half.zoom).toBeLessThan(cam.target.zoom);
    const end = cam.step(300, false);
    expect(end.zoom).toBeCloseTo(cam.target.zoom, 5);
    expect(cam.gliding).toBe(false);

    const still = new SkillRoadCamera(bounds, { x: 0, y: 0, zoom: skillRoadMinZoom(bounds) });
    expect(still.stepZoom(1, 600, 200, true)).toBe(true);
    expect(still.gliding).toBe(false);
    expect(still.shown.zoom).toBeCloseTo(still.target.zoom, 5);
  });

  it('ensurePlaceVisible shifts only when a place is outside the viewport', () => {
    const road = placeSkillRoad('combat', SKILL_NODE_DEFINITIONS, SKILL_NODE_DEFINITIONS);
    const zoomed = clampRoadPose({ x: 0, y: 0, zoom: 2 }, bounds);
    expect(ensurePlaceVisible(zoomed, road.places.get('blade_training')!, road, bounds)).toBeNull();
    const farPlace = road.places.get('perfect_volley')!;
    const moved = ensurePlaceVisible(zoomed, farPlace, road, bounds);
    expect(moved).not.toBeNull();
    expect(farPlace.x).toBeGreaterThanOrEqual(moved!.x);
    expect(farPlace.x).toBeLessThanOrEqual(moved!.x + bounds.viewW / moved!.zoom);
  });
});
