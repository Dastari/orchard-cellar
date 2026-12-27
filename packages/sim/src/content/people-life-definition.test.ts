import { describe, expect, it } from 'vitest';
import { remarkFor, roundAt, type RemarkScene } from '../people-days.js';
import { parsePersonLifeFields, requireChildsDay } from './people-life-definition.js';

const stop = { tileX: 4, tileY: 5 };
const day = { rounds: [{ from: 6, to: 18, act: 'work', stops: [stop, { tileX: 9, tileY: 5, facing: 'left', act: 'talk' }] }, { from: 22, to: 6, act: 'sleep', stops: [stop] }],
  work: { act: 'stir', tool: { piece: 'camp_ladle' } }, remarks: [{ say: 'Good day.' }, { say: 'It pours.', weather: 'rain' }, { say: 'Late.', hours: { from: 21, to: 4 } }, { say: 'So many fish!', statistic: { kind: 'fish_caught', atLeast: 10 } }] };

describe('the days of people who live outdoors', () => {
  it('reads rounds, work and remarks, and fills in how long they stay', () => {
    const read = parsePersonLifeFields(day);
    expect(read.rounds![0]).toEqual({ from: 6, to: 18, act: 'work', stayTicks: 400, stops: [stop, { tileX: 9, tileY: 5, facing: 'left', act: 'talk' }] });
    expect(read.work).toEqual({ act: 'stir', tool: { piece: 'camp_ladle' } }); expect(read.remarks).toHaveLength(4);
    expect(parsePersonLifeFields({})).toEqual({});
    expect(parsePersonLifeFields({ beast: { kind: 'horse', pack: true } })).toEqual({ beast: { kind: 'horse', coat: 0, pack: true } });
  });
  it('refuses to have somebody at two places in one hour, over midnight too', () => {
    expect(() => parsePersonLifeFields({ rounds: [...day.rounds, { from: 5, to: 7, act: 'eat', stops: [stop] }] })).toThrow('two places at 5');
    expect(() => parsePersonLifeFields({ rounds: [...day.rounds, { from: 2, to: 3, act: 'eat', stops: [stop] }] })).toThrow('two places at 2');
  });
  it('reads the house a round is in, and has none of it for a child, who goes home by itself', () => {
    const { rounds } = parsePersonLifeFields({ rounds: [{ from: 5, to: 22, act: 'sleep', spaceId: 65491, stops: [stop] }] });
    expect(rounds![0]!.spaceId).toBe(65491); expect(parsePersonLifeFields(day).rounds![0]).not.toHaveProperty('spaceId');
    expect(() => parsePersonLifeFields({ rounds: [{ from: 5, to: 22, act: 'sleep', spaceId: 65536, stops: [stop] }] })).toThrow('spaceId');
    expect(() => requireChildsDay([{ from: 15, to: 17, act: 'talk', stayTicks: 400, spaceId: 65491, stops: [stop] }])).toThrow('goes home by itself');
  });
  it('refuses words it does not know', () => {
    expect(() => parsePersonLifeFields({ work: { act: 'juggle' } })).toThrow('$.work.act');
    expect(() => parsePersonLifeFields({ beast: { kind: 'dragon' } })).toThrow('$.beast.kind');
    expect(() => parsePersonLifeFields({ remarks: [{ say: 'Oh', wether: 'rain' }] })).toThrow('unknown field');
    expect(parsePersonLifeFields({ keepsOpening: true })).toEqual({ keepsOpening: true });
    expect(() => parsePersonLifeFields({ keepsOpening: false })).toThrow('$.keepsOpening');
    expect(() => parsePersonLifeFields({ rounds: [{ from: 0, to: 24, act: 'work', stops: [stop] }] })).toThrow('from 0 to 23');
  });
  it('finds the round of an hour; the hours between are spent at home', () => {
    const { rounds } = parsePersonLifeFields(day), home = { tileX: 1, tileY: 1 };
    expect(roundAt(rounds!, home, 23).act).toBe('sleep'); expect(roundAt(rounds!, home, 5).act).toBe('sleep'); expect(roundAt(rounds!, home, 6).act).toBe('work');
    expect(roundAt(rounds!, home, 19)).toMatchObject({ act: 'stand', stops: [home] });
  });
  it('says what fits the hour, the sky and what the player has done', () => {
    const remarks = parsePersonLifeFields(day).remarks!, scene: RemarkScene = { speaker: 'npc:a', hour: 12, weather: 'clear', season: 'spring', act: 'work', count: () => 0, finished: () => false, turn: 0 };
    const heard = (more: Partial<RemarkScene>) => new Set(Array.from({ length: 12 }, (_, turn) => remarkFor(remarks, { ...scene, ...more, turn })));
    expect(heard({})).toEqual(new Set(['Good day.']));
    expect(heard({ weather: 'rain' })).toEqual(new Set(['Good day.', 'It pours.']));
    expect(heard({ hour: 23, count: kind => kind === 'fish_caught' ? 10 : 0 })).toEqual(new Set(['Good day.', 'Late.', 'So many fish!']));
    expect(heard({ count: () => 9 })).toEqual(new Set(['Good day.']));
    expect(remarkFor([{ say: 'Rain only.', weather: 'rain' }], scene)).toBeUndefined();
  });
});
