import {expect,it,vi} from 'vitest';
import {UiRoot} from '../runtime/root.js';
import {uiStatistics} from './statistics.js';
it('opens the Records chapter, keeps rows live through counter ticks and exposes book navigation',()=>{
  const navigate=vi.fn(), close=vi.fn(), root=new UiRoot({scale:1});root.resize(640,480);
  const statistics=[{statisticKind:'time_played',subjectKind:'',value:20n},...Array.from({length:12},(_,index)=>({statisticKind:'items_obtained',subjectKind:`item_${index}`,value:12345678901234567890n}))];
  const frame=uiStatistics({model:{statistics},onNavigate:navigate,onClose:close,page:{width:200,height:248,single:false}});root.mount(frame);root.arrange();
  const nodes=()=>{root.arrange();return root.entries().map(e=>e.element);};
  const node=(id:string)=>nodes().find(n=>n.id===id)!;
  expect(node('game.statistics.host').kind).toBe('statistics-screen');
  expect(node('statistics.title').label).toMatch(/^Records, \d+ medals won$/);expect(node('statistics.rows').label).toBe('About you');
  const crafting=node('statistics.category.crafting');root.focus.set(crafting,'keyboard');root.key({key:'Enter'});
  expect(node('statistics.rows').label).toBe('Crafting');
  expect(root.focus.current?.id).toBe('statistics.category.crafting');
  const row=node('statistics.record:items_obtained:item_0');expect(row.label).toBe('Items Obtained: Item 0 12,345,678,901,234,567,890, all won');
  frame.updateStatistics({statistics:statistics.map(entry=>({...entry,value:entry.value+1n}))});
  expect(node('statistics.record:items_obtained:item_0')).toBe(row);expect(row.label).toBe('Items Obtained: Item 0 12,345,678,901,234,567,891, all won');
  expect(node('statistics.rows').label).toBe('Crafting');
  root.focus.set(node('book.tab.quests'),'keyboard');root.key({key:'Enter'});expect(navigate).toHaveBeenCalledWith('quests');
  root.key({key:'Escape'});expect(close).toHaveBeenCalledOnce();root.dispose();
});

it('shows the medals won lately, newest first, and what is nearest to its next one', async () => {
  const { bootstrapContentRegistry, playerStatisticDefinition } = await import('@orchard/sim'), contentRegistry = bootstrapContentRegistry();
  const goals = (kind: string) => playerStatisticDefinition(kind)!.milestones, harvest = goals('crops_harvested'), items = goals('items_obtained');
  const root = new UiRoot({ scale: 1 }); root.resize(640, 480);
  const frame = uiStatistics({ page: { width: 280, height: 248, single: false }, model: { contentRegistry, now: 20n * 3600n * 50n, statistics: [
    { statisticKind: 'crops_harvested', subjectKind: 'strawberry', value: harvest[1]! - 1n }, { statisticKind: 'items_obtained', subjectKind: 'wood', value: items[0]! }, { statisticKind: 'connections_opened', subjectKind: '', value: 1n }],
    milestones: [{ statisticKind: 'crops_harvested', subjectKind: 'strawberry', threshold: harvest[0]!, achievedTick: 20n },
      // Two medals of one record: only the newest has a line.
      { statisticKind: 'items_obtained', subjectKind: 'wood', threshold: 0n, achievedTick: 20n * 3600n * 46n }, { statisticKind: 'items_obtained', subjectKind: 'wood', threshold: items[0]!, achievedTick: 20n * 3600n * 47n },
      // A visit is counted, but it is no deed; and a medal without its record is not shown.
      { statisticKind: 'connections_opened', subjectKind: '', threshold: 1n, achievedTick: 900n }, { statisticKind: 'items_obtained', subjectKind: 'gone', threshold: 1n, achievedTick: 900n }] } });
  root.mount(frame); root.arrange(); const labels = (from: string) => root.entries().map(({ element }) => element).filter(({ id }) => new RegExp(`^${from}\\.\\d$`, 'u').test(id)).map(({ label }) => label);
  const won = labels('statistics\\.lately'); expect(won).toHaveLength(2); expect(won[0]).toContain('Wood'); expect(won[0]).toContain('3 hours ago'); expect(won[1]).toContain('Strawberry');
  expect(labels('statistics\\.near')[0]).toContain(`Strawberry, ${harvest[1]! - 1n} of ${harvest[1]!}`);
  root.dispose();
});

it('writes a sum of coins without the coins that are not in it', () => {
  const root = new UiRoot({ scale: 1 }); root.resize(640, 480);
  root.mount(uiStatistics({ page: { width: 280, height: 248, single: false }, model: { statistics: [{ statisticKind: 'bronze_earned', subjectKind: '', value: 82_300n }] } })); root.arrange();
  expect(root.entries().find(({ element }) => element.id === 'statistics.near.0')!.element.label).toBe('Bronze Earned, 8g 23s of 10g'); root.dispose();
});

it('keeps the counters of the house out of the book, and gives a player who has just begun three medals to go after', () => {
  const root = new UiRoot({ scale: 1 }); root.resize(640, 480);
  const frame = uiStatistics({ page: { width: 280, height: 248, single: false }, model: { statistics: [...['connections_opened', 'world_entries', 'character_names_chosen', 'admin_teleports', 'time_played'].map(statisticKind => ({ statisticKind, subjectKind: '', value: 1n })), { statisticKind: 'items_dropped', subjectKind: 'wood', value: 1n }] } });
  root.mount(frame); const labels = (from: string) => { root.arrange(); return root.entries().map(({ element }) => element).filter(({ id }) => id.startsWith(from)).map(({ label }) => label); };
  expect(labels('statistics.record:')).toHaveLength(1); expect(labels('statistics.record:')[0]).toMatch(/^Time Played/u);
  expect(labels('statistics.near.')).toEqual(['Crops Harvested, 0 of 1', 'Fish Caught, 0 of 1', 'Items Crafted, 0 of 1']);
  // What is begun stands first, and only the places that are left are filled.
  frame.updateStatistics({ statistics: [{ statisticKind: 'crops_harvested', subjectKind: 'carrot', value: 4n }, { statisticKind: 'enemies_defeated', subjectKind: 'skeleton', value: 8n }] });
  expect(labels('statistics.near.')).toEqual(['Enemies Defeated, Skeleton, 8 of 10', 'Crops Harvested, Carrot, 4 of 10', 'Fish Caught, 0 of 1']); root.dispose();
});
