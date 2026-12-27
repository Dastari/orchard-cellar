# Many days of the world in minutes

Lets a **copy** of the world live through many days, 36 of 200 minutes if nothing else is said, and says whether the
people, the farms and the money of the villages hold.

**Never on the world of the players.** The run changes a world for good. It refuses port 3000 and every other computer,
and it wants to hear `--this-is-a-copy`. The copy is of no use afterwards: throw it away.

## How to run it

1. Bring up the copy on a port of your own. The database must belong to the sign-in of the `spacetime` command
   (`--config <cli.toml>` names another one).
2. Check out the branch whose world is tried. A copy that already has the tables of that branch is best; else this run
   makes the migration too, and it stops if that would lose data.
3. Count the rows before anything changes:

   ```sh
   node node_modules/tsx/dist/cli.mjs scripts/long-days/run.ts tables --server http://127.0.0.1:39424 --database NAME --out before.json
   ```

4. Two days first, then all of them:

   ```sh
   node node_modules/tsx/dist/cli.mjs scripts/long-days/run.ts days --server http://127.0.0.1:39424 --database NAME \
     --before before.json --out result --days 2 --this-is-a-copy
   ```

5. `result/result.md` is the report, `result/tables.json` the rows before and after, `result/counts.jsonl` every count.
   All three hold sums and numbers only: no names, no accounts, no rows of players.

| Choice | If nothing is said | What it does |
|---|---|---|
| `--minutes` | 200 | Length of a day, set as Developer tools do it |
| `--days` | 36 | Days to live through |
| `--stride` | 4 | Ticks of the real clock in one step. At 200 minutes, 4 gives feet and clock nearly the same measure as a step of 1 at 46 minutes |
| `--batch` | 600 | Steps in one call. Fewer if a call takes longer than about ten seconds |
| `--counts` | 12 | Counts in a day |

## What it turns

- A patched copy of the world of this checkout is published. The files of the checkout stay as they are, and the
  database is never cleared (`--delete-data=never`).
- The world stops stepping by itself. Each call then makes many steps one after the other, as if somebody were
  connected all the time: people walk, eat, sleep, work, trade; crops, animals, seasons and weather follow the calendar.
- In the copy, the sign-in that published it may call these levers without joining the world. Everybody else is asked to
  sign in as always.
- Two places in the routines of people take "more than one tick since last time" for an interruption and make them drop
  what they do. In the copy they mean more than one step.
- Nobody plays. Farms of players get no water and no care but what their farmhands do.

## What it counts

Money in every till and purse of the villages; goods in the stores; hunger, thirst, sleep and the other needs of all
people; farm animals, hungry ones, care and hay; crops, farmhands and workshops; the rows of every table.

## What a good result looks like

Every line of the first table says `good`. **LOOK** means a person should look, not that something is broken.

| Line | Good |
|---|---|
| Rows | No table has fewer rows, but for those that come and go by themselves (timers, speech, who is connected) |
| Calendar | As many days have passed as were asked for |
| Money | The same sum at the end as at the start |
| Tills | No shop and no employer had an empty till for longer than a day of the game. Purses of households are in the table below it only |
| Hunger, thirst, sleep | Nobody under 150 of 1000 for longer than half a day of the game |
| Animals | As many as at the start |

## How long it takes

Tried on 26 December 2026 on a freshly made world with 29 people and no players, on a computer under heavy load: 14
minutes for one day of 200 minutes, so about 8½ hours for 36. Each count and each day is written down at once, and the
run says after every day how long it still needs. A copy with many farms takes longer.
