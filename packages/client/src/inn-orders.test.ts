import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { expect, it, vi } from 'vitest';
import { encodeInnServiceNotice } from '../../sim/src/living/inn-service.js';
import { contractMarker, type Offer } from '../../sim/src/living/shortage-contracts.js';
import { measurePixelText, setPixelTextDensity } from '../../ui/src/pixel-ui.js';
import { WorkDesk } from './inn-orders.js';
import { sampleProjection } from './inn-service.fixture.js';
import { mealNote } from './supper-words.js';
import { townStores, workCart, workPlaces, workSupper } from './work-board-model.js';

const registry = bootstrapContentRegistry();
/** Copied from the board that `innBoard` of the world writes on its first day. */
const NOTICE = `Nell’s supper · 30 bronze · supper/1 offered${'  '}
Orchard tea 4/12 · 3 brewing · cook needed from tick 900 · Merchant · apples 5 · pears 0
Landing 6/6 raw fish · kitchen 0 raw · 0 cooked · 3 served · 380 bronze
Landing needs fish
merchant buying 2 carrot_seeds · 10 bronze until tick 18200
Farm lunch · 10 bronze · lunch/2 assigned (yours) until tick 12000
farm:lunch 1/8 · preserved_carrot 0/8 · inn:pantry 2/8
Crops planted · allow 15 min · Lunch needed · 50 bronze
Last receipt supper/0 · 3 raw_fish · 30 bronze to you`;
const fish: Offer = { shortageId: 'supper/1', town: 'willowharbour', revision: 3, issuer: 'npc:willow_cook', business: 'inn', item: 'raw_fish', quantity: 3, deadlineTick: 12_000, budgetBronze: 30, kind: 'delivery',
  destination: 'kitchen', pickupSite: 'landing', status: 'open', actions: ['accept'], unlock: null };
const seeds: Offer = { ...fish, shortageId: 'seeds', issuer: 'npc:willow_storekeeper', business: 'merchant', item: 'carrot_seeds', kind: 'gathering', destination: 'farm', pickupSite: undefined };
type Shipment = { lotId: string; status: string; destination: string; atQuay?: boolean };
function village(offers: readonly Offer[] = [fish, seeds], at: readonly [number, number] = [204, 400], spaceId = 0, extra = '') {
  const network = { ownLocalStanding: () => [{ holder: 'willowharbour', word: 'Known' }], innBoard: { position: { spaceId, x: (at[0] + .5) * TILE_SIZE_FIXED, y: (at[1] + .5) * TILE_SIZE_FIXED }, board: { revision: 3, notice: '' } } as { position: { spaceId: number; x: number; y: number }; board: { revision: number; notice: string } } | null,
    shipment: null as Shipment | null, innOrder: vi.fn(async () => {}), shipFreight: vi.fn(async () => {}), view: () => ({ clock: { authorityTick: 100n }, content: { registry } }) };
  const hang = (next: readonly Offer[], revision: number) => { network.innBoard!.board = { revision, notice: NOTICE + extra + contractMarker + JSON.stringify({ offers: next }) }; };
  hang(offers, 3);
  return { network, hang, desk: new WorkDesk(network as never) };
}
const press = (desk: WorkDesk, label: string) => {
  const model = desk.model()!, all = [...model.jobs.flatMap(job => job.actions), ...(model.supper?.seats ?? []).flatMap(seat => seat.action ?? []), ...(model.cart?.actions ?? []), ...model.places.flatMap(place => place.actions)];
  const action = all.find(entry => entry.label === label); if (!action) throw new Error(`no "${label}" in ${all.map(entry => entry.label).join(', ')}`); return desk.act(action.id);
};

it('takes a job, puts one aside without a word to the world, and hands in with the answer of today', async () => {
  const { desk, network, hang } = village();
  await press(desk, 'Not for me');
  expect(network.innOrder).not.toHaveBeenCalled();
  expect(desk.model()!.jobs[0]).toMatchObject({ aside: true, actions: [{ label: 'Look again' }] });
  await press(desk, 'Look again'); await press(desk, 'Take it');
  expect(network.innOrder).toHaveBeenLastCalledWith('accept', 3);
  hang([{ ...fish, revision: 4, status: 'yours', actions: ['pickup', 'cancel'] }], 4);
  expect(desk.model()!.jobs[0]!.next).toBe('Next: collect it at the ferry landing.');
  await press(desk, 'Collect it');
  expect(network.innOrder).toHaveBeenLastCalledWith('dispatch', 4);
  hang([{ ...fish, revision: 5, status: 'yours', actions: ['complete', 'cancel'] }], 5);
  await press(desk, 'Hand it over');
  expect(network.innOrder).toHaveBeenLastCalledWith('receipt', 5);
  expect(desk.model()!.said).toEqual({ good: true, text: 'Thank you. You are paid.' });
});

