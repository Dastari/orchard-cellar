import { hunt } from './shore-hunt.js';
/** A fresh local character per staged errand. Travel and supplies are test
 * fixtures. Only the client's normal dialogue and movement may advance a run.
 * LAND_LETTERS is the same private folder as for land-publish. Never log words. */
import { AUTHORITY_TICKS_PER_DAY, bootstrapContentRegistry, dayProgressAtClockTime, TILE_SIZE_FIXED } from '@orchard/sim';
import { BASE_BACKPACK_CAPACITY } from '../../packages/sim/src/item-containers.js';
import { HOTBAR_SLOT_COUNT } from '../../packages/sim/src/inventory-layout.js';
import { questOwnNpcId } from '../../packages/sim/src/content/quest-shown.js';
import type { QuestContentDefinition, QuestTalkContent } from '../../packages/sim/src/content/quest-definition.js';
import { readQuestFolder } from '../quest-letters.js';
import type { Stage, Traveller } from '../travel-connected.js';

const game = 'window.__orchardOverworld',
  snapshot = game + '.snapshot()';
const land = 'space:northern_lands';

// Work backwards from the requested ending, following the authored lines.
function choices(quest: QuestContentDefinition, ending: string) {
  const next = new Map<string, string | undefined>();
  const reached = new Set([ending]);
  for (let changed = true; changed;) {
    changed = false;
    for (const step of quest.stages) {
      if (reached.has(step.id)) continue;
      const line = step.lines.find((line) => reached.has(line.to));
      if (!line) continue;
      reached.add(step.id);
      next.set(step.id, line.trigger.kind === 'choice' ? line.trigger.choice : undefined);
      changed = true;
    }
  }
  if (!reached.has(quest.start)) throw Error('No way to the requested ending');
  return next;
}

async function play(stage: Stage, who: Traveller, quest: QuestContentDefinition, ending: string): Promise<void> {
  const plan = choices(quest, ending);
  const registry = bootstrapContentRegistry(),
    id = quest.id.slice('quest:'.length);
  const inspect = <T>(expression: string): Promise<T> => who.page.evaluate(expression);
  const run = () =>
    inspect<{ stage?: string; ended?: string; state?: string }>(`(() => {
    const world = ${snapshot}, key = row => row.questId === ${JSON.stringify(id)};
    const current = [...world.questRuns.values()].find(key);
    return {stage:current?.stage, ended:current?.ending, state:[...world.quests.values()].find(key)?.state};
  })()`);
  const go = async (x: number, y: number) => {
    await who.lever('space', land, x, y);
    await stage.sleep(250);
    await who.settled();
  };
  const choose = async (key: string) => {
    const answer = () => inspect(game + '.chooseDialogueOption(' + JSON.stringify(key) + ')');
    const before = await run();
    try {
      await answer();
    } catch (error) {
      if (!String(error).includes('inventory_full')) throw error;
      if ((await run()).stage !== before.stage) throw Error('Full bag changed quest progress', { cause: error });
      // Only drop filler, never materials collected for the current stage.
      for (let i = 3; i <= 6; i++) {
        await inspect(game + '.selectHotbar(' + i + ')');
        await stage.sleep(150);
        await inspect(game + '.dropSelected()');
        await stage.sleep(320);
      }
      await answer();
      console.log('Made room and retried', id);
    }
    await stage.sleep(250);
  };
  const fill = async (items: readonly { item: string; count: number }[]) => {
    if (items.length > BASE_BACKPACK_CAPACITY) throw Error('Too many goods for this trial');
    // Each fixture writes one distinct slot. Wait for the whole bag before talking.
    await Promise.all(
      Array.from({ length: BASE_BACKPACK_CAPACITY + HOTBAR_SLOT_COUNT }, async (_, i) => {
        const item = items[i],
          bag = i < BASE_BACKPACK_CAPACITY;
        await who.lever(bag ? 'bag' : 'hotbar', item?.item.slice(5) ?? 'stone', item?.count ?? 1, bag ? i : i - BASE_BACKPACK_CAPACITY);
      }),
    );
  };

  async function talk(target: QuestTalkContent, choice?: string) {
    const clock = target.conditions?.find((c) => 'timeOfDay' in c)?.timeOfDay;
    if (clock) {
      const calendarTick = BigInt(Math.round((3 + dayProgressAtClockTime((clock.fromMinute / 60 + 1) % 24)) * AUTHORITY_TICKS_PER_DAY));
      await stage.owner.world.connection.reducers.setWorldTime({
        calendarTick,
      });
      await stage.sleep(330);
    }
    let num: bigint;
    if (target.npc.startsWith('own:')) {
      num = questOwnNpcId(id, target.npc.slice(4));
      const p = await inspect<{ tileX: number; tileY: number } | undefined>(`${snapshot}.ownShown.find(o=>o.npcId===${num}n)`);
      if (!p) throw Error('Missing personal quest target');
      await go(p.tileX, p.tileY + 1);
    } else {
      const npc = registry.npcs.get(target.npc)!;
      num = BigInt(npc.runtimeId);
      await go(npc.home.tileX, npc.home.tileY);
      // The dawn sweep and a walk through a door can take a few seconds.
      await who.until('outside', `[...${snapshot}.npcs.values()].some(o=>o.id===${num}n && Number(o.spaceId)===1)`, 30_000);
      const p = await inspect<{ x: number; y: number } | undefined>(`[...${snapshot}.npcs.values()].find(o=>o.id===${num}n)`);
      if (!p) throw Error('Resident missing from yard');
      await go(Math.floor(p.x / TILE_SIZE_FIXED), Math.floor(p.y / TILE_SIZE_FIXED) + 1);
    }
    await inspect(game + '.interactNpc(' + num + 'n)');
    await stage.sleep(200);
    // A question can return to its opening page. Do not keep asking it.
    const asked = new Set<string>();
    for (let page = 0; page < 2 * target.pages.length + 2; page++) {
      const shown = await inspect<{
        node: string;
        ids: string[];
      } | null>(`(() => {
        const talk = ${snapshot}.questTalk;
        return talk && {node:talk.nodeId, ids:[...talk.menu,...(talk.page?.answers??[])].filter(a=>!a.lacks).map(a=>a.id)};
      })()`);
      if (!shown) throw Error('No active dialogue');
      const entry = 'quest/' + id + '/' + target.id;
      if (shown.ids.includes(entry)) {
        await choose(entry);
        continue;
      }
      const answers = target.pages.find((p) => p.id === shown.node.split('/')[3])?.answers;
      const next =
        answers?.find((a) => a.pulls && (a.pulls.kind !== 'choice' || a.pulls.choice === choice) && shown.ids.includes(a.id)) ??
        answers?.find((a) => !a.pulls && shown.ids.includes(a.id) && a.to && a.to !== 'menu' && !asked.has(shown.node + '/' + a.id));
      if (!next) throw Error('No available answer');
      asked.add(shown.node + '/' + next.id);
      await choose(next.id);
      if (next.pulls) return;
    }
    throw Error('No progress in dialogue');
  }

  // A previous scene may have ended after everyone had gone to bed.
  const noon = BigInt(Math.round((3 + dayProgressAtClockTime(12)) * AUTHORITY_TICKS_PER_DAY));
  await stage.owner.world.connection.reducers.setWorldTime({
    calendarTick: noon,
  });
  await fill([]);
  let rejoined = false;
  for (let step = 0; step < quest.stages.length + 3; step++) {
    const progress = await run();
    if (progress.state === 'turned_in' && progress.ended && rejoined) {
      if (progress.ended !== ending) throw Error('Reached a different ending');
      return;
    }
    const current = quest.stages.find((o) => o.id === progress.stage);
    if (current && !rejoined) {
      await who.page.reload({ waitUntil: 'domcontentloaded' });
      await who.settled();
      if ((await inspect(snapshot + '.identityHex')) !== who.identity || (await run()).stage !== current.id)
        throw Error('Lost quest on reconnect');
      rejoined = true;
    }
    const location = current?.goals.find((g) => g.kind === 'location');
    if (location && 'place' in location && location.place) {
      const { tileX, tileY } = registry.places.get(location.place)!.at;
      await go(tileX, tileY);
      await who.key('KeyS', 300);
      await stage.sleep(250);
      if ((await run()).stage !== current?.id) continue;
    }
    const fight = current?.goals.find((g) => g.kind === 'statistic');
    if (fight?.kind === 'statistic' && fight.place && current) {
      await hunt(stage, who, fight.place, fight.subjectKind, () => run().then((r) => r.stage !== current.id));
      continue;
    }
    const items = current?.goals.flatMap((g) => (g.kind === 'collect' ? g.items : [])) ?? [];
    if (items.length) await fill(items);
    const choice = current && plan.get(current.id);
    const target = current
      ? current.talks?.find((t) =>
          t.pages.some((p) => p.answers?.some((a) => a.pulls && (a.pulls.kind !== 'choice' || a.pulls.choice === choice))),
        )
      : quest.offer;
    if (!target) throw Error('No talk for this stage');
    await talk(target, choice);
  }
  throw Error('No completed ending');
}

