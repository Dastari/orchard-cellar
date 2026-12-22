import './overworld-magic.css';
import { defaults, paintMagic, ramps, type MagicFrame } from '@orchard/engine/pixel-magic';
import { FIXED_UNITS_PER_PIXEL as U, type MagicFocusKind } from '@orchard/sim';
import { spells, WIDE_RAIN, type Spell, type Point } from '@orchard/sim/pixel-magic';
import type { MagicCast } from '@orchard/world-bindings/types';

// Compositor contract: projected world pixels, keyed by identity hex. Supply
// measured hand and tip together to replace the default casting pose. The
// projectile detaches at release, even if the actor walks or leaves the frame.
/** `holding`: the staff or wand is already part of the drawn character. */
export type MagicAnchor = Point & { hand?: Point; tip?: Point; holding?: boolean };
const followThroughTicks = 3;
/** A replicated cast names its item only. Every staff has it in its name. */
const isStaff = (focus: string): boolean => /(^|_)staff(_|$)/.test(focus);
const styles = {
  fire: defaults('fire'),
  rain: defaults('rain'),
  wisp: defaults('wisp'),
};
function activeCast(c: MagicCast, space: number, tick: bigint) {
  return c.spaceId === space && tick >= c.start && (!c.expires || tick < c.expires);
}

function wispPoint(actor: MagicAnchor) {
  return { x: actor.x - 14, y: actor.y - 25 };
}

export function wispLights(
  rows: Iterable<MagicCast>,
  space: number,
  tick: bigint,
  anchors: ReadonlyMap<string, MagicAnchor>,
) {
  const lights: Point[] = [];
  let visible = 0;
  for (const c of rows) {
    if (!activeCast(c, space, tick)) continue;
    if (c.spell === 'wisp') {
      const actor = anchors.get(c.owner.toHexString());
      if (!actor) continue;
      if (c.release) lights.push(wispPoint(actor));
    }
    if (++visible === 24) break;
  }
  return lights;
}

export function magicScene(
  rows: Iterable<MagicCast>,
  space: number,
  tick: bigint,
  anchors: ReadonlyMap<string, MagicAnchor>,
  project: (x: number, y: number) => number,
) {
  const frames: {
    frame: MagicFrame;
    hand: Point;
    tip: Point;
    aim: Point;
    light?: Point;
    focus: string;
    drawFocus: boolean;
  }[] = [];
  for (const c of rows) {
    if (frames.length >= 24) break;
    if (!activeCast(c, space, tick)) continue;
    const spell = c.spell as Spell;
    const point = (x: number, y: number) => ({ x, y: y - project(x, y) });
    const fixed = point(c.x / U, c.y / U),
      actor = anchors.get(c.owner.toHexString());
    const age = Number(tick - c.start),
      charging = !c.release;
    const base: MagicAnchor = charging && actor ? actor : fixed;
    const side = c.aimX < c.x ? -1 : 1,
      lift = charging ? Math.min(1, age / 6) : 1;
    const staff = isStaff(c.focus),
      scroll = c.focus === 'wisp_scroll';
    const launchHand = base.hand ?? {
      x: base.x + side * 5,
      y: base.y - 7 - lift * 3,
    };
    const focusTip = (hand: Point) => ({
      x: hand.x + side * (scroll ? 1 : 3 + lift * 4),
      y: hand.y - (scroll ? 3 : staff ? 15 : 8),
    });
    // The replicated cast fixes the flight path. Only the painted focus follows
    // the current pose during Firebolt's brief follow-through.
    const origin = base.tip ?? focusTip(launchHand);
    const pose =
      spell === 'fire' && !charging && Number(tick - c.release) < followThroughTicks ? actor : undefined;
    const hand = pose?.hand ?? launchHand;
    const tip = pose?.hand ? (pose.tip ?? focusTip(hand)) : origin;
    const aim = point(c.aimX / U, c.aimY / U);
    if (spell === 'fire') aim.y -= 7;
    const progress = charging
      ? 0
      : Math.max(0, Math.min(1, Number(tick - c.release) / Math.max(1, Number(c.impact - c.release))));
    const head = {
      x: origin.x + (aim.x - origin.x) * progress,
      y: origin.y + (aim.y - origin.y) * progress,
    };
    const cells: Point[] = [];
    if (spell === 'rain') {
      const wide = c.cells === WIDE_RAIN;
      const mask = wide ? c.power : c.cells;
      const radius = wide ? 2 : 1, width = radius * 2 + 1;
      for (let i = 0; i < width * width; i++)
        if (mask & (1 << i))
          cells.push(point(c.aimX / U + ((i % width) - radius) * 16, c.aimY / U + (Math.floor(i / width) - radius) * 16));
    }
    if (spell === 'wisp' && !actor) continue;
    frames.push({
      hand,
      tip,
      aim,
      focus: c.focus,
      drawFocus: scroll || !(charging ? actor : pose)?.holding,
      light: spell === 'wisp' && !charging && actor ? wispPoint(actor) : undefined,
      frame: {
        id: Number(c.id % 65536n),
        spell,
        start: Number(c.start),
        origin,
        head,
        cells,
        release: charging ? undefined : Number(c.release),
        impact: charging || tick < c.impact ? undefined : Number(c.impact),
      },
    });
  }
  return frames;
}
export function drawMagic(
  ctx: CanvasRenderingContext2D,
  scene: ReturnType<typeof magicScene>,
  tick: bigint,
  cameraX: number,
  cameraY: number,
  scale: number,
) {
  if (!scene.length) return;
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-cameraX, -cameraY);
  let remaining = 180;
  for (const { frame, light, hand, tip, aim, focus, drawFocus } of scene) {
    const { spell, release } = frame;
    if (!release || Number(tick) - release < followThroughTicks) {
      ctx.fillStyle = '#6c392a';
      if (focus === 'wisp_scroll') {
        ctx.fillStyle = '#ffe5a0';
        ctx.fillRect(Math.round(hand.x) - 3, Math.round(hand.y) - 4, 7, 6);
      } else if (drawFocus) {
        for (let i = isStaff(focus) ? -10 : 0; i <= 16; i++) {
          const x = Math.round(hand.x + ((tip.x - hand.x) * i) / 16),
            y = Math.round(hand.y + ((tip.y - hand.y) * i) / 16);
          ctx.fillRect(x, y, 2, 2);
        }
      }
      ctx.fillStyle = ramps[spell][2];
      ctx.fillRect(Math.round(tip.x) - 1, Math.round(tip.y) - 1, 3, 3);
      if (!release && spell !== 'wisp') {
        const r = spell === 'rain' ? 24 : 7;
        for (let i = -r; i <= r; i += 3)
          for (const sign of [-1, 1]) {
            ctx.fillRect(aim.x + i, aim.y + sign * r, 2, 1);
            ctx.fillRect(aim.x + sign * r, aim.y + i, 1, 2);
          }
      }
    }
    remaining -= paintMagic(ctx, [frame], Number(tick), light, styles, remaining);
  }
  ctx.restore();
}

