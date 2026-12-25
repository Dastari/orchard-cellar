/** Lets so many requests run at once and starts the next in the moment one is done. */
export class BoundedAssetRequestQueue {
  #active = 0;
  readonly #pending: Array<() => void> = [];

  constructor(readonly concurrency = 6) {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new RangeError('asset_request_concurrency_must_be_positive');
    }
  }

  get active(): number { return this.#active; }
  get queued(): number { return this.#pending.length; }

  run<T>(request: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.#pending.push(() => {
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
      const start = this.#pending.shift();
      if (start === undefined) return;
      start();
    }
  }
}

/** One budget for the pages of the art, their manifests and the icons. It bounds what runs at once, never how many start in a
 * second: an arrival asks for some 250 files, nearly all from the browser's own store. The web server counts none of them
 * (`ops/orchard-auth/npm/http_top.conf`). */
export const assetRequestQueue = new BoundedAssetRequestQueue(6);