export async function shoreTrial(stage: Stage) {
  const registry = bootstrapContentRegistry(),
    folder = process.env['LAND_LETTERS'];
  if (!folder) throw Error('LAND_LETTERS required');
  const all = await readQuestFolder(folder);
  const quests = [...registry.quests.values()].filter((q) => q.giver.startsWith('npc:shore_'));
  if (!quests.length) throw Error('No staged shore quests');
  const failures: string[] = [];
  const tag = Date.now().toString(36).slice(-4);
  const only = process.env['LAND_TRIALS']?.split(' ');
  const cases = quests.flatMap((q) =>
    q.endings.flatMap(({ id }, i) => {
      const key = q.id.slice(6) + '/' + id;
      return (only ? only.includes(key) : i === 0) ? [{ key, quest: q.id, ending: id }] : [];
    }),
  );
  if (!cases.length || (only && cases.length !== only.length)) throw Error('Unknown shore trial');
  for (const [index, { key, quest, ending }] of cases.entries()) {
    const who = await stage.join('Ada' + tag + index);
    const played = new Set<string>();
    const finish = async (id: string, goal?: string): Promise<void> => {
      if (played.has(id)) return;
      const written = all.find((row) => row.id === id);
      if (!written) throw Error('Missing private quest');
      for (const before of written.prerequisites ?? []) await finish(before);
      await play(stage, who, written, goal ?? written.endings[0]!.id);
      played.add(id);
      if (id !== quest) console.log('Prerequisite passed', id);
    };
    try {
      await finish(quest, ending);
      console.log('PASS', key);
    } catch (error) {
      failures.push(key);
      console.error('Failed shore trial', key, error instanceof Error ? error.message : 'unknown error');
    } finally {
      await who.page.context().close();
    }
  }
  if (failures.length) throw Error('Incomplete shore trials ' + failures.join(', '));
}
