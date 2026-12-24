// Listening fixtures only. Times are seconds. Leave space between families.
export const groups = [
  ['01-field', 'step', ['grass', 'low', 'moss'], 0.51, 4],
  ['02-coast', 'step', ['blacksand', 'snowpack'], 0.56, 5],
  ['03-crossings', 'step', ['boards', 'oak', 'slab'], 0.51, 4],
  ['04-climb', 'swing', ['throw', 'haul', 'climb'], 0.92, 2],
  ['05-sailing', 'swing', ['sail', 'anchor', 'moor', 'glass'], 1.62, 2],
  ['06-garden', 'swing', ['gate', 'iron', 'flower', 'seat', 'oven'], 1.27, 2],
  ['07-works', 'machine', ['drive', 'lift', 'cart', 'brake'], 1.43, 2],
  ['08-pack', 'button', ['move', 'refuse'], 0.69, 3],
  ['09-rain', 'detail', ['roof'], 5.85, 2],
];

export function reel([name, action, clips, interval, count]) {
  const events = [];
  let time = 0.5;
  for (const recording of clips) {
    for (let i = 0; i < count; ++i) {
      const gain = recording === 'low' ? 0.32 : action === 'step' ? 0.72 : action === 'swing' ? 0.41 : 0.65;
      events.push([time, { action, recording, gain, occluded: recording === 'roof' }]);
      time += interval;
    }
    time += 0.89;
  }
  return { name, events, seconds: Math.ceil(time + 0.6) };
}

// Keep the same timing, mixer event, position and seed. In the scenes only
// the featured ambience changes, so footsteps serve as a fixed reference.
// Measured against the recorded takes in the default mix. Trim the featured
// take only. Footsteps, pauses, the room and the output gain remain identical.
export const trimDb = { evening: 3.16, surf: 2.0, stream: 4.85 };

export function compare(job, available, only) {
  const events = job.events.map(([time, event]) => {
    const key = event.recording;
    return [time, available.includes(key) && (!only || only === key)
      ? { ...event, recording: 'new_' + key, ...(only && key in trimDb
          ? { gain: (event.gain ?? 1) * 10 ** (trimDb[key] / 20) } : {}) } : event];
  });
  return [{ ...job, name: job.name + '-a' }, { ...job, name: job.name + '-b', events }];
}

export const scenes = [
  ['10-summer-evening', 'meadow', 20, 'crickets', 'evening'],
  ['11-black-sand', 'beach', 16, 'shore', 'surf'],
  ['12-cave-stream', 'cave', 11, 'river', 'stream'],
];

export function random(seed) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}
