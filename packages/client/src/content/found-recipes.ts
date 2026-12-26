import { parseRecipeDefinition } from '@orchard/sim';
import { withRecipes } from '@orchard/sim/untold-recipes';
import type { LiveContentState } from './live-content.js';

/** Recipes told to nobody stand in no content. The world sends one to the character who has found it, and here it joins
 * the content that character sees. The answer stays the same object while nothing in it changed. */
export class FoundRecipes {
  private from: LiveContentState | null = null;
  private key = '';
  private state: LiveContentState | null = null;

  over(state: LiveContentState, rows: Iterable<{ readonly json: string }>): LiveContentState {
    const found = [...rows].map(({ json }) => json).sort();
    if (found.length === 0) return state;
    const key = found.join('\n');
    if (this.state === null || state !== this.from || key !== this.key) {
      this.from = state; this.key = key;
      this.state = Object.freeze({ ...state, registry: withRecipes(state.registry, found.map((json) => parseRecipeDefinition(json))) });
    }
    return this.state;
  }
}
