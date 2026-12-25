import { streamDrawn, streamMark, streamSailed, type SeaMark } from '@orchard/sim/sea-chart';
import type { Sea } from '@orchard/sim/sea-streams';

/** Says when a sailor knows the whole of a wind stream, and when it is drawn. What they knew when they came is no news. */
export class SeaChartNews {
  private who: string | null = null; private read: readonly SeaMark[] | undefined; private bits = new Map<string, bigint>();
  tell(who: string | null, marks: readonly SeaMark[], sea: Pick<Sea, 'streams'> | null, hasChart: boolean): string | null {
    if (who === null) { this.who = null; return null; }
    if (who === this.who && marks === this.read) return null;
    const first = who !== this.who, before = first ? new Map<string, bigint>() : this.bits;
    this.who = who; this.read = marks; this.bits = new Map(before);
    let news: string | null = null;
    for (const { mark, bits } of marks) {
      const old = before.get(mark) ?? 0n, stream = sea?.streams.find(({ id }) => streamMark(id) === mark);
      this.bits.set(mark, bits);
      if (first || stream === undefined) continue;
      if (streamDrawn(bits) && !streamDrawn(old)) news = `You draw the ${stream.name}. ${hasChart ? 'It is on your Sea Chart now' : 'A Sea Chart will show it'}`;
      else if (!streamDrawn(bits) && streamSailed(bits) && !streamSailed(old)) news = `You have sailed the whole ${stream.name}. With ink and parchment aboard you can draw it`;
    }
    return news;
  }
}
