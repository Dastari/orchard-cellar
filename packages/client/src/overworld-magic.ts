import './overworld-magic.css';
import { spells, type Spell } from '@orchard/sim/pixel-magic';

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
    update(item: string, blocked: boolean) {
      const next = blocked
        ? ''
        : item === 'aether_primer'
          ? 'learn'
          : item === 'wisp_scroll'
            ? 'scroll'
            : ['ash_staff', 'ash_wand'].includes(item)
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
