import type { CanvasTextEditor } from '../runtime/text-editor.js';
import { fitText, measureText } from './brush.js';
import { drawCard, type CampRow } from './cards.js';
import { windowOf, type Backdrop } from './choose.js';
import type { CampScreen } from './host.js';
import { beamHeight, blocked, button, buttonWidth, field, fieldHeight, icon, link, main, notice, noticeHeight, rule, say, slip, type CampNote, type Notice } from './parts.js';
import { LOOK } from './tones.js';
import type { CampUi } from './ui.js';

export interface CampAccountModel {
  /** Who is signed in; without a name nobody is. */
  readonly signedIn?: string;
  /** Profiles of this browser, for testing without an account. */
  readonly local?: { readonly names: readonly string[]; readonly selected: number; readonly editor: CanvasTextEditor; readonly note?: CampNote };
  /** Offers the way between accounts and local profiles. */
  readonly canSwitch?: boolean;
  /** Accounts are set up for this game. */
  readonly configured: boolean;
  /** What is going on, in words: every button waits. */
  readonly busy?: string;
  readonly problem?: string;
  readonly version?: string;
}
export interface CampAccountDeeds { signIn(): void; register(): void; recover(): void; enter(): void; signOut(): void; toggleLocal(): void; select(index: number): void; playLocal(): void }

const even = (value: number): number => Math.round(value / 2) * 2;
const down = (value: number): number => Math.floor(value / 2) * 2;
const PROFILE = 42;

/** The first screen: who is playing? The fields for name and password lie on the account's own page. */
export function accountScreen(back: Backdrop, model: CampAccountModel, deeds: CampAccountDeeds): CampScreen {
  const { local, signedIn, busy, configured } = model, still = busy !== undefined;
  const goOn = local ? deeds.playLocal : signedIn !== undefined ? deeds.enter : deeds.signIn;
  const says: Notice | undefined = model.problem ? { says: 'refused', title: 'That did not work', text: model.problem }
    : !configured && !local ? { says: 'trouble', title: 'Accounts are not set up', text: 'This game was started without an account server.' } : undefined;
  const rows = (c: CampUi, w: number): readonly CampRow[] => {
    const W = down(w), all: CampRow[] = [], label = local ? 'Play' : signedIn !== undefined ? 'To your characters' : 'Sign in';
    const line = (words: string, press: string, id: string, run: () => void): CampRow => ({ h: 62, draw: (x, y) => { const bw = buttonWidth(press); rule(c, x, y + 6, W); say(c, x, y + 31, words, { colour: LOOK.muted }); button(c, { id, label: press, x: even(x + W - bw), y: even(y + 14), w: bw, h: 44, disabled: still, run }); } });
    if (says) all.push({ h: noticeHeight(W, says) + 14, draw: (x, y) => { notice(c, x, y + 12, W, says); } });
    if (local) {
      const { names, selected, editor, note } = local, writes = fieldHeight({ note }) + 12, rest = c.height - beamHeight(c) - 28 - 34 - 66 - (model.canSwitch ? 62 : 0) - (says ? noticeHeight(W, says) + 14 : 0);
      // a window too low for both keeps the profiles that are there
      const both = names.length === 0 || rest - writes >= PROFILE, shown = Math.min(names.length, Math.max(1, Math.min(5, Math.floor((rest - (both ? writes : 0)) / PROFILE)))), [from, to] = windowOf(names.length, shown, selected);
      if (names.length > 0) all.push({ h: 34 + (to - from) * PROFILE, draw: (x, y) => {
        say(c, x, y + 14, 'Profiles on this computer', { face: 'bold' }); if (names.length > shown) say(c, x + W, y + 14, `${selected + 1} of ${names.length}`, { colour: LOOK.muted, align: 'right' });
        for (let n = from; n < to; n += 1) {
          const Y = even(y + 32 + (n - from) * PROFILE), on = n === selected && editor.snapshot().value === '', look = c.press({ id: `profile-${n}`, label: names[n]!, x: even(x), y: Y, w: W, h: PROFILE - 4, disabled: still, run: () => deeds.select(n) });
          slip(c, even(x), Y, W, PROFILE - 4, on, look); icon(c, x + 12, Y + 9, 'person', on ? '#7a4632' : LOOK.beam); say(c, x + 42, Y + 13, fitText(names[n]!, W - 60, 'bold'), { face: 'bold', colour: on ? '#3f2832' : '#ffeccb' });
        }
      } });
      if (both) all.push({ h: writes, draw: (x, y) => { field(c, x, y + 12, W, { id: 'name', label: names.length > 0 ? 'New profile' : 'Name of your farmer', editor, hint: '3 to 20 letters', note, onSubmit: () => { if (!still) deeds.playLocal(); } }); } });
    }
    if (configured || local) all.push({ h: 66, draw: (x, y) => {
      const box = { id: 'go', x: even(x), y: even(y + 12), w: W, h: 52 };
      if (still) blocked(c, { ...box, label }, busy, 'hourglass'); else main(c, { ...box, label, run: goOn }, { icon: signedIn !== undefined || local ? 'play' : undefined });
    } });
    if (!local && configured && signedIn === undefined) {
      const words = 'Forgot your password?';
      all.push({ h: 44, draw: (x, y) => { link(c, { id: 'recover', label: words, x: x + Math.round((W - measureText(words)) / 2), y: y + 18, disabled: still, run: deeds.recover }); } }, line('New here?', 'Create account', 'register', deeds.register));
    }
    if (!local && signedIn !== undefined) all.push(line('Not you?', 'Sign out', 'out', deeds.signOut));
    if (model.canSwitch) all.push(line(local ? 'With an account?' : 'Only testing?', local ? 'Sign in' : 'Local profile', 'local', deeds.toggleLocal));
    return all;
  };
  const title = local ? 'Local profile' : signedIn !== undefined ? `Welcome back, ${signedIn}` : 'Sign in';
  return {
    name: local ? 'local' : signedIn !== undefined ? 'welcome' : 'signin', first: 'go', ...(local && local.names.length === 0 && { write: 'name' }),
    layers: [c => { drawCard(c, back, { title, rows, ...(model.version && { version: model.version }) }); }],
    key: key => {
      if (still) return false;
      if (key === 'Enter') { goOn(); return true; }
      if (local && (key === 'ArrowUp' || key === 'ArrowDown') && local.names.length > 1) { deeds.select((local.selected + (key === 'ArrowUp' ? -1 : 1) + local.names.length) % local.names.length); return true; }
      return false;
    },
    escape: () => { if (!local || still || local.editor.snapshot().value === '') return false; deeds.select(local.selected); return true; },
  };
}
