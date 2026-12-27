import { chance } from './chance.js';
import { showLoad } from './ship-outfit.js';
import { cartOfHold } from './horse-carts.js';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as sim from '@orchard/sim';
import * as cells from './container-cells.js';
import * as filled from './filled-containers.js';
import { memoryTable, textOf as text, type Row, type WriteLog } from './memory-table.fixture.js';
import { checkManifest } from './player-freight.js';
import * as mail from './mail.js';
import * as parcels from './parcels.js';
import { learnRecipeOnce, recipeBookShows } from './known-recipes.js';
import { keepUntoldRecipes, registryOfMaker, tryPauseTicks, untoldRecipes } from './untold-recipes.js';
import { makePieces } from './trade-crafting.js';
import { ensureShipHold, ownHold, recoverShipCargo } from './ship-cargo.js';

/**
 * The storage of the world in memory: the real reducers of index.ts run against plain tables, each call as one
 * transaction. A test file that uses it mocks `spacetimedb/server` (`SenderError: Error`).
 */
export type { Row };
const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
/** The functions and reducers of index.ts by name, with everything else they call given from outside. */
export function authority(names: readonly string[], dependencies: Record<string, unknown>) {
  const definitions = names.map((name) => {
    for (const node of source.statements) {
      if (ts.isFunctionDeclaration(node) && node.name?.text === name) return node.getText(source).replace(/^export /u, '');
      if (!ts.isVariableStatement(node)) continue;
      const declaration = node.declarationList.declarations.find(({ name: id }) => id.getText(source) === name);
      if (declaration?.initializer === undefined || !ts.isCallExpression(declaration.initializer)) continue;
      return `const ${name} = ${declaration.initializer.arguments.find(ts.isArrowFunction)!.getText(source)};`;
    }
    throw new Error(`Missing authority ${name}`);
  });
  return new Function(...Object.keys(dependencies), ts.transpileModule(`${definitions.join('\n')}\nreturn {${names.join(',')}};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText)(...Object.values(dependencies)) as Record<string, (...input: unknown[]) => unknown>;
}

const identity = (hex: string) => ({ __identity__: BigInt(`0x${hex}`), toHexString: () => hex, isEqual: (other: { toHexString(): string }) => other.toHexString() === hex });
export type Who = ReturnType<typeof identity>;
export const alice = identity('a1'), bob = identity('b2');
export const registry = sim.bootstrapContentRegistry();
export const CHEST = 40n, FURNACE = 41n, BOAT = 99n;
export interface Stack { readonly itemKind: string; readonly quantity?: number; readonly contents?: bigint; readonly durability?: number; readonly lit?: boolean; readonly label?: string }
export const row = (stack: Stack) => ({ durability: 0, lit: true, quantity: 1, contents: undefined, ...stack });

export function storageWorld({ ship = false, aboard = ship, content = registry }: { readonly ship?: boolean; readonly aboard?: boolean; readonly content?: sim.ContentRegistry } = {}) {
  const land = { ready: 0, authorized: 0 };
  const statistics: Record<string, bigint> = {}, rest = { now: true }, bench = { missing: false, editor: false }, paid: Record<string, mail.BillsPaid[string]> = {};
  const byOwner = (found: Row) => found['identity'], byPlaceable = (found: Row) => found['placeableId'], byCarrier = (found: Row) => found['carriedBy'];
  const log: WriteLog = { done: 0, stopAt: null };
  const plain = (primary: string, indexes: Record<string, (found: Row) => unknown> = {}, unique: readonly string[] = []) => memoryTable(primary, indexes, unique, log);
  const db = {
    inventory_migration: plain('identity'), player_survival: plain('identity'), player_stats: plain('identity'), player_public: plain('identity'),
    player_seat: plain('identity'), rail_rider: plain('identity'), passage_rider: plain('identity'), rail_network: plain('spaceId'),
    player_container_cell: plain('id', { by_identity: byOwner, by_identity_container: found => [found['identity'], found['container']] }),
    placeable_container_cell: plain('id', { by_placeable: byPlaceable }), container: plain('id', { by_owner: found => found['owner'] }, ['number']),
    world_placeable_slot: plain('id', { by_placeable: byPlaceable }), placeable_container_copy: plain('placeableId'),
    world_placeable: plain('id', { by_carrier: byCarrier }), world_placeable_damage: plain('placeableId'), world_placeable_build: plain('placeableId'),
    object_lifecycle_state: plain('placeableId'), entity_timer: plain('id', { by_entity: found => found['entityId'] }), station_fire: plain('placeableId'),
    active_placeable: plain('identity', { by_placeable: byPlaceable }), active_chest: plain('identity'), player_position: plain('identity'),
    inventory_overflow: plain('id', { by_identity: byOwner }), inventory_overflow_retry: plain('identity'), inventory_cursor: plain('identity'),
    player_skill_node: plain('id', { by_identity: byOwner }), chance_key: plain('id'), world_clock: plain('id'), membership: plain('identity'), freight_lot: plain('id'),
    ship_hold: plain('id', { by_owner: found => found['owner'] }, ['boatId']), ship_outfit: plain('boatId'), world_npc: plain('id', { by_rider: found => found['rider'] }),
    world_item: plain('id'), player_trade_offer: plain('id', { by_trade: found => found['tradeId'] }), player_wallet: plain('identity'),
    letter: plain('id', { by_recipient: found => found['recipient'] }), mail_choice: plain('account'), mail_shut_out: plain('id', { by_account: found => found['account'] }),
    parcel: plain('id', { by_sender: found => found['sender'], by_recipient: found => found['recipient'] }),
    player_known_recipe: plain('id', { by_identity: byOwner }), player_industry: plain('identity'), untold_recipe: plain('id'), untold_try: plain('identity'),
    player_friend: plain('id', { by_asker: found => found['asker'], by_asked: found => found['asked'] }), account_active_character: plain('account'),
  };
  db.world_clock.insert({ id: 0, authorityTick: 10n });
  for (const who of [alice, bob]) {
    db.inventory_migration.insert({ identity: who, containerLayoutVersion: sim.CURRENT_CONTAINER_LAYOUT_VERSION });
    db.player_survival.insert({ identity: who, selectedSlot: 0, debugBackpackSlots: 0 });
    db.player_position.insert({ identity: who, spaceId: 0, x: 0, y: 0, chunkX: 0, chunkY: 0, facing: 'down', equippedKind: 'empty', equippedLit: true });
    db.player_stats.insert({ identity: who, healthCenti: 100 });
    db.player_public.insert({ identity: who, online: true });
  }
  const placed = (id: bigint, kind: string, more: Row = {}) => db.world_placeable.insert({
    id, kind, definitionId: `object:${kind}`, spaceId: 0, tileX: 0, tileY: 0, chunkX: 0, chunkY: 0, placedBy: alice, facing: 'down', open: false, lit: true,
    stateJson: '{}', carriedBy: undefined, barrelSealedTick: undefined, cookStartTick: undefined, smeltStartTick: undefined, processStartTick: undefined, ...more,
  });
  placed(CHEST, 'chest'); placed(FURNACE, 'furnace');
  if (ship) {
    db.world_npc.insert({ id: BOAT, kind: 'boat', spaceId: 0, x: 0, y: 0, health: 10, rider: aboard ? alice : undefined });
    db.ship_hold.insert({ id: 71n, boatId: BOAT, owner: alice, capacity: 8, cells: [], container: undefined });
  }
  const none = () => null, nothing = () => {};
  const first = (rows: Iterable<Row>) => [...rows][0] ?? null;
  const mounted = (_ctx: unknown, who: Who) => first((db.world_npc as unknown as { by_rider: { filter(id: unknown): Row[] } }).by_rider.filter(who));
  const api = authority([
    'loadOpenMenuInventory', 'writeOpenMenuInventory', 'loadPlayerInventory', 'writePlayerInventory', 'ensurePlaceableContainerCells', 'loadPlaceableCells',
    'loadPlaceableBuild', 'authoredPlaceableDefinition', 'genericPlaceableCapacity', 'genericChest', 'loadHearthStashBuild', 'equippedInventoryCapacity', 'deepPocketsRank',
    'playerSkillRanks', 'accessibleInventoryContainerCapacity', 'inventoryContainerCapacity', 'playerDebugBackpackSlots', 'withSenderErrors',
    'requirePlayerContainerCells', 'sameStoredStack', 'activeItemContainerContent', 'playerInventoryCursor', 'writePlayerInventoryCursor', 'storedStack',
    'storedDurability', 'storedLit', 'moveOpenMenuItem', 'inventoryCursorClick', 'inventoryCursorQuickCraft', 'inventoryCursorSwapHotbar', 'quickMoveMenuItem',
    'quickMoveAllMenuItems', 'distributeOpenMenuItem', 'sortMenuContainer', 'throwMenuItem', 'dropCursorStack', 'dropSelected', 'returnInventoryCursorToStorage',
    'stashOverflow', 'planPlayerOverflowDrain', 'applyPlayerOverflowDrain', 'putInventoryCell', 'writeInventorySlot', 'selectedInventorySlot',
    'hotbarAndBackpackCells', 'carriedCellsInSlotOrder', 'removePlayerCarriedItem', 'removePlayerBuildItem', 'carriedPickupContainer', 'gatherIntoPouch', 'insertPlayerCarriedItem',
    'setTradeOfferItem', 'insertEscrowStacksIntoInventory', 'tradeStack', 'tradeOfferId', 'carriedPlaceableFor',
    'carriedInventoryFor', 'carriedAmmunitionRows', 'cellsInReach', 'goodsInPouches', 'takeFromPouches', 'spendAmmunition', 'senderRests', 'goodsForBench', 'recordMadeByHand', 'makeFromBag', 'makerRegistry', 'recipeIsAllowed', 'craftFromGrid', 'craftInventoryRecipe', 'fillCraftingRecipe', 'makeAtStation', 'tryGoods', 'setUntoldRecipes', 'closeCrafting', 'merchantContent', 'itemsWithPlayer',
    'requirePostUser', 'sendParcel', 'takeParcel', 'payPost', 'sendLetter', 'openLetter', 'dropLetter', 'payLetterBill', 'shutOutWriter', 'letInWriter', 'setLettersFromFriendsOnly', 'packArms', 'unpackIntoArms', 'shipBeside', 'stowCarriedContainer', 'takeStowedContainer', 'takeWaitingChest',
  ], {
    ...sim, chance, ...cells, ...filled, ownHold, showLoad, showCartLoad: nothing, cartHoldNamed: () => null, cartOfHold, SenderError: Error, contentRegistry: () => content, isResting: () => rest.now, DEFAULT_BACKPACK_CAPACITY: sim.BASE_BACKPACK_CAPACITY, checkManifest, makePieces, recordCrafted: nothing, recipeBookShows,
    requireRecipeAllowed: () => { if (bench.missing) throw new Error('station_required'); }, requireContentEditor: () => { if (!bench.editor) throw new Error('content_editor_required'); },
    keepUntoldRecipes, registryOfMaker, tryPauseTicks, untoldRecipes, learnRecipeOnce,
    questServices: { statisticValue: (_ctx: unknown, _who: Who, kind: string, subject: string) => statistics[`${kind}:${subject}`] ?? 0n },
    // Nobody here has a skill, so every piece comes out as the recipe says.
    piecesOf: (_registry: unknown, recipe: unknown) => () => recipe, playerSkillRanks: () => ({}), hotWork: { now: () => 0n },
    riddenShipHold: (ctx: { sender: Who }) => mounted(ctx, ctx.sender) === null ? null : ownHold(db as never, ctx.sender as never, BOAT),
    spellSlotRestrictions: () => undefined, settleSpellSlots: nothing, requireAuthorizedSender: nothing, accountOf: (who: unknown) => who,
    requirePersistentInventoryAvailable: nothing, hearthStashSessionAvailable: () => true, activeHearthLobbyDefinition: () => ({ stashCapacity: 20 }),
    hearthStashFrameRestrictions: () => ({}), advancePlayerStats: () => ({ healthCenti: 100 }), sendParcelFor: parcels.sendParcel, takeParcelFor: parcels.takeParcel,
    accountByName: mail.accountByName, mailboxBeside: mail.mailboxBeside, writeLetter: mail.writeLetter, openLetterFor: mail.openLetter, dropLetterFor: mail.dropLetter, payLetterBillFor: mail.payLetterBill,
    shutOutWriterFor: mail.shutOutWriter, letWriterIn: mail.letWriterIn, setFriendsOnly: mail.setFriendsOnly, tellBillPaid: mail.tellBillPaid, billsPaid: paid,
    updateEquippedForIdentity: nothing, refreshSenderQuestsFromInventory: nothing,
    refreshPlayerQuests: nothing, resetTradeAcceptance: nothing, recordPlayerStatistic: nothing, mountedNpcFor: mounted,
    handsOccupiedFor: (_ctx: unknown, who: Who) => db.world_placeable.all().some(({ carriedBy }) => carriedBy !== undefined && text(carriedBy) === who.toHexString()),
    dropWorldItemStack: (_ctx: unknown, drop: Row) => db.world_item.insert({ id: 0n, ...drop }), nextActionStartedTick: () => 1n,
    parseDirection: () => 'down', itemDropPosition: () => ({ x: 0, y: 0 }), horseAllowedInSpace: () => true, isMountWithinReach: () => true, deckBetween: () => false,
    applyMountLifecycle: (_ctx: unknown, id: bigint) => db.world_npc.id.update({ ...db.world_npc.id.find(id)!, rider: undefined }),
    requireActiveTrade: () => ({ id: 'trade' }), PLAYER_TRADE_OFFER_SLOTS: 8, firstIndexRow: first, processorAdapterForPlaceableBehaviour: none, processorRuntimeForPlaceableBehaviour: none,
    requireLoanAccess: nothing, publicWorkshopOpen: () => true, reserveBatch: nothing,
    placeableFrameRestrictions: () => ({}), chestWithinReach: () => true, requireWorldModificationReady: () => { land.ready++; },
    requireWorldModificationAuthorized: () => { land.authorized++; }, cellarInterfaceForPlaceable: none,
    raisePlaceableSlotChangedEvent: nothing, syncGenericChestLegacyMirror: nothing, deleteGenericChestLegacyMirror: nothing,
  });
  const ctxFor = (who: Who) => ({ sender: who, timestamp: { microsSinceUnixEpoch: 1n }, db, senderAuth: { jwt: null }, connectionId: null });
  /** Runs as one transaction: an error takes back everything that was written. */
  const transaction = <T>(run: () => T): T => {
    const saved = Object.values(db).map(entry => entry.save());
    log.done = 0;
    try { return run(); } catch (error) {
      Object.values(db).forEach((entry, index) => entry.restore(saved[index]!));
      throw error;
    }
  };
  const call = (who: Who, name: string, ...input: unknown[]) => transaction(() => api[name]!(ctxFor(who), ...input));
  const put = (placeableId: bigint, index: number, stack: Stack) => db.placeable_container_cell.insert({ id: cells.placeableCellId(placeableId, index), placeableId, index, ...row(stack) });
  const everyStack = (): Row[] => [...db.player_container_cell.all(), ...db.placeable_container_cell.all(), ...db.inventory_cursor.all(), ...db.inventory_overflow.all(),
    ...db.world_item.all(), ...db.player_trade_offer.all(), ...db.parcel.all(), ...db.ship_hold.all().filter(hold => hold['container'] === undefined).flatMap(hold => hold['cells'] as Row[])];
  return {
    db, api, call, transaction, log, put, placed, land, /** What a character did so far, `<kind>:<subject>`. */ statistics, /** Whether the players rest. */ rest, /** Whether a recipe asks for a bench that is not here, and whether the caller may write content. */ bench, /** What a paid bill does, by the first part of its key. */ paid,
    give: (who: Who, container: sim.PlayerContainerId, index: number, stack: Stack) => db.player_container_cell.insert({ id: cells.playerCellId(who as never, container, index), identity: who, container, index, ...row(stack) }),
    open: (who: Who, placeableId: bigint) => { db.active_placeable.id.delete(who); db.active_placeable.insert({ identity: who, placeableId }); },
    hold: (who: Who, stack: Stack) => db.inventory_cursor.insert({ identity: who, ...row(stack) }),
    wait: (who: Who, stack: Stack) => db.inventory_overflow.insert({ id: 0n, identity: who, ...row(stack) }),
    /** A container with things in it that is no placed object: what the world stores for `contents`. */
    filled: (itemKind: string, number: bigint, goods: readonly Stack[]): Stack => {
      const kind = sim.runtimeItemContainerSize(content, itemKind) === 'small' ? 'pouch' : 'packed';
      db.container.insert({ id: 0n, number, kind, itemKind, owner: alice, stateJson: kind === 'pouch' ? '{}'
        : JSON.stringify({ kind: itemKind, definitionId: `object:${itemKind}`, facing: 'down', lit: true, stateJson: '{}' }) });
      goods.forEach((stack, index) => put(number, index, stack));
      return { itemKind, contents: number };
    },
    launch: () => transaction(() => ensureShipHold(db as never, BOAT, 'boat', alice as never)),
    sink: () => transaction(() => { recoverShipCargo(db as never, BOAT); db.world_npc.id.delete(BOAT); }),
    faults: () => filled.filledContainerFaults(db as never),
    /** Everything anybody has, wherever it lies, with the number of everything filled. */
    goods: () => everyStack().map(found => `${found['itemKind']}x${found['quantity']}${found['contents'] === undefined ? '' : `#${found['contents']}`}`).sort(),
    /** The same without the numbers: a chest that stands in the world counts as a chest. */
    count: () => {
      const totals: Record<string, number> = {};
      const add = (kind: unknown, many: unknown) => { totals[String(kind)] = (totals[String(kind)] ?? 0) + Number(many); };
      for (const found of everyStack()) add(found['itemKind'], found['quantity']);
      for (const { kind } of db.world_placeable.all()) add(kind, 1);
      return Object.fromEntries(Object.entries(totals).sort());
    },
  };
}
export type StorageWorld = ReturnType<typeof storageWorld>;
