export interface FarmActionPromptState {
  readonly targeted: boolean;
  readonly selectedTool: 'cultivate' | 'water' | 'dig' | null;
  /** What a shovel would bring up from the targeted tile. */
  readonly digGround?: 'sand' | 'clay' | null;
  readonly seedSelected: boolean;
  readonly compostSelected?: boolean;
  readonly cropComposted?: boolean;
  /** What planting the selected tree seed or cutting says (`treePlantingPrompt`); null for a seed of the field. */
  readonly treePlanting: string | null;
  /** Why the selected seed cannot go into the ground here. */
  readonly seedRefusal?: 'crop_needs_daylight' | 'crop_needs_darkness' | null;
  readonly underground?: boolean;
  readonly soilExists: boolean;
  readonly soilWatered: boolean;
  readonly cropName: string | null;
  readonly cropMature: boolean;
  readonly cropWatered: boolean;
  /** A night crop by day. */
  readonly cropAsleep?: boolean;
  /** The tool in hand does not reach the tile: the key would do nothing. */
  readonly outOfReach?: boolean;
}

/** Keeps the displayed farm action aligned with the input path. Tool actions
 * take priority over passive crop status so selecting a watering can always
 * exposes the action that F or a primary pointer press will perform. Harvest
 * is an inventory collection interaction and therefore uses E. */
export function farmActionPrompt(state: FarmActionPromptState): string | null {
  const prompt = promptInReach(state);
  return state.outOfReach === true && prompt?.startsWith('[F] ') === true
    ? `Step closer to ${prompt[4]!.toLowerCase()}${prompt.slice(5)}` : prompt;
}

function promptInReach(state: FarmActionPromptState): string | null {
  if (!state.targeted) return null;
  const cropName = state.cropName ?? null;
  if (state.compostSelected) {
    if (cropName === null) return 'Target a growing crop';
    if (state.cropComposted) return `${cropName} already composted`;
    if (state.cropMature) return `[E] Harvest ${cropName}`;
    return `[F] Compost ${cropName} (+25% growth, once per planting)`;
  }
  if (state.selectedTool === 'dig') {
    return state.digGround ? `[F] Dig ${state.digGround}` : null;
  }
  if (state.selectedTool === 'water') {
    if (!state.soilExists) return 'Till soil before watering';
    if (state.soilWatered) return `${cropName ?? 'Soil'} already watered`;
    return `[F] Water ${cropName ?? 'soil'}`;
  }
  if (state.selectedTool === 'cultivate' && cropName !== null) return `[F] Dig up ${cropName}`;
  if (cropName !== null) {
    if (state.cropMature) return `[E] Harvest ${cropName}`;
    return `${cropName} ${!state.cropWatered ? 'needs water' : state.cropAsleep ? 'grows only at night' : 'growing'}`;
  }
  if (state.seedSelected && state.seedRefusal) return state.seedRefusal === 'crop_needs_darkness' ? 'Plant this in your cellar, without light' : 'This needs daylight';
  if (state.seedSelected && state.treePlanting !== null) return state.treePlanting;
  if (state.seedSelected) return state.soilExists ? '[F] Plant seeds' : 'Till soil before planting';
  if (state.selectedTool === 'cultivate') return state.soilExists ? state.underground ? '[F] Level the soil' : '[F] Restore grass' : '[F] Till soil';
  return null;
}
