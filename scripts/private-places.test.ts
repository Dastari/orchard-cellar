import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, bootstrapContentRows, contentDefinitionsHash } from '@orchard/sim';
import { parsePrivatePlace } from '@orchard/sim/private-places';
import { openTile, sample, samplePlaces, second } from '@orchard/sim/private-places-fixture';
import { placesBeside, placesToSend, readPlaceFolder, registryOfRows, sendPlaces } from './private-places.js';

const open = bootstrapContentRegistry(), at = openTile(open), both = { 'a.json': sample(at), 'b.json': second() }, made: string[] = [];
afterEach(async () => { for (const folder of made.splice(0)) await rm(folder, { recursive: true }); });
const git = (folder: string, ...args: string[]) => execFileSync('git', ['-C', folder, '-c', 'user.name=Sample', '-c', 'user.email=sample@example.invalid', '-c', 'commit.gpgsign=false', ...args]);
/** A private repository with a folder of made-up places, pushed to another one beside it. */
async function repository(files: Readonly<Record<string, unknown>>) {
  const root = await mkdtemp(join(tmpdir(), 'orchard-private-places-')); made.push(root);
  const clone = join(root, 'clone'), folder = join(clone, 'rooms');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(root, 'far')]); execFileSync('git', ['clone', '-q', join(root, 'far'), clone], { stdio: 'ignore' }); await mkdir(folder);
  const write = async (name: string, value: unknown) => { await writeFile(join(folder, name), typeof value === 'string' ? value : JSON.stringify(value)); };
  const commit = () => { git(clone, 'add', '-A'); git(clone, 'commit', '-qm', 'Places'); }, push = () => { git(clone, 'push', '-q', '-u', 'origin', 'HEAD:main'); };
  for (const [name, value] of Object.entries(files)) await write(name, value);
  commit(); push();
  return { clone, folder, write, commit, push };
}

describe('the folder of private places', () => {
  it('is read whole, once it is committed and pushed', async () => {
    const { folder, write, commit, push } = await repository(both);
    expect(await placesToSend(folder, open)).toEqual(samplePlaces(open)); expect(await placesToSend(folder, registryOfRows(bootstrapContentRows()))).toHaveLength(2);
    await write('b.json', { ...second(), name: 'Sample Three' }); await expect(placesToSend(folder, open)).rejects.toThrow('not_committed');
    commit(); await expect(placesToSend(folder, open)).rejects.toThrow('private_places_are_not_pushed'); push(); expect((await placesToSend(folder, open))[1]!.name).toBe('Sample Three');
  });
  it('says nothing of a place when something is wrong', async () => {
    const { folder } = await repository({ 'a.json': sample(at) }), refused = await placesToSend(folder, open).then(() => '', (error: Error) => error.message);
    expect(refused).toBe('private_places_do_not_fit'); expect(refused).not.toContain('sample');
    const broken = await repository({ 'a.json': sample(at), 'secret_name.json': '{ "name": "Sample' });
    await expect(readPlaceFolder(broken.folder)).rejects.toThrow(/^private_place_unreadable$/u);
  });
  it('reads the committed sibling only and distinguishes no folder from an empty one', async () => {
    const { clone, folder, write, commit, push } = await repository(both);
    const quests = join(clone, 'quests'), rows = bootstrapContentRows();
    await mkdir(quests);
    expect(await placesBeside(undefined, rows)).toBeNull();
    expect(await placesBeside(quests, rows)).toEqual(samplePlaces(open));
    await write('.keep', '');
    await Promise.all(['a.json', 'b.json'].map(file => rm(join(folder, file))));
    commit(); push();
    expect(await placesBeside(quests, rows)).toEqual([]);
    await rm(folder, { recursive: true });
    expect(await placesBeside(quests, rows)).toBeNull();
  });
  it('keeps drafts out of the release and explains an incomplete route without identifying a room', async () => {
    const { folder, write, commit, push } = await repository(both);
    await mkdir(join(folder, 'drafts'));
    await write('drafts/unfinished.json', '{');
    commit(); push();
    expect(await placesToSend(folder, open)).toEqual(samplePlaces(open));
    await write('a.json', { ...sample(at), portals: sample(at).portals.slice(2) });
    commit(); push();
    await expect(placesToSend(folder, open)).rejects.toThrow('a way in from the open world and a way back');
  });
  it('never lies in a public repository', async () => {
    const { clone, folder } = await repository(both); await mkdir(join(clone, 'packages/assets/content'), { recursive: true }); await writeFile(join(clone, 'packages/assets/content/quests.json'), '[]');
    await expect(placesToSend(folder, open)).rejects.toThrow('in_public_repository');
  });
  it('goes to the world only when the world has something else', async () => {
    let held = contentDefinitionsHash([]); const places = samplePlaces(open);
    const publishPrivatePlaces = vi.fn(({ places: source }: { places: string }) => { held = contentDefinitionsHash((JSON.parse(source) as object[]).map(parsePrivatePlace)); return Promise.resolve(true); });
    const world = { procedures: { readPrivatePlacesHash: () => Promise.resolve(held), publishPrivatePlaces } };
    expect(await sendPlaces(world, places)).toBe('sent'); expect(await sendPlaces(world, places)).toBe('same'); expect(publishPrivatePlaces).toHaveBeenCalledOnce();
    publishPrivatePlaces.mockImplementation(() => Promise.resolve(true)); await expect(sendPlaces(world, [])).rejects.toThrow('private_places_differ_after_sending');
  });
});
