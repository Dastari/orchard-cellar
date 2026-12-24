/** The rows of the side walls of a bridge that runs from north to south. A row shows its own tile and leans on its neighbours, so
 * it is named after the pieces of the tiles before it, on it, and the two behind it (`bridgePieceAt`; `-` and `+` lie past the bridge). Rows that
 * look alike share a picture: the place in the list is its frame. Made by `bridgeexport.mjs` in the art folder, together with the pictures. */
export const BRIDGE_SIDE_ROWS: readonly (readonly string[])[] = [
  ['-.-.first.a100', '-.-.first.a200', '-.-.first.a300'],
  ['first.a100.last.+'],
  ['first.a200.a210.last', 'first.a200.a210.a201', 'first.a200.a210.a301'],
  ['a200.a210.last.+'],
  ['first.a300.a310.a320'],
  ['a300.a310.a320.last', 'a300.a310.a320.a301', 'a300.a310.a320.a101', 'a300.a310.a320.a201'],
  ['a310.a320.last.+', 'a311.a321.last.+'],
  ['a200.a210.a201.a211'],
  ['a210.a201.a211.last', 'a320.a201.a211.last'],
  ['a201.a211.last.+'],
  ['first.a100.a301.a311'],
  ['a100.a301.a311.a321'],
  ['a301.a311.a321.a100', 'a301.a311.a321.last', 'a301.a311.a321.a200', 'a301.a311.a321.a300'],
  ['a311.a321.a100.last'],
  ['a321.a100.last.+'],
  ['a310.a320.a301.a311'],
  ['a320.a301.a311.a321', 'a210.a301.a311.a321'],
  ['a200.a210.a301.a311'],
  ['a311.a321.a200.a210'],
  ['a321.a200.a210.last'],
  ['a311.a321.a300.a310'],
  ['a321.a300.a310.a320'],
  ['a310.a320.a101.last'],
  ['a320.a101.last.+'],
  ['a310.a320.a201.a211'],
];
/** The same for the tiles on the two banks. */
export const BRIDGE_SIDE_ENDS: readonly (readonly string[])[] = [
  ['-.first.a100.last', '-.first.a100.a301'],
  ['a100.last.+.+'],
  ['-.first.a200.a210'],
  ['a210.last.+.+', 'a320.last.+.+', 'a211.last.+.+', 'a321.last.+.+'],
  ['-.first.a300.a310'],
  ['a101.last.+.+'],
];
