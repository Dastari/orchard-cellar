import type { WeatherPainter, WetPicture } from '@orchard/engine/wet-land';
import type { WeatherPaintAnswer, WeatherPaintOrder } from './weather-paint.worker.js';

export interface WeatherPaintWorker {
  onmessage: ((event: MessageEvent<WeatherPaintAnswer>) => void) | null; onerror: ((event: ErrorEvent) => void) | null;
  postMessage(order: WeatherPaintOrder, transfer: Transferable[]): void;
  terminate(): void;
}
const start = (): WeatherPaintWorker => new Worker(new URL('./weather-paint.worker.ts', import.meta.url), { type: 'module', name: 'weather-paint' }) as unknown as WeatherPaintWorker;
type Order = WeatherPaintOrder extends infer One ? One extends { readonly job: number } ? Omit<One, 'job'> : never : never;

/** Hands the pictures of the weather to a worker, which starts with the first one that is wanted. A browser that cannot do it has rain
 * without wet ground, and nothing else changes. */
export class WorkerWeatherPainter implements WeatherPainter {
  private worker: WeatherPaintWorker | null = null;
  private failed = typeof createImageBitmap !== 'function';
  private jobs = 0;
  private readonly open = new Map<number, (answer: WeatherPaintAnswer | null) => void>();
  constructor(private readonly begin: () => WeatherPaintWorker = start) {}

  private give(): void { this.failed = true; this.worker?.terminate(); this.worker = null; for (const done of this.open.values()) done(null); this.open.clear(); }
  private async order(order: Order, transfer: Transferable[] = []): Promise<(WetPicture & WeatherPaintAnswer & { readonly image: ImageBitmap }) | null> {
    if (this.failed) return null;
    try {
      if (this.worker === null) {
        this.worker = this.begin();
        this.worker.onmessage = ({ data }) => { this.open.get(data.job)?.(data); this.open.delete(data.job); };
        this.worker.onerror = () => { this.give(); };
      }
      const job = this.jobs += 1, answered = new Promise<WeatherPaintAnswer | null>(done => { this.open.set(job, done); });
      this.worker.postMessage({ ...order, job } as WeatherPaintOrder, transfer);
      const answer = await answered, image = answer?.image ?? null;
      return answer === null || image === null ? null : { ...answer, image, close: () => { image.close(); } };
    } catch { this.give(); return null; }
  }
  private async withPicture<T>(canvas: HTMLCanvasElement, then: (image: ImageBitmap) => Promise<T | null>): Promise<T | null> {
    if (this.failed) return null;
    // A copy of the picture as it is now; the game goes on painting on its own.
    const image = await createImageBitmap(canvas).catch(() => null);
    return image === null ? null : then(image);
  }
  async ground(canvas: HTMLCanvasElement, order: Parameters<WeatherPainter['ground']>[1]): ReturnType<WeatherPainter['ground']> {
    const made = await this.withPicture(canvas, image => this.order({ kind: 'ground', image, ...order }, [image]));
    return made === null ? null : { ...made, puddles: made.puddles ?? [] };
  }
  async roof(canvas: HTMLCanvasElement, order: Parameters<WeatherPainter['roof']>[1]): ReturnType<WeatherPainter['roof']> {
    const made = await this.withPicture(canvas, image => this.order({ kind: 'roof', image, ...order }, [image]));
    return made === null ? null : { ...made, landing: made.landing ?? [] };
  }
  puddles(): Promise<WetPicture | null> { return this.order({ kind: 'puddles' }); }
  cloud(cloud: number): Promise<WetPicture | null> { return this.order({ kind: 'cloud', cloud }); }

  private readonly clouds = new Map<number, CanvasImageSource | null>();
  /** The shadow of one kind of cloud, or null until it is painted. */
  readonly cloudPicture = (kind: number): CanvasImageSource | null => {
    const known = this.clouds.get(kind);
    if (known !== undefined) return known;
    this.clouds.set(kind, null);
    void this.cloud(kind).then(made => { this.clouds.set(kind, made?.image ?? null); }, () => {});
    return null;
  };
}
