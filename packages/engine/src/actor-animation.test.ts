import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Direction, RuntimeCreaturePresentation } from '@orchard/sim';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { runtimeCreaturePresentation } from '@orchard/sim/content/runtime';
import type { LoadedAsset } from '@orchard/ui';
import { describe, expect, it } from 'vitest';
import { PLAYS_HITS } from './actor-tags.js';
import { loadAuthoredNpcArt } from './authored-npc-art.js';
import {
  authoredWildlifeAnimationName, avatarAnimationForDirection, capybaraVisualAtFrame,
  drawAuthoredOverworldWildlife, drawOverworldMerchant, drawOverworldSleeper, idleAvatarAnimationForDirection, type OverworldArt,
} from './overworld-art.js';

interface Strip {
  readonly frames: Readonly<Record<string, number>>;
  readonly fps?: Readonly<Record<string, number>>;
  readonly tags?: readonly string[];
}
interface Shown { readonly group: string; readonly picture: number }

const DIRECTIONS: readonly Direction[] = ['up', 'down', 'left', 'right', 'upLeft', 'upRight', 'downLeft', 'downRight'];
/** Two rounds of the longest group, and the chores of the farmer, which change every 48 ticks. */
const CLOCK = [...Array.from({ length: 24 }, (_, tick) => tick), 48, 97, 146, 195, 244];
const image = {} as CanvasImageSource;

/** A strip whose pictures lie side by side, one row for each group, so that a drawn picture says which one it is. */
function strip(name: string, { frames, fps, tags = [] }: Strip): LoadedAsset {
  const groups = Object.entries(frames);
  return {
    assetId: 1, name, image, anchor: [8, 15], collision: [], tags, atlasRevision: 1,
    placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
    metadata: {
      image: '',
      animations: Object.fromEntries(groups.map(([group, count], row) => [group,
        Array.from({ length: count }, (_, at) => ({ x: at * 16, y: row * 16, width: 16, height: 16, durationTicks: 1 }))])),
      ...(fps === undefined ? {} : { animationMeta: Object.fromEntries(Object.entries(fps).map(([group, speed]) => [group, { fps: speed, loop: true }])) }),
    },
  } as unknown as LoadedAsset;
}

let drawn: readonly number[][] = [];
const nothing = (): void => undefined;
const context = {
  drawImage: (_image: unknown, ...place: number[]) => { drawn = [...drawn, place]; },
  save: nothing, restore: nothing, translate: nothing, scale: nothing, setTransform: nothing,
  getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }), globalAlpha: 1, filter: 'none',
} as unknown as CanvasRenderingContext2D;
/** The picture that somebody draws, read from the place in the strip. */
function shown(asset: LoadedAsset, draw: (on: CanvasRenderingContext2D) => void): Shown {
  drawn = [];
  draw(context);
  if (drawn.length !== 1) throw new Error(`${drawn.length} pictures drawn`);
  const [x, y] = drawn[0]!;
  return { group: Object.keys(asset.metadata.animations)[y! / 16]!, picture: x! / 16 };
}

// ---- Today's strips, as they lie in the game.

