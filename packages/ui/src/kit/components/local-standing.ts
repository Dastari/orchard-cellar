import { STANDING_WORDS } from '@orchard/sim/local-standing';
import type { UiRect } from '../../geometry.js';
import { uiBookHost, type UiBookHostElement } from './book/host.js';
import { bookHeading, bookScroll, bookSpot } from './book/parts.js';
import { bookText, BOOK_BAD, BOOK_GOOD, BOOK_PAPER } from './book/paint.js';
import type { UiGameBookNavigation, UiGameBookPage } from './character-book.js';
import { paintUiRowWash } from './parts.js';
import type { SkillPart } from './skills/stage.js';
import { uiTextLines } from './text.js';

export interface StandingEntry { readonly name: string; readonly word: string; readonly hint: string; readonly icon: string; readonly friendBenefit: string; readonly last?: string; readonly ranks?: readonly string[] }
type DrawSign = (context: CanvasRenderingContext2D, rect: UiRect, itemKind: string) => void;
const lastWords: Readonly<Record<string, string>> = {
  order: 'You filled an order.', work: 'You finished a job for the inn.', quest: 'You finished a local quest.', help: 'You gave to the village.',
  would_not_leave: 'You stayed after being asked to leave.', ran_away: 'You ran from a guard.', broke_out: 'You broke out of the cell.', struck_guard: 'You struck a guard.',
};
function lastDeed(last: string): string {
  if (Object.hasOwn(lastWords, last)) return lastWords[last]!;
  if (last.startsWith('took_')) return 'Someone saw you take what was theirs.';
  if (last.startsWith('picked_')) return 'Someone saw you pick a lock.';
  if (last.startsWith('broke_')) return 'Someone saw you force a lock.';
  return '';
}
function notes(row: StandingEntry): readonly (readonly [string, string])[] {
  if (row.ranks) return [['Your standing', row.hint], ['Open to you', row.friendBenefit]];
  const unwelcome = row.word === 'Unwelcome', highest = row.word === 'One of ours';
  const open = unwelcome ? 'Private doors stay shut after hours. The ferry, inn, bank, shop and main quest are still open.' :
    highest ? 'You get the best local prices. ' + row.friendBenefit : row.word === 'Friend' ? row.friendBenefit :
    row.word === 'Known' ? 'People greet you by the door. Usual hours and prices apply.' : 'You can visit during opening hours and take work.';
  const next = unwelcome ? 'Time or honest work will clear your name.' : row.word === 'Stranger' ? 'People will recognise you and greet you warmly.' :
    row.word === 'Known' ? row.friendBenefit : 'You’ll get the best local prices.';
  const sections: [string, string][] = [['Open to you', open]];
  if (!highest) sections.push(['Next · ' + STANDING_WORDS[STANDING_WORDS.findIndex(word => word === row.word) + 1], next]);
  sections.push(['What matters here', row.hint]);
  return sections;
}

export function uiStanding(page: UiGameBookPage, navigation: UiGameBookNavigation, initial: readonly StandingEntry[], drawSign?: DrawSign) {
  let rows = initial, selected = 0;
  const select = (at: number) => { selected = at; host.show(); };
  const host: UiBookHostElement = uiBookHost({ ...navigation, id: 'game.standing', active: 'standing', kind: 'standing-screen', page,
    first: () => host.part('standing.' + selected),
    leaves({ width, height, single }) {
      const w = width - 16, split = single ? Math.min(38 + rows.length * 42, Math.floor(height / 2)) : height;
      const left: SkillPart[] = [bookHeading('standing.title', 4, 6, width - 8, 'Standing')];
      const entries = rows.map(({ name, word, icon }, at) => bookSpot('standing.' + at, name + ', ' + word,
        { x: 0, y: at * 42, width: w, height: 38 }, (context, art, state) => {
          paintUiRowWash(context, { x: 0, y: 0, width: w, height: 38 }, { ...state, selected: at === selected });
          drawSign?.(context, { x: 3, y: 3, width: 32, height: 32 }, icon.slice('item:'.length));
          bookText(context, art, name, 40, 7, { font: 'bold', room: w - 44 });
          const color = word === 'Unwelcome' ? BOOK_BAD : word === 'Stranger' ? BOOK_PAPER.text : BOOK_GOOD;
          bookText(context, art, word, 40, 21, { color });
        }, { press: () => select(at), props: { selected: at === selected } }));
      left.push(bookScroll('standing.places', 'Places and factions', { x: 4, y: 26, width: width - 8, height: split - (rows[selected]?.last && !single && split >= 225 ? 100 : 30) }, rows.length * 42, entries));
      const row = rows[selected], right: SkillPart[] = [];
      if (row) {
        const y = single ? split : 0;
        right.push(bookHeading('standing.where', 4, y + 6, width - 8, row.name));
        const parts: SkillPart[] = [];
        const lineHeight = single ? 15 : 12;
        let high = 0;
        for (const word of row.ranks ?? STANDING_WORDS) {
          const current = word === row.word, h = current ? lineHeight + 4 : lineHeight;
          parts.push(bookSpot('standing.word.' + word, word, { x: 0, y: high, width: w - 6, height: h }, (context, art) => {
            if (current) paintUiRowWash(context, { x: 0, y: 0, width: w - 6, height: h }, { selected: true });
            if (current) bookText(context, art, '>', 5, (h - 8) / 2, { color: word === 'Unwelcome' ? BOOK_BAD : BOOK_GOOD });
            bookText(context, art, word, 17, (h - 8) / 2,
              { font: current ? 'bold' : 'body', color: current ? word === 'Unwelcome' ? BOOK_BAD : BOOK_GOOD : BOOK_PAPER.text });
          }, { props: { selected: current } }));
          high += h;
        }
        for (const [title, text] of notes(row)) {
          high += single ? 14 : 6;
          parts.push(bookHeading('standing.heading.' + title, 0, high, w - 6, title));
          high += 14;
          const lines = uiTextLines(text, w - 8, 'body');
          parts.push(bookSpot('standing.note.' + title, text, { x: 0, y: high, width: w - 6, height: lines.length * 11 },
            (context, art) => lines.forEach((line, index) => bookText(context, art, line, 0, index * 11))));
          high += lines.length * 11;
        }
        const last = lastDeed(row.last ?? '');
        if (last) {
          const below = single || split < 225, top = below ? high + 8 : split - 65;
          const inset = below ? 0 : 44, lines = uiTextLines(last, w - inset - 8, 'body');
          const target = below ? parts : left;
          target.push(bookHeading('standing.last', inset, top, w - inset - 6, 'Last remembered'),
            bookSpot('standing.deed', last, { x: inset, y: top + 16, width: w - inset - 6, height: lines.length * 11 },
              (context, art) => lines.forEach((line, index) => bookText(context, art, line, 0, index * 11))));
          if (below) high = top + 16 + lines.length * 11;
        }
        right.push(bookScroll('standing.notes', 'Local work', { x: 8, y: y + 23, width: w, height: height - y - 26 }, high, parts));
      }
      return { left, right };
    },
  });
  host.show();
  return Object.assign(host, { updateEntries(next: readonly StandingEntry[]) {
    if (rows.length === next.length && rows.every((row, i) => row.word === next[i]?.word && row.name === next[i]?.name && row.hint === next[i]?.hint && row.last === next[i]?.last && row.icon === next[i]?.icon && row.friendBenefit === next[i]?.friendBenefit)) return;
    rows = next; if (!rows[selected]) selected = 0;
    host.show();
  } });
}
