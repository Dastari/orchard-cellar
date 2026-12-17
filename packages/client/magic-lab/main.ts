import { garden, render } from './scene.js';
import { spells, type Spell, type Point } from '../../sim/src/pixel-magic.js';
import { defaults } from '../../engine/src/pixel-magic.js';
const element = (id: string) => document.getElementById(id)!;
const canvas = document.querySelector('canvas')!;
const ctx = canvas.getContext('2d')!;
const styles = { fire: defaults('fire'), rain: defaults('rain'), wisp: defaults('wisp') };
const ids = Object.keys(styles) as Spell[];
let s = garden(),
  selected: Spell = 'fire',
  paused = false;
const keys = new Set<string>();
function select(id: Spell) {
  selected = id;
  for (const key of ids) element(key).setAttribute('aria-pressed', String(key === id));
  const palette = element('palette') as HTMLSelectElement;
  palette.value = styles[id].palette;
  palette.onchange = () => {
    styles[id].palette = palette.value as Spell;
  };
  for (const key of ['budget', 'spread', 'glow'] as const) {
    const input = element(key) as HTMLInputElement;
    input.value = String(styles[id][key]);
    const update = () => {
      styles[id][key] = input.valueAsNumber;
      input.previousElementSibling!.textContent = input.value;
    };
    input.oninput = update;
    update();
  }
  element('hint').textContent = {
    fire: 'Strike the bullseye and burn for 1.5 seconds. The rock blocks shots.',
    rain: 'Water a 3 × 3 patch of soil. Weather stays unchanged.',
    wisp: 'Walk with a floating light for 10 seconds.',
  }[id];
}
for (const id of ids) element(id).onclick = () => select(id);
select(selected);
element('restore').onclick = () => {
  styles[selected] = defaults(selected);
  select(selected);
};
element('save').onclick = () => {
  const a = document.createElement('a');
  a.download = 'magic-styles.json';
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(styles, null, 2)], { type: 'application/json' }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
function cast(p: Point = selected === 'rain' ? { x: 232, y: 136 } : { x: 256, y: 72 }) {
  if (selected !== 'wisp') s.caster.facing = p.x < s.caster.x ? -1 : 1;
  s.begin(selected, p);
}
let pointer: Point | undefined;
function project(e: PointerEvent) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) * 352) / r.width, y: ((e.clientY - r.top) * 192) / r.height };
}
canvas.onpointermove = (e) => {
  pointer = project(e);
};
canvas.onpointerleave = () => {
  pointer = undefined;
};
canvas.onpointerdown = (e) => {
  canvas.focus();
  cast(project(e));
};
function pause(value: boolean) {
  paused = value;
  element('pause').textContent = value ? 'Play' : 'Pause';
}
element('cast').onclick = () => cast();
element('pause').onclick = () => pause(!paused);
element('step').onclick = () => {
  pause(true);
  step();
};
element('reset').onclick = () => {
  s = garden();
  pause(false);
};
window.onkeydown = (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  const spell = ids[Number(e.key) - 1];
  if (spell) select(spell);
  if (e.code === 'Space') cast();
  if (e.code === 'Escape') s.cancel();
};
window.onkeyup = (e) => {
  keys.delete(e.code);
};
window.onblur = () => keys.clear();
function step() {
  const held = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
  const dx = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
  const dy = held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp');
  const p = s.caster;
  if (dx) p.facing = dx > 0 ? 1 : -1;
  p.x = Math.max(20, Math.min(332, p.x + dx * 3));
  p.y = Math.max(45, Math.min(177, p.y + dy * 3));
  s.step();
}
let last = performance.now(),
  remaining = 0;
function frame(now: number) {
  if (!paused) remaining += Math.min(now - last, 250);
  last = now;
  while (remaining >= 50) {
    step();
    remaining -= 50;
  }
  const count = render(ctx, s, styles, selected, pointer);
  element('stats').textContent =
    'MP ' +
    Math.floor(s.mana / 100) +
    '/' +
    s.stats.maxManaCenti / 100 +
    '　HP ' +
    s.bodies[0]!.hp +
    '　Wet ' +
    s.plots.filter((p) => p.wet).length +
    '/9';
  element('clock').textContent = 'Tick ' + s.tick + ' · ' + count + ' particles';
  if (element('result').textContent !== s.message) element('result').textContent = s.message;
  const left = s.ready[selected] - s.tick;
  element('cast').textContent =
    left > 0
      ? 'Cooldown · ' + (left / 20).toFixed(1) + ' s'
      : 'Cast · ' + spells[selected].cost / 100 + ' MP';
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