interface SpriteFile {
  readonly frames: Readonly<Record<string, readonly unknown[]>>;
  readonly fps?: number;
  readonly animationFps?: Readonly<Record<string, number>>;
  readonly tags?: readonly string[];
}
const assets = fileURLToPath(new URL('../../assets/', import.meta.url));
const files = new Map(readdirSync(assets, { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.sprite.json'))
  .map((path) => [path.split('/').at(-1)!.slice(0, -'.sprite.json'.length), path]));
function today(name: string): LoadedAsset {
  const file = JSON.parse(readFileSync(assets + files.get(name)!, 'utf8')) as SpriteFile, groups = Object.entries(file.frames);
  return strip(name, {
    frames: Object.fromEntries(groups.map(([group, pictures]) => [group, pictures.length])),
    fps: Object.fromEntries(groups.map(([group]) => [group, file.animationFps?.[group] ?? file.fps ?? 1])),
    tags: file.tags ?? [],
  });
}
const firstGroup = (asset: LoadedAsset, preferred: string): string =>
  asset.metadata.animations[preferred] === undefined ? Object.keys(asset.metadata.animations)[0]! : preferred;
const registry = bootstrapContentRegistry();

describe('strips of today play as before', () => {
  const creatures = [...registry.creatures.values()].filter(({ retired, presentation }) => retired !== true && presentation?.renderer !== 'horse')
    .map(({ species }) => [species, runtimeCreaturePresentation(registry, species)!] as const);

  /** The strips of a kind that differ in more than their colours. */
  const strips = (family: string): LoadedAsset[] => {
    const [, kind, stage] = /^(capybara|.*?)(_[a-z]+)?$/.exec(family)!;
    const named = new RegExp(`^wildlife_cf_${kind}(_\\d+)?${stage ?? ''}$`), seen = new Map<string, LoadedAsset>();
    for (const asset of [...files.keys()].filter((name) => named.test(name)).sort().map(today)) {
      const key = JSON.stringify([asset.metadata, asset.tags]);
      if (!seen.has(key)) seen.set(key, asset);
    }
    return [...seen.values()];
  };

  it.each(creatures)('%s', (_species, presentation) => {
    const waters = presentation.visualCycle === 'capybara_water';
    const families = waters ? ['idle', 'look'].map((stage) => `${presentation.assetFamily}_${stage}`) : [presentation.assetFamily];
    const wildlife = Object.fromEntries(families.map((family) => [family, strips(family)]));
    for (const family of families) expect(wildlife[family]!.length, family).toBeGreaterThan(0);
    for (let variant = 0; variant < wildlife[families[0]!]!.length; variant += 1) {
      for (const facing of DIRECTIONS) for (const moving of [false, true]) for (const activity of ['idle', 'graze', 'rest', 'sleep', 'panic']) for (const clock of CLOCK) {
        const list = wildlife[waters ? `${presentation.assetFamily}_${capybaraVisualAtFrame(clock + variant * 17, false)}` : families[0]!]!, asset = list[variant % list.length]!;
        // The rule of the older strips: the group of the activity or the first one, at its own speed, and never a hit picture.
        // A redrawn strip has more: it flees, starts and lies its own way, it has a side from behind, and it shows blows.
        const has = (name: string): boolean => asset.metadata.animations[name] !== undefined;
        const look = facing === 'up' || facing === 'down' ? facing : 'side', older = authoredWildlifeAnimationName(presentation, facing, moving, activity);
        const sides = older.endsWith('_swim') ? ['swim', 'side'] : [look, 'side'];
        const newer = activity === 'panic' ? sides.map((side) => `${moving ? 'run' : 'alert'}_${side}`).find(has)
          : (activity === 'rest' || activity === 'sleep') && has('alert_side') && has(`${activity}_${look}`) && older !== 'swim_side' ? `${activity}_${look}` : undefined;
        const front = newer ?? older, behind = facing.startsWith('up') && has(`${front}_alt`), group = behind ? `${front}_alt` : newer ?? firstGroup(asset, older);
        const picture = newer === undefined && !behind && presentation.staticActivities.includes(activity) ? 0
          : Math.floor(clock * asset.metadata.animationMeta![group]!.fps / 8) % asset.metadata.animations[group]!.length;
        const blow = asset.tags!.includes(PLAYS_HITS) ? [`hit_${look}`, 'hit_side'].find(has) : undefined;
        for (const hitAge of [undefined, 130]) {
          const now = shown(asset, (on) => drawAuthoredOverworldWildlife(on, { wildlife } as unknown as OverworldArt, presentation, variant, activity,
            40, 40, facing, moving, clock, 0, 0, 1, false, hitAge));
          const expected = blow === undefined || hitAge === undefined ? { group, picture }
            : { group: blow, picture: Math.floor(hitAge * asset.metadata.animationMeta![blow]!.fps / 1000) };
          if (now.group !== expected.group || now.picture !== expected.picture) expect({ asset: asset.name, facing, moving, activity, clock, hitAge, ...now }).toEqual(expected);
        }
      }
    }
  });

  it('every child has its own pictures for all that a child does', () => {
    const children = [...registry.npcs.values()].filter(({ child }) => child === true); expect(children.length).toBeGreaterThan(0);
    const wanted = ['idle', 'walk', 'run', 'talk', 'sit', 'play'].flatMap((kind) => ['down', 'right', 'up'].map((side) => `${kind}_${side}`)).concat('sleep_down', 'lie_down');
    for (const { actorAsset } of children) expect(Object.keys(today(actorAsset).metadata.animations).sort(), actorAsset).toEqual([...wanted].sort());
  });
  // Children are new, and each of their movements has a speed of its own.
  const people = [...registry.npcs.values()].filter((person) => person.retired !== true && person.mount === undefined && person.child !== true);
  it.each(people.map((person) => [person.id, person] as const))('%s', async (_id, person) => {
    const asset = today(person.actorAsset), kind = person.runtimeKind ?? person.id.slice('npc:'.length), art = { missingItem: asset } as unknown as OverworldArt;
    await loadAuthoredNpcArt(art, [person], async () => asset);
    const fishing = person.ai.kind === 'fishing_cycle';
    for (const facing of DIRECTIONS) for (const moving of [false, true]) for (const activity of ['idle', 'working', 'sleep', 'break', 'fish_cast', 'fish_wait', 'fish_reel', 'fish_rest']) for (const clock of CLOCK) {
      const side = facing.startsWith('up') ? 'up' : facing.startsWith('down') ? 'down' : 'right';
      const chore = kind === 'farmer_bob' && !moving ? Math.floor(clock / 48) % 5 : -1;
      const fish = fishing && !moving ? { fish_cast: 'cast', fish_wait: 'cast', fish_reel: 'reel' }[activity] : undefined;
      // The rule until now: one picture for every tick of the clock, whatever the sheet says about its speed.
      const group = firstGroup(asset, fish !== undefined ? `${fish}_${side}` : chore === 2 ? `chop_${side}` : chore === 4 ? `water_${side}`
        : moving ? avatarAnimationForDirection(facing) : idleAvatarAnimationForDirection(facing));
      const picture = (fishing && activity === 'fish_wait' ? 1 : clock) % asset.metadata.animations[group]!.length;
      const now = shown(asset, (on) => drawOverworldMerchant(on, art, 40, 40, facing, moving, clock, 0, 0, 1, kind, activity, fishing));
      if (now.group !== group || now.picture !== picture) expect({ facing, moving, activity, clock, ...now }).toEqual({ group, picture });
    }
  });
});

// ---- Made-up strips.

const creature = (changes: Partial<RuntimeCreaturePresentation> = {}): RuntimeCreaturePresentation => ({
  renderer: 'wildlife', assetFamily: 'made_up', animationProfile: 'quadruped', authoredSideFacing: 'left', shadow: 'grounded',
  targetBounds: { halfWidth: 10, height: 18 }, hiddenActivities: [], staticActivities: ['rest', 'inside_hive'], ...changes,
});
function animal(asset: LoadedAsset, activity: string, facing: Direction, clock: number, { moving = false, hitAge, presentation = creature(), inWater = false }: {
  readonly moving?: boolean; readonly inWater?: boolean; readonly hitAge?: number; readonly presentation?: RuntimeCreaturePresentation } = {}): Shown {
  return shown(asset, (on) => drawAuthoredOverworldWildlife(on, { wildlife: { made_up: [asset] } } as unknown as OverworldArt,
    presentation, 0, activity, 40, 40, facing, moving, clock, 0, 0, 1, inWater, hitAge));
}
const pictures = (draw: (clock: number) => Shown, ticks = 16): number[] => Array.from({ length: ticks }, (_, clock) => draw(clock).picture);

describe('an animal with a speed for each group', () => {
  const frames = { idle_side: 4, walk_side: 4, fly_side: 4 };

  it('plays every group at its own speed', () => {
    const asset = strip('bird', { frames, fps: { idle_side: 2, walk_side: 8, fly_side: 16 } }), bird = creature({ animationProfile: 'vulture' });
    expect(pictures((clock) => animal(asset, 'idle', 'left', clock, { presentation: bird }))).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
    expect(pictures((clock) => animal(asset, 'idle', 'left', clock, { presentation: bird, moving: true }), 4)).toEqual([0, 2, 0, 2]);
  });

  it('plays one picture a tick without any number', () => {
    const asset = strip('bird', { frames });
    expect(pictures((clock) => animal(asset, 'idle', 'left', clock), 6)).toEqual([0, 1, 2, 3, 0, 1]);
  });
});

describe('the pictures of a blow', () => {
  const frames = { idle_side: 4, idle_down: 4, idle_up: 4, hit_side: 4, hit_down: 3 }, fps = { idle_side: 2, idle_down: 2, idle_up: 2, hit_side: 8, hit_down: 10 };
  const goat = strip('goat', { frames, fps, tags: [PLAYS_HITS] });
  const at = (asset: LoadedAsset, facing: Direction, hitAge?: number): Shown => animal(asset, 'idle', facing, 0, { hitAge });

  it('play once, from the moment of the blow, and then the animal goes on', () => {
    expect([0, 124, 125, 250, 499].map((age) => at(goat, 'left', age))).toEqual([0, 0, 1, 2, 3].map((picture) => ({ group: 'hit_side', picture })));
    for (const age of [500, 625, 5000, Number.POSITIVE_INFINITY, undefined]) expect(at(goat, 'left', age)).toEqual({ group: 'idle_side', picture: 0 });
  });

  it('look the way the animal looks, or to the side', () => {
    expect(at(goat, 'down', 250)).toEqual({ group: 'hit_down', picture: 2 });
    expect(at(goat, 'up', 250)).toEqual({ group: 'hit_side', picture: 2 });
  });

  it('stay away from a strip that does not ask for them, or has none', () => {
    expect(at(strip('goat', { frames, fps }), 'left', 0).group).toBe('idle_side');
    expect(at(strip('goat', { frames: { idle_side: 4 }, tags: [PLAYS_HITS] }), 'left', 0).group).toBe('idle_side');
  });
});

describe('a four-legged animal with few groups', () => {
  // A newt stands, walks and sleeps. It has no pictures for resting or grazing.
  const newt = strip('newt', {
    frames: { idle_side: 4, idle_down: 4, idle_up: 4, walk_side: 6, walk_down: 6, walk_up: 6, sleep_side: 4 },
    fps: { idle_side: 2, idle_down: 2, idle_up: 2, walk_side: 8, walk_down: 8, walk_up: 8, sleep_side: 2 },
  });

  it('walks and stands in all directions and sleeps', () => {
    expect((['up', 'down', 'left', 'right'] as const).map((facing) => animal(newt, 'idle', facing, 0, { moving: true }).group)).toEqual(['walk_up', 'walk_down', 'walk_side', 'walk_side']);
    expect((['up', 'down', 'left', 'right'] as const).map((facing) => animal(newt, 'idle', facing, 0).group)).toEqual(['idle_up', 'idle_down', 'idle_side', 'idle_side']);
    expect(pictures((clock) => animal(newt, 'sleep', 'down', clock), 9)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2]);
    expect(animal(newt, 'sleep', 'down', 0).group).toBe('sleep_side');
  });

  it('stands and looks its own way where it has no pictures', () => {
    expect(animal(newt, 'graze', 'down', 4)).toEqual({ group: 'idle_down', picture: 1 });
    expect(animal(newt, 'graze', 'up', 0).group).toBe('idle_up');
    expect(animal(newt, 'rest', 'left', 9)).toEqual({ group: 'idle_side', picture: 0 });
  });
});

describe('an animal with more pictures than the older ones', () => {
  const four = (name: string, count: number): Record<string, number> => Object.fromEntries(['side', 'down', 'up'].map((side) => [`${name}_${side}`, count]));
  const cow = strip('cow', { frames: { ...four('idle', 2), ...four('walk', 8), ...four('alert', 2), ...four('run', 6), ...four('rest', 8) } });
  const all = (asset: LoadedAsset, activity: string, moving = false, presentation = creature()): string[] =>
    (['left', 'down', 'up', 'upRight'] as const).map((facing) => animal(asset, activity, facing, 0, { moving, presentation }).group);

  it('starts, flees and lies down the way it looks', () => {
    expect(all(cow, 'alert')).toEqual(['alert_side', 'alert_down', 'alert_up', 'alert_side']);
    expect(all(cow, 'panic', true)).toEqual(['run_side', 'run_down', 'run_up', 'run_side']);
    // Cornered, with nowhere to run.
    expect(all(cow, 'panic')).toEqual(['alert_side', 'alert_down', 'alert_up', 'alert_side']);
    expect(all(cow, 'rest')).toEqual(['rest_side', 'rest_down', 'rest_up', 'rest_side']);
    expect(all(cow, 'alert', true)).toEqual(['walk_side', 'walk_down', 'walk_up', 'walk_side']);
    expect(pictures((clock) => animal(cow, 'rest', 'left', clock), 4)).toEqual([0, 1, 2, 3]);
  });

  it('keeps its older pictures where it has no new ones', () => {
    const old = strip('old', { frames: { ...four('idle', 2), ...four('walk', 8), rest_side: 6 } });
    expect(all(old, 'alert')).toEqual(['idle_side', 'idle_down', 'idle_up', 'idle_side']);
    expect(all(old, 'panic', true)).toEqual(['walk_side', 'walk_down', 'walk_up', 'walk_side']);
    expect(all(old, 'rest')).toEqual(['rest_side', 'rest_side', 'rest_side', 'rest_side']);
    expect(pictures((clock) => animal(old, 'rest', 'left', clock), 4)).toEqual([0, 0, 0, 0]);
  });

  it('is a bird that turns its back to us on the way up, on land and on the water', () => {
    const frames = { idle_side: 2, idle_side_alt: 2, walk_side: 6, walk_side_alt: 6, run_side: 6, run_side_alt: 6, alert_side: 2, idle_swim: 2, idle_swim_alt: 2, paddle_swim: 4, alert_swim: 2, run_swim: 6, run_swim_alt: 6 };
    const bird = strip('bird', { frames }), fowl = creature({ animationProfile: 'fowl' }), duck = creature({ animationProfile: 'waterfowl' });
    expect(all(bird, 'idle', false, fowl)).toEqual(['idle_side', 'idle_side', 'idle_side_alt', 'idle_side_alt']);
    expect(all(bird, 'idle', true, fowl)).toEqual(['walk_side', 'walk_side', 'walk_side_alt', 'walk_side_alt']);
    expect(all(bird, 'panic', true, fowl)).toEqual(['run_side', 'run_side', 'run_side_alt', 'run_side_alt']);
    expect(all(bird, 'alert', false, fowl)).toEqual(['alert_side', 'alert_side', 'alert_side', 'alert_side']);
    expect(all(bird, 'idle', false, duck)).toEqual(['idle_swim', 'idle_swim', 'idle_swim_alt', 'idle_swim_alt']);
    expect(all(bird, 'idle', true, duck)).toEqual(['paddle_swim', 'paddle_swim', 'paddle_swim', 'paddle_swim']);
    expect(all(bird, 'alert', false, duck)).toEqual(['alert_swim', 'alert_swim', 'alert_swim', 'alert_swim']);
    expect(all(bird, 'panic', true, duck)).toEqual(['run_swim', 'run_swim', 'run_swim_alt', 'run_swim_alt']);
  });
});

describe('a goose', () => {
  const goose = creature({ animationProfile: 'goose' }), land = { idle_side: 2, walk_side: 6, sleep_side: 8 };
  const all = (asset: LoadedAsset, inWater: boolean): string[] => ([['idle', false], ['idle', true], ['sleep', false]] as const)
    .map(([activity, moving]) => animal(asset, activity, 'left', 0, { moving, inWater, presentation: goose }).group);

  it('lies in the water, and stands on the bank', () => {
    const asset = strip('goose', { frames: { ...land, idle_swim: 2, paddle_swim: 4, swim_side: 8, alert_side: 2 } });
    expect(all(asset, true)).toEqual(['idle_swim', 'paddle_swim', 'swim_side']);
    expect(all(asset, false)).toEqual(['idle_side', 'walk_side', 'sleep_side']);
  });

  it('keeps its older pictures without any for the water', () => {
    expect(all(strip('goose', { frames: land }), true)).toEqual(['idle_side', 'walk_side', 'sleep_side']);
  });
});

describe('a snail', () => {
  it('creeps into its shell to sleep, whichever way it looks', () => {
    const snail = creature({ animationProfile: 'snail' }), four = (name: string): Record<string, number> => ({ [`${name}_side`]: 2, [`${name}_down`]: 2, [`${name}_up`]: 2 });
    const show = (asset: LoadedAsset): string[] => (['left', 'down', 'up'] as const).map((facing) => animal(asset, 'sleep', facing, 0, { presentation: snail }).group);
    expect(show(strip('snail', { frames: { ...four('idle'), ...four('sleep'), ...four('alert') } }))).toEqual(['sleep_side', 'sleep_down', 'sleep_up']);
    expect(show(strip('snail', { frames: four('idle') }))).toEqual(['idle_side', 'idle_down', 'idle_up']);
  });
});

describe('somebody with a trade', () => {
  const standing = { idle_down: 4, idle_right: 4, idle_up: 4, walk_down: 6, walk_right: 6, walk_up: 6 }, work = { work_down: 6, work_right: 6, work_up: 6 };
  const art = { missingItem: strip('missing', { frames: { base: 1 } }) } as unknown as OverworldArt;
  const person = { id: 'npc:made_up_smith', actorAsset: 'made_up_smith' } as unknown as Parameters<typeof loadAuthoredNpcArt>[1] extends Iterable<infer T> ? T : never;
  const smith = strip('smith', { frames: { ...standing, ...work }, fps: { work_down: 4, work_right: 4, work_up: 4 } });
  const show = async (asset: LoadedAsset, activity: string, facing: Direction, clock = 0, moving = false): Promise<Shown> => {
    await loadAuthoredNpcArt(art, [person], async () => asset);
    return shown(asset, (on) => drawOverworldMerchant(on, art, 40, 40, facing, moving, clock, 0, 0, 1, 'made_up_smith', activity, false));
  };

  it('works at their place, turned the way they stand, at the speed of the work', async () => {
    expect((await show(smith, 'working', 'down')).group).toBe('work_down');
    expect((await show(smith, 'working', 'up')).group).toBe('work_up');
    for (const facing of ['left', 'right'] as const) expect((await show(smith, 'working', facing)).group).toBe('work_right');
    expect((await show(smith, 'working', 'down', 4)).picture).toBe(2);
  });

  it('stands and walks at all other times', async () => {
    for (const activity of ['idle', 'waiting', 'break', 'home', 'sleep', 'blocked']) expect((await show(smith, activity, 'down')).group).toBe('idle_down');
    expect((await show(smith, 'walking', 'down', 0, true)).group).toBe('walk_down');
    expect((await show(smith, 'working', 'down', 0, true)).group).toBe('walk_down');
  });

  it('talks with their hands if there are pictures of that', async () => {
    const child = strip('child', { frames: { ...standing, talk_down: 6, talk_right: 6, talk_up: 6 }, fps: { talk_down: 8, talk_right: 8, talk_up: 8 } });
    expect((await show(child, 'talk', 'down')).group).toBe('talk_down'); expect((await show(child, 'talk', 'left')).group).toBe('talk_right');
    expect((await show(child, 'talk', 'down', 0, true)).group).toBe('walk_down'); expect((await show(smith, 'talk', 'down')).group).toBe('idle_down');
  });
  it('sits, plays, runs and lies on a bedroll, if there are pictures of that', async () => {
    const three = (kind: string) => ({ [`${kind}_down`]: 6, [`${kind}_right`]: 6, [`${kind}_up`]: 6 }), child = strip('child', { frames: { ...standing, ...three('run'), ...three('sit'), ...three('play'), lie_down: 4 } });
    const group = async (activity: string, facing: Direction, moving = false) => (await show(child, activity, facing, 0, moving)).group;
    expect([await group('sit', 'down'), await group('eat', 'left'), await group('play', 'up'), await group('sleep', 'left')]).toEqual(['sit_down', 'sit_right', 'play_up', 'lie_down']);
    expect([await group('running', 'left', true), await group('walking', 'left', true), await group('running', 'left')]).toEqual(['run_right', 'walk_right', 'idle_right']);
    for (const activity of ['sit', 'play', 'sleep']) expect((await show(smith, activity, 'down')).group).toBe('idle_down');
    expect((await show(smith, 'running', 'down', 0, true)).group).toBe('walk_down');
  });
  it('stands at their place without pictures of the work', async () => {
    expect(await show(strip('clerk', { frames: standing }), 'working', 'down', 5)).toEqual({ group: 'idle_down', picture: 1 });
  });

  it('has a head for the pillow only with a picture of it, and it breathes at its own speed', async () => {
    const asleep = strip('sleeper', { frames: { ...standing, sleep_down: 2 }, fps: { sleep_down: .5 } });
    const inBed = async (asset: LoadedAsset, clock: number): Promise<boolean> => {
      await loadAuthoredNpcArt(art, [person], async () => asset);
      return drawOverworldSleeper(context, art, 'made_up_smith', 40, 40, clock, 0, 0, 1);
    };
    expect([await inBed(asleep, 0), await inBed(smith, 0)]).toEqual([true, false]);
    expect(drawOverworldSleeper(context, art, 'nobody', 40, 40, 0, 0, 0, 1)).toBe(false);
    await inBed(asleep, 0);
    expect([0, 15, 16, 31, 32].map((clock) => shown(asleep, (on) => drawOverworldSleeper(on, art, 'made_up_smith', 40, 40, clock, 0, 0, 1))))
      .toEqual([0, 0, 1, 1, 0].map((picture) => ({ group: 'sleep_down', picture })));
    expect((await show(asleep, 'sleep', 'down')).group).toBe('idle_down');
  });
});
