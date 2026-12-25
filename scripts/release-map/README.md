# The map of a release

`run.sh` makes all map changes of a release as one map revision, paints its ground, cliffs and sea, and publishes both. `steps.ts` names the steps.

| Words | What it does |
|---|---|
| `run.sh <folder> rehearse <live-state.json> <rows.json>` | offline, from kept files: the map, the ways of the residents, all pictures, the chunks, and `<folder>/world` for a private world |
| `run.sh <folder> dry` | against a world, writes nothing there: the map around today's rows, every check, also what the world itself would refuse (`map-change-refusals.ts` names what only the world can see), its pictures ahead |
| `run.sh <folder> live` | the same, then the map, the chunks, the pictures, and a last look |
| `run.sh <folder> undo` | the map from before, with its pictures |
| `run.sh <folder> check` | chunks served as published, no square without its picture |

The head of `run.sh` names the variables. A stopped run goes on with the same words. `<folder>/times.tsv` keeps the times.
Copy `<folder>/pictures` of the rehearsal to the folder of the day: then only what changed since is painted.

After `undo`, take a new folder for the next `live`: the old one remembers that its map was published. The undo waits for everybody who stands on
ground that is taken back, players who are away too. Those never walk on: move them with the admin teleport. Animals
that rest there are led aside, as by `live`; when the world refuses a tile for one, the next nearest is tried.
