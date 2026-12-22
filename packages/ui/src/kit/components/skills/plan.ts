import type { SkillTreeModel } from '../../../skill-tree-ui.js';
import { skillRanksOf, validSkillPlan, type SkillPlan, type SkillPlanStep } from './state.js';

/** How long the window waits for the learnt rank to arrive after the server said yes. */
export const SKILL_ANSWER_MS = 8_000;
export interface SkillLearnerHooks {
  /** Asks the server for one rank. A promise that rejects is a refusal; the host has already told the player why. */
  readonly purchase: (nodeId: string) => void | Promise<void>;
  /** Something changed: a rank arrived, the queue stopped or finished. */
  readonly changed: () => void;
}
export interface SkillLearnResult { readonly learned: number; readonly refused: SkillPlanStep | null; readonly silent: boolean }

/** Learns a plan one rank at a time. The server decides about each rank on its own, so the next one is asked for only after the
 * rank before it has arrived. When the server refuses one, nothing more is sent: what was learnt stays, the rest goes back to the plan. */
export class SkillLearner {
  private queue: SkillPlan = []; private asked: SkillPlanStep | null = null; private answered = false; private learned = 0; private run = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private outcome: SkillLearnResult | null = null; private track = '';
  constructor(private readonly hooks: SkillLearnerHooks) {}
  get busy(): boolean { return this.asked !== null; }
  /** The track that is being learnt. */
  get busyTrack(): string | null { return this.asked ? this.track : null; }
  /** The steps that have not arrived yet, in their order. */
  get waiting(): SkillPlan { return this.queue; }
  get result(): SkillLearnResult | null { return this.outcome; }
  forget(): void { this.outcome = null; }
  start(track: string, plan: SkillPlan, model: SkillTreeModel): boolean {
    const steps = validSkillPlan(model, track, plan); if (this.busy || steps.length === 0) return false;
    this.track = track; this.queue = steps; this.learned = 0; this.outcome = null; this.ask(); return true;
  }
  /** The player's rows changed. The newest ones are kept, because a rank can arrive before the answer of its own request. */
  see(model: SkillTreeModel): void { this.latest = model; this.observe(); }
  private latest: SkillTreeModel | null = null;
  private observe(): boolean {
    const step = this.asked, model = this.latest; if (!step || !this.answered || !model || (skillRanksOf(model)[step.id] ?? 0) < step.rank) return false;
    clearTimeout(this.timer); this.asked = null; this.learned += 1; this.queue = this.queue.slice(1);
    const rest = validSkillPlan(model, this.track, this.queue);
    if (rest.length < this.queue.length) { const lost = this.queue.find(entry => !rest.includes(entry)) ?? null; this.queue = rest; this.stop(lost, false); }
    else if (rest.length > 0) this.ask(); else this.stop(null, false);
    return true;
  }
  private ask(): void {
    const step = this.queue[0]!, run = ++this.run; this.asked = step; this.answered = false;
    const refuse = () => { if (run === this.run && this.asked === step) this.stop(step, false); };
    let answer: void | Promise<void>;
    try { answer = this.hooks.purchase(step.id); } catch { refuse(); return; }
    const accept = () => {
      if (run !== this.run || this.asked !== step) return;
      this.answered = true; this.timer = setTimeout(() => { if (run === this.run && this.asked === step) this.stop(step, true); }, SKILL_ANSWER_MS);
      if (this.observe()) this.hooks.changed();
    };
    if (answer instanceof Promise) answer.then(accept, refuse); else accept();
  }
  private stop(refused: SkillPlanStep | null, silent: boolean): void {
    clearTimeout(this.timer); this.asked = null; this.answered = false; this.run += 1; this.outcome = { learned: this.learned, refused, silent }; this.hooks.changed();
  }
  dispose(): void { clearTimeout(this.timer); this.run += 1; this.asked = null; this.queue = []; }
}
