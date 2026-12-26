/** Lets so many requests run at once and starts the next in the moment one is done. A request that can wait (`later`) starts only when no
 * other is waiting. */
export class BoundedAssetRequestQueue {
  #active = 0;
  readonly #pending: Array<() => void> = [];
  readonly #later: Array<() => void> = [];

  constructor(readonly concurrency = 6) {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new RangeError('asset_request_concurrency_must_be_positive');
    }
  }

  get active(): number { return this.#active; }
  get queued(): number { return this.#pending.length + this.#later.length; }

  run<T>(request: () => Promise<T>, later = false): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      (later ? this.#later : this.#pending).push(() => {
        this.#active += 1;
        void request().then(resolve, reject).finally(() => {
          this.#active -= 1;
          this.#pump();
        });
      });
      this.#pump();
    });
  }

  #pump(): void {
    while (this.#active < this.concurrency) {
      const start = this.#pending.shift() ?? this.#later.shift();
      if (start === undefined) return;
      start();
    }
  }
}

/** One budget for the pages of the art, their manifests and the icons. It bounds what runs at once, never how many start in a
 * second: an arrival asks for some 250 files, nearly all from the browser's own store. The web server counts none of them
 * (`ops/orchard-auth/npm/http_top.conf`).
 *
 * The page hears that a picture is there only between two frames, so while the first frames are slow each place in the queue is used
 * once in one or two frames: with 6 places the last sprite of the first view came more than a second after it was asked for, although it
 * was stored. More places cost nothing on HTTP/2, which sends them all over one line. */
export const ART_REQUESTS_AT_ONCE = 24;
export const assetRequestQueue = new BoundedAssetRequestQueue(ART_REQUESTS_AT_ONCE);
