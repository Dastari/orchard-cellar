export interface GoldenSea { readonly name: string; readonly x0: number; readonly y0: number; readonly climate?: string; readonly own?: boolean; readonly cliff?: boolean | 'stamps'; readonly hash: string }
export function run(squares: readonly GoldenSea[]): string[];
