import { HEARTH_FURNISHING_CATEGORIES } from './hearth-furnishing-categories.js';
import type { QuestItemRequirement, QuestObjectiveDefinition } from './quests.js';

export function validateItemRequirements(
  requirements: readonly QuestItemRequirement[],
  path: string,
): string[] {
  const errors: string[] = [];
  if (requirements.length === 0) errors.push(`${path} must contain at least one item`);
  const kinds = new Set<string>();
  for (const [index, requirement] of requirements.entries()) {
    const itemPath = `${path}[${index}]`;
    if (requirement.itemKind.trim().length === 0) errors.push(`${itemPath}.itemKind must not be empty`);
    if (!Number.isSafeInteger(requirement.count) || requirement.count <= 0) {
      errors.push(`${itemPath}.count must be a positive safe integer`);
    }
    if (kinds.has(requirement.itemKind)) errors.push(`${path} repeats item ${requirement.itemKind}`);
    kinds.add(requirement.itemKind);
  }
  return errors;
}

/** The rules one goal must keep by itself, wherever it stands. */
export function validateQuestObjective(objective: QuestObjectiveDefinition): readonly string[] {
  const errors: string[] = [], path = `objective ${objective.id || '<empty>'}`;
  if (objective.label.trim().length === 0) errors.push(`${path} label must not be empty`);
  if (objective.kind === 'collect') {
    errors.push(...validateItemRequirements(objective.items, `${path}.items`));
  } else if (objective.kind === 'equipment') {
    if(!['weapon','body'].includes(objective.category))errors.push(`${path}.category is invalid`);
  } else if (objective.kind === 'furnishing') {
    if(!HEARTH_FURNISHING_CATEGORIES.includes(objective.category))errors.push(`${path}.category is invalid`);
  } else if (objective.kind === 'location') {
    if (!Number.isInteger(objective.spaceId) || objective.spaceId < 0 || objective.spaceId > 0xffff) {
      errors.push(`${path}.spaceId must be a u16`);
    }
    if (![objective.x, objective.y].every(Number.isSafeInteger)) {
      errors.push(`${path} position must use safe fixed-point integers`);
    }
    if (!Number.isSafeInteger(objective.radiusFixed) || objective.radiusFixed <= 0) {
      errors.push(`${path}.radiusFixed must be a positive safe integer`);
    }
  } else if (objective.kind === 'talk' || objective.kind === 'give') {
    if (objective.npcIds.length === 0 || objective.npcIds.some((npcId) => npcId <= 0n)) {
      errors.push(`${path}.npcIds must contain positive NPC ids`);
    }
    if (new Set(objective.npcIds).size !== objective.npcIds.length) {
      errors.push(`${path}.npcIds must not contain duplicates`);
    }
    if (!Number.isSafeInteger(objective.count) || objective.count <= 0) {
      errors.push(`${path}.count must be a positive safe integer`);
    }
    if (objective.kind === 'give' && objective.itemKind.trim().length === 0) errors.push(`${path}.itemKind must not be empty`);
  } else if (objective.kind === 'action') {
    if (objective.actionKind.trim().length === 0) errors.push(`${path}.actionKind must not be empty`);
    if (!Number.isSafeInteger(objective.count) || objective.count <= 0) {
      errors.push(`${path}.count must be a positive safe integer`);
    }
  } else {
    if (objective.statisticKind.trim().length === 0) errors.push(`${path}.statisticKind must not be empty`);
    if (objective.count <= 0n) errors.push(`${path}.count must be positive`);
  }
  return errors;
}
