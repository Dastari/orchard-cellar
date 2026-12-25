/** The low walk, held or switched. A short press switches it on and off; a long press lasts as long as the finger.
 * Running always stands you up: nobody runs bent double. */
export const LOW_WALK_KEY = 'KeyT';
/** A press shorter than this is a switch, a longer one is a hold. */
export const LOW_WALK_TAP_MS = 250;

export class LowWalkInput {
  private switched = false;
  private pressedAt: number | null = null;
  /** Whether the press that is still held began while standing up. */
  private rose = false;

  get low(): boolean { return this.switched; }

  press(now: number): void {
    if (this.pressedAt !== null) return;
    this.pressedAt = now; this.rose = !this.switched; this.switched = true;
  }
  release(now: number): void {
    if (this.pressedAt === null) return;
    const tap = now - this.pressedAt < LOW_WALK_TAP_MS;
    this.pressedAt = null;
    // A tap that found the player low stands them up; a long press always ends with its finger.
    if (!tap || !this.rose) this.switched = false;
  }
  /** One tap on the thumb pad, which has no key to hold. */
  toggle(): void { this.pressedAt = null; this.switched = !this.switched; }
  /** A window opens and takes the keys: whoever is low stays low, also when the key was held. */
  keep(): void { this.pressedAt = null; }
  standUp(): void { this.pressedAt = null; this.switched = false; }
}
