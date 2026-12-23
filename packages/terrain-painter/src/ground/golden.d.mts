export interface GoldenGround {
  readonly name: string;
  readonly x0: number;
  readonly y0: number;
  /** 26 x 26 tiles, one letter each: five tiles round the square. */
  readonly rows: readonly string[];
  readonly quiet?: boolean;
  readonly hash: string;
}

export function fnv(data: ArrayBufferView): string;
export function run(squares: readonly GoldenGround[]): string[];
