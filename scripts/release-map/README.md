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

## Steinseng before the crossing

This optional offline step has its own selection in a release folder. Island steps work with or without it.
Run from the repository root with built assets. Keep the plans, build folder and release folder outside Git.

```sh
node --import tsx scripts/release-map/steinseng.ts build "$plans" "$new_build"
node --import tsx scripts/release-map/steinseng.ts select "$release" "$new_build"
node --import tsx scripts/release-map/steinseng.ts undo "$release"
```

The private input folder holds `north-plan/zones.json`, eleven `north-plan/ground/*.json` files,
`north-plan/keep-free.json` and `north-hubs/hubs.json`. The step checks their combined digest.
Keep the previous build for undo. The first undo removes the selection entirely. Use one selection per release folder.
The bundle contains terrain for eleven zones and painted squares for the South Shore and its coastal fringe.
Use the `land` subfolder in a disposable world via `scripts/large-lands/look.sh make`.
Set `LAND_FOLDER` to the built `land` subfolder. Run `play land-willow` before and after
`play land-publish` to compare an island arrival on the private island without shared pictures.
The scene counts files and bytes, rejects requests for northern squares or pictures, and records
the start and end of a 150-second window for comparing the private server’s `step_world.tick` spans.
Use `LAND_LOAD_ONLY=1` to check arrival alone.
No island revision, production space, sea join or player destination is added by these commands.