type Command = Spell | 'learn' | 'cancel';
export function spellBar(send: (spell: Command) => void) {
  const bar = document.createElement('div');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Spells');
  bar.className = 'spell-bar';
  document.body.append(bar);
  let mode = '',
    armed: { spell: Spell } | undefined;
  function choose(spell: Command) {
    if (spell === 'fire' || spell === 'rain') armed = armed?.spell === spell ? undefined : { spell };
    else {
      armed = undefined;
      send(spell);
    }
  }
  function target() {
    if (!armed) return false;
    const cmd = armed.spell;
    armed = undefined;
    send(cmd);
    return true;
  }
  const actions: Command[] = ['fire', 'rain', 'wisp', 'cancel'];
  return {
    update(item: string, blocked: boolean, focus: MagicFocusKind | null) {
      const next = blocked
        ? ''
        : item === 'aether_primer'
          ? 'learn'
          : item === 'wisp_scroll'
            ? 'scroll'
            : focus !== null
              ? 'focus'
              : '';
      if (mode !== next) {
        mode = next;
        armed = undefined;
        bar.replaceChildren();
        const commands: Command[] =
          mode === 'learn' ? ['learn'] : mode === 'scroll' ? ['wisp', 'cancel'] : mode ? actions : [];
        for (const cmd of commands) {
          const button = document.createElement('button');
          const shortcut = document.createElement('span');
          const key = 'Shift+' + (cmd === 'learn' ? 1 : actions.indexOf(cmd) + 1);
          const label = cmd === 'learn' ? 'Read primer' : cmd === 'cancel' ? 'Cancel' : spells[cmd].name;
          shortcut.textContent = key;
          button.append(label);
          if (cmd !== 'learn' && cmd !== 'cancel') {
            const cost = document.createElement('small');
            cost.textContent = spells[cmd].cost / 100 + ' mana';
            button.append(cost);
          }
          button.append(shortcut);
          button.setAttribute('aria-keyshortcuts', key);
          button.title = cmd === 'learn' ? 'Learn all three spells' : cmd === 'cancel' ? 'Interrupt charge' : label;
          button.onclick = () => choose(cmd);
          button.dataset.spell = cmd;
          bar.append(button);
        }
      }
      if (mode)
        for (const b of bar.querySelectorAll('button')) {
          const selected = b.dataset.spell === armed?.spell;
          if (b.getAttribute('aria-pressed') === String(selected)) continue;
          b.setAttribute('aria-pressed', String(selected));
        }
    },
    key(e: KeyboardEvent) {
      if (!mode || !e.shiftKey || !/^Digit[1-4]$/.test(e.code)) return false;
      if (mode === 'learn' && e.code !== 'Digit1') return false;
      const cmd = mode === 'learn' ? 'learn' : actions[Number(e.code.slice(-1)) - 1]!;
      if (!e.repeat && (mode !== 'scroll' || cmd === 'wisp' || cmd === 'cancel')) {
        armed = undefined;
        send(cmd);
      }
      return true;
    },
    // The gesture belongs to this particular arming, even if a different
    // finger changes the spell or reopens the same bar before release.
    get pendingTarget() {
      const request = armed;
      return request && (() => {
        if (armed === request) target();
      });
    },
    target,
  };
}
