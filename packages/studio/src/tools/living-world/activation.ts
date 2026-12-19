export type TownStatus = {
  generation: number;
  enabled: boolean;
  running: boolean;
  town: string;
  revision: number;
};
export type TownAction = {
  action: 'activate' | 'deactivate' | 'resume';
  target: string;
  revision: number;
  expectedGeneration: number;
};

const uint = (n: number) => Number.isInteger(n) && n >= 0 && n <= 0xffff_ffff;
export function townStatus(raw: string): TownStatus {
  const s: TownStatus = JSON.parse(raw);
  if (
    !s ||
    !uint(s.generation) ||
    !uint(s.revision) ||
    typeof s.town !== 'string' ||
    typeof s.enabled !== 'boolean' ||
    typeof s.running !== 'boolean' ||
    (s.running && !s.enabled) ||
    (s.generation === 0 ? s.enabled || s.town !== '' || s.revision !== 0 : !s.town || !s.revision)
  )
    throw Error('Invalid town schedule response');
  return s;
}

export function townActions(
  status: TownStatus,
  staged?: { town: { id: string }; revision: number },
): TownAction[] {
  const expectedGeneration = status.generation;
  const retained = { expectedGeneration, target: status.town, revision: status.revision };
  if (status.enabled) return [{ ...retained, action: 'deactivate' }];
  const actions: TownAction[] = [];
  if (status.town) actions.push({ ...retained, action: 'resume' });
  if (
    staged &&
    staged.town.id !== 'willowharbour' &&
    (status.town !== staged.town.id || status.revision !== staged.revision)
  )
    actions.push({
      expectedGeneration,
      target: staged.town.id,
      revision: staged.revision,
      action: 'activate',
    });
  return actions;
}

export async function applyTownAction(
  request: TownAction,
  send: (action: TownAction) => Promise<void>,
  read: () => Promise<string>,
) {
  await send(request);
  const status = townStatus(await read());
  const enabled = request.action !== 'deactivate';
  if (
    status.generation !== request.expectedGeneration + 1 ||
    status.town !== request.target ||
    status.revision !== request.revision ||
    status.enabled !== enabled ||
    status.running !== enabled
  )
    throw Error('Schedule changed or unavailable. Refresh before another action.');
  return status;
}