it('asks the world once at a time and shows why it said no', async () => {
  const { desk, network } = village(); let answer: (error: Error) => void = () => {};
  network.innOrder.mockImplementation(() => new Promise((_done, no) => { answer = no; }));
  const first = press(desk, 'Take it'); expect(desk.model()!.busy).toBe(true); await press(desk, 'Take it');
  expect(network.innOrder).toHaveBeenCalledTimes(1);
  answer(new Error('Finish your current order')); await first;
  expect(desk.model()).toMatchObject({ busy: false, said: { good: false, text: 'Finish your current order' } });
  desk.forget(); expect(desk.model()!.said).toBeNull();
});

// BUG-207: "Ferry landing (204,400)".
it('names places by their names and never writes numbers of a map, ticks or orders', () => {
  const texts: string[] = [];
  for (const shipment of [null, ...['cart_in_transit', 'returning_by_cart', 'staged_at_quay', 'aboard_ship', 'delivered', 'cancelled'].map(status => ({ lotId: 'shipment/100', status, destination: 'cinderwake' }))]) for (const status of ['open', 'yours', 'returning', 'taken'] as const) {
    const { desk, network } = village([{ ...fish, status, actions: status === 'yours' ? ['pickup'] : [] }, seeds], [109, 445]); network.shipment = shipment;
    const model = desk.model()!;
    texts.push(model.title, model.cart?.text ?? '', ...model.jobs.flatMap(job => [job.title, job.way, job.asks, job.next ?? '', job.time ?? '']), ...model.places.flatMap(place => [place.name, ...place.actions.map(action => action.label)]), ...model.stores.flatMap(entry => [entry.name, entry.value]), ...model.news!);
  }
  for (const text of texts) { expect(text).not.toMatch(/\d+\s*,\s*\d+/u); expect(text).not.toMatch(/\btick\b|_|\w\/\d/u); expect(text).not.toMatch(/npc:|\{/u); }
  expect(texts).toContain('From the ferry landing to Nell’s kitchen');
});

it('writes the stores as names with numbers and keeps every line that means something', () => {
  const { stores, news } = townStores(NOTICE, registry), value = (name: string) => stores.find(entry => entry.name === name)?.value;
  expect(value('Raw fish at the ferry landing')).toBe('6 of 6'); expect(value('Money of the inn')).toBe('380 bronze'); expect(value('Orchard tea')).toBe('4 of 12');
  expect(value('Lunch for the inn')).toBe('10 bronze, your job, to be collected'); expect(value('Lunches at the farm')).toBe('1 of 8'); expect(value('Lunches at the inn')).toBe('2 of 8'); expect(value('Money of the farm')).toBe('50 bronze');
  expect(news).toEqual(['Tea: 3 cups are brewing.', 'The ferry landing needs fish.', 'The inn needs lunch.', 'The farm has planted. It takes 15 minutes.', 'Last delivery: 3 Raw Fish, 30 bronze to you.']);
  expect(townStores('Underfunded shifts (need 4 bronze each) · cook, guard', registry).news).toEqual(['Underfunded shifts (need 4 bronze each), cook, guard.']);
});

it('offers itself where there is work, and is quiet elsewhere', () => {
  const quiet = village([fish], [20, 20]); quiet.network.innBoard!.board.notice = quiet.network.innBoard!.board.notice.replace('(yours) ', '');
  expect(quiet.desk.offered).toBe(false);
  for (const at of [[204, 400], [128, 457], [165, 390], [109, 445]] as const) expect(village([], at).desk.offered, String(at)).toBe(true);
  expect(village([{ ...fish, status: 'yours', actions: ['complete'] }], [20, 20]).desk.offered).toBe(true);
  expect(village([fish], [204, 400]).desk.model()!.places.filter(place => place.here).map(place => place.id)).toEqual(['landing', 'anywhere']);
  const { desk, network } = village(); expect(desk.asks('npc:willow_cook')).toBe(true); expect(desk.asks('npc:willow_guard')).toBe(false); expect(desk.model('npc:willow_storekeeper')!.jobs[0]!.id).toBe('seeds');
  network.innBoard = null; expect(desk.offered).toBe(false); expect(desk.model()).toBeNull(); expect(desk.supper).toBeNull();
});

it('sends goods by cart from the stable, a step at a time', async () => {
  const { desk, network } = village([], [109, 445]);
  expect(desk.firstTab).toBe('cart'); await press(desk, 'Cinderwake');
  expect(network.shipFreight).toHaveBeenCalledWith('cinderwake', '');
  network.shipFreight.mockRejectedValueOnce(new Error('Visit the stable loading pad on foot.')); await press(desk, 'Bell Lake'); expect(desk.model()!.said).toEqual({ good: false, text: 'Stand close to Bramble, on foot' });
  for (const code of ['freight_unavailable', 'target_out_of_reach']) { network.shipFreight.mockRejectedValueOnce(new Error(code)); await press(desk, 'Bell Lake'); expect(desk.model()!.said!.text, code).not.toContain('_'); }
  network.innBoard!.position.x = 0; expect(desk.model()!.cart).toBeNull();
  network.shipment = { status: 'staged_at_quay', lotId: 'shipment/100', destination: 'cinderwake' };
  await press(desk, 'Load two apples');
  expect(network.shipFreight).toHaveBeenLastCalledWith('load', 'shipment/100');
  // Nothing can be done for the cart inside the inn, and a phone has no room for a fourth tab beside the supper.
  network.innBoard!.position.spaceId = 65520; expect(desk.model()!.cart).toBeNull(); network.innBoard!.position.spaceId = 0; expect(desk.model()!.cart).not.toBeNull();
  network.shipment = { ...network.shipment, status: 'recovered' }; expect(desk.model()!.cart).toBeNull();
});

it('shows supper only at the tables of the inn', async () => {
  const { desk, network } = village([], [0, 0], 65520, encodeInnServiceNotice({ ...sampleProjection('active'), revision: 3 }));
  const supper = desk.model('npc:willow_cook')!.supper!;
  expect(desk.firstTab).toBe('supper'); expect(supper.seats[0]).toMatchObject({ name: 'Table 1, seat 1', guest: expect.stringContaining('You'), eaten: 1, action: { label: 'Pay 20 bronze' } });
  await press(desk, 'Pay 20 bronze'); expect(network.innOrder).toHaveBeenLastCalledWith('service/pay/table-1-seat-1', 3);
  network.innBoard!.position.spaceId = 0; expect(desk.supper).toBeNull(); expect(desk.model()!.supper).toBeNull();
});

it('has a word short enough for the button of a small phone, for everything one can do', () => {
  setPixelTextDensity(1, 3); // The widest letters, on a phone 360 wide: 126 for a button, 6 of them free on both sides.
  try { for (const { short, label } of [...workPlaces(registry, () => true).flatMap(({ actions }) => actions).filter(({ bronze }) => bronze === undefined), ...['staged_at_quay', 'aboard_ship', 'delivered'].flatMap(status => workCart({ lotId: 'x', status, destination: 'cinderwake' }, true)!.actions)]) expect(measurePixelText(short ?? label, 1, 'bold'), short ?? label).toBeLessThanOrEqual(114); }
  finally { setPixelTextDensity(2, 1); }
});

it('tells of the supper in plain words, with nothing out of the books of the world', () => {
  const late = workSupper(sampleProjection('late_missed')), good = workSupper(sampleProjection('active'));
  expect(late.headline).toBe('The fish came late');
  expect(late.lines).toEqual(['You brought 3 fish, but too late. Only one could be cooked tonight. Two are kept for tomorrow.', 'Whoever gets no fish can have Farm Pantry Lunch.']);
  expect(late.dishes.map(({ note }) => note)).toEqual(['Kept for tomorrow', '2 left', '1 bowl left', 'None left']);
  expect(late.seats[1]).toMatchObject({ guest: 'A guest', state: 'Went home hungry' });
  // A chair with nobody's name on it may be taken, so it is not called booked.
  for (const { guest, state, action } of [...late.seats, ...good.seats]) if (guest === 'Nobody yet' && action?.label === 'Sit down') expect(state).toBe('Free');
  expect(good.headline).toBe('The fish came in time'); expect(good.lines).toEqual(['A neighbour brought 3 fish.']); expect(good.dishes[2]!.note).toBe('4 bowls left');
  for (const supper of [late, good]) for (const text of [supper.headline, supper.mood, ...supper.lines, ...supper.dishes.map(({ note }) => note), ...supper.seats.flatMap(({ guest, state, note }) => [guest, state, note ?? '']), ...supper.voices.flatMap(({ name, line }) => [name, line])]) {
    expect(text).not.toMatch(/alternate|carryover|cutoff|agreed|emergency|receipt|ledger|substitut|provenance|traced|shortfall/iu); expect(text).not.toMatch(/\w\/\w|_|\{|\b1 (?:bowls|cups|guests)\b/u); }
  expect(workSupper(sampleProjection('active'), 'npc:willow_innkeeper').voices[0]!.line).toBe('One place has to be cleared before we close.');
});

it('makes a line for a guest out of a line of the book of receipts', () => {
  expect(mealNote('Roast Harbour Fish with Orchard Tea (+4b) traced to delivery willowharbour/supper/0/1/6536, hauled by A neighbour for 30 bronze, cooked on the hearth, served by the kitchen, and paid 20 bronze by you.')).toBe('You paid 20 bronze. The fish came with A neighbour.');
  expect(mealNote('Farm Pantry Lunch substituted from Otto’s farm pantry (x/1), served by the kitchen, and paid 27 bronze by a guest.')).toBe('A guest paid 27 bronze. It came from the farm.');
});
