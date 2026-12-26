# Publishing and credential handoff for agents

Read this before preparing a production release. The detailed release invariants
and rollback procedures remain in [README.md](README.md) and
[BACKUP-RESTORE.md](../BACKUP-RESTORE.md). Do not publish merely to test credentials.

## 1. Establish the candidate and authority

Fetch origin, inspect open PRs and their checks, and record the exact candidate
commit. Green CI is not proof of mergeability: check `mergeStateStatus` as well.
All substantive changes go through a branch and PR. Never commit/push directly to
main or merge without explicit user instruction. Coordinate with the agent doing
the release before changing its checkout, credentials, or services.

Classify the actual candidate against the deployed module and content head:

- Studio-only static: use the reviewed source named by `.git/cellar-ui-release.md`
  and `scripts/build-reviewed-studio.sh`; retain the guard, build with
  `--mode studio-production`, restart only `orchard-studio.service`, and validate.
  The user's standing Studio deployment approval applies.
- Unchanged **full database schema**: `npm run world:release:routine`. This retains
  module/static rollback artifacts, compares generated private schemas and public
  bindings, disables deletion, and verifies same-identity reconnect parity.
  The owner manages Proxmox backups; do not add a fresh application backup/restore
  requirement to routine updates.
  If Studio was independently deployed from an excluded PR, set
  `WORLD_RELEASE_STUDIO_MODE=preserve-current` after its agent's explicit checkout
  and artifact handoff. This validates and copies the exact installed Studio
  rollback artifact against the pre-build manifest instead of rebuilding that UI.
  The UI-kit guard, unchanged full schema/public bindings, static validation,
  rollback, content CAS and reconnect checks still apply. The default is `build`.
- Stored-schema/data migration: use the migration lane in README, including its
  backup, restoration rehearsal and parity requirements. Additive schema-only
  work uses `WORLD_RELEASE_MIGRATION_KIND=schema-only`; do not request legacy-chest
  migration inputs unless that migration actually applies.
  To preserve an independently reviewed Studio during migration, set
  `WORLD_RELEASE_STUDIO_MODE=preserve-current`, plus absolute
  `WORLD_RELEASE_STUDIO_REVIEWED_SOURCE` and
  `WORLD_RELEASE_STUDIO_REVIEWED_ARTIFACT` paths from its agent's handoff.
  The source directory must contain its original `source-manifest.json`.
  Before any build, the installed artifact must match the reviewed output.
  Before downtime, the source manifest, UI-kit guard and generated public bindings
  must match the reviewed Studio snapshot. A mismatch stops the release; it does
  not fall back to rebuilding Studio. Backup, restore rehearsal and parity gates
  remain mandatory.

For world/game releases, establish explicit approval for the concrete release per
README. Preparing credentials or opening a PR is not permission to merge or deploy.
Preserve `--delete-data=never`; never bypass a failed release gate.

## 2. Reuse or renew an authorized reconnect session

The release accepts an absolute `WORLD_REJOIN_TOKENS_FILE` path to an owner-private,
mode-0600, non-symlink file. The refresh-capable array records contain `label`,
`token` (OIDC ID token), `refreshToken`, and `clientId` (`orchard-web` for a game
session, `orchard-studio` for a Studio session). See
`scripts/world-rejoin-credentials.ts` for the actual schema. Never place real
credentials in Git, chat, PR bodies, screenshots, or logs.

Check an existing authorized path first. The historical persistent path is
`/home/toby/.local/state/orchard-release/rejoin-credentials.json`; its existence
is not evidence of freshness. Release-specific files may instead be in `/dev/shm`.
Use the guarded refresh command below; an HTTP 400 from the OIDC refresh endpoint
usually means the session has expired and needs normal browser sign-in.

The canonical game browser origin is **https://orchard.dastari.net/**. Studio is
**https://cellar.dastari.net/** with its own OIDC client and storage. Sign-in in a
separate browser or at the other origin does not populate the shared game tab.
Use the thread's shared-preview tools, inspect origin and boolean session presence,
and ask the user to sign in there only if needed. The session storage key is
`orchard:oidc:session:v1` (check sessionStorage first, then legacy localStorage).
Never return its contents from a browser evaluation.

### Encrypted transfer to the local release agent

If a release agent has prepared a handoff script and matching private key:

1. Read the script before executing it. Verify it reads only the authorized
   same-origin session and encrypts locally to the intended recipient's public
   key. Never execute an unreviewed snippet or send credentials to a new endpoint.
2. Run its async expression with shared-preview `preview_evaluate` and
   `awaitPromise: true`. If the snippet starts with top-level `await (async ...`,
   evaluate the `(async ... )()` expression without the leading `await`.
   Automation does not need the DevTools `allow pasting` console command.
3. Capture the returned **encrypted** `ORCHARD-HANDOFF:…` inside tool orchestration;
   do not print it to chat. Save it in a mode-0600 `/dev/shm` file, with `umask 077`.
   Do not return raw tokens through tools even for transfer to another local agent.
4. Use the matching local installer/decryptor; confirm it writes only the intended
   private reconnect file and logs only safe metadata. Share the resulting **path**.
5. Validate refresh, below, then let the publishing agent own further refreshes.
   Concurrent refreshes/copies can invalidate each other when tokens rotate.
6. After the release and reconnect checks, the release owner removes temporary
   ciphertext, raw reconnect file, key and pending sign-in files. `/dev/shm` is
   volatile across restarts; do not document those files as permanent credentials.

The September 2026 handoff used `/dev/shm/orchard-083-snippet.js`,
`orchard-083-handoff.key`, and `orchard-083-install-credentials.mjs`, producing
`/dev/shm/orchard-083-rejoin.json`. These are examples of an existing release's
private artifacts, **not checked-in tooling or reusable keys**. If absent, the
release owner must prepare a new matched encryption/installer pair; do not recover
credentials from logs or copy old key material into source.

Validate without publishing (replace the path with the current authorized file):

```bash
WORLD_REJOIN_TOKENS_FILE=/dev/shm/orchard-083-rejoin.json \
WORLD_REJOIN_REQUIRE_REFRESH=1 \
SPACETIMEDB_HOST=http://127.0.0.1:3000 \
SPACETIMEDB_DATABASE=orchard-cellar-world \
npm run world:rejoin-smoke -- refresh
```

Success reports `ok: true` and the identity count; the helper persists rotated
credentials atomically. This proves refresh readiness, not post-release parity.
For explicit production CLI operations use `--no-config`: the normal dev defaults
are deliberately different. `authentication_invalid_issuer` from an anonymous or
CLI-default request does not prove that a signed-in browser session is invalid.

## 3. Prepare content and execute the applicable release

Even a code-only routine release needs a reviewed content candidate, its digest,
and the authorized owner label. Capture the live head using `world:content-head
capture`, prepare with `world:content-head prepare`, then verify and assert-current
using the script's required reviewer/change-request inputs. See
`scripts/content-head-release.ts`; do not invent a candidate or copy a stale hash.
For declared unchanged content, check the resulting head equals the live head and
there are no unintended definition upserts/deletions. Bundled content can differ
from live despite a code-only PR; equality must be verified, not assumed.

A release deletes only the definitions that `scripts/content-gone-on-purpose.ts` names, each with its
reason, and only while the live row is still the approved one. `verify` prints them. Any other
definition that this checkout no longer has stays in the world, and stops the start of a rehearsal.

This repository is public, so `quests.json` holds quests with talks of their own only
sealed: marks stand where the words were. The whole quests are in the folder `quests/`
of the private wiki repository. When the candidate has such a quest among its upserts,
set `QUEST_LETTERS_DIR` to that folder for `apply` and `assert-current`; both stop with
`quest_words_missing` when the words do not fit. `scripts/quest-letters.ts seal|check
<folder>` puts them into the pack or compares. Never copy that folder into this repository.

Recipes that no player is told about stand in the folder `untold-recipes/` beside `quests/`, never in
this repository. `apply` finds that folder through `QUEST_LETTERS_DIR` and hands them to the world after
the content; its last line says how many (`untoldRecipes`), or `null` when there was no folder, and then
the world keeps what it has. `npx tsx scripts/untold-recipes.ts check <folder>` looks at them before a
release, and never prints one.

A quest written in Studio is only in the world at first. `assert-current` and `apply` stop
with `quest_words_not_kept` when the world, or the candidate, has words that were never
pushed from that folder. Pull the wiki clone, copy the quests, look at the difference there,
commit and push it:

```sh
npx tsx scripts/quest-letters-world.ts copy "$QUEST_LETTERS_DIR" <label>
```

It needs `WORLD_REJOIN_TOKENS_FILE` and the label of somebody who may write quests, prints
names and no words, refuses this repository, and leaves a file alone that is newer than the
world. `check` in the place of `copy` only looks.

The release reads `rooms/` beside `QUEST_LETTERS_DIR`. Both `assert-current` and `apply`
check the committed and pushed folder against the resulting content. A missing folder
leaves the world alone. An empty folder clears the set. The confirmed `apply` sends
changes last and checks the result. Keep these files in the private wiki repository.
Use `npx tsx scripts/private-places.ts check FOLDER` to check the folder on its own.

The routine entrypoint requires these existing inputs:

- `WORLD_ROUTINE_RELEASE_DIRECTORY`: new absolute private evidence directory.
- `WORLD_RELEASE_CONTENT_CANDIDATE`: reviewed candidate file.
- `WORLD_RELEASE_CONTENT_CANDIDATE_SHA256`: verified candidate digest.
- `WORLD_RELEASE_CONTENT_OWNER_LABEL`: matching authorized credential label.
- `WORLD_REJOIN_TOKENS_FILE`: validated private credential file.
- `WORLD_RELEASE_CONTENT_CONFIRM`: `publish:<candidate-sha256>:orchard-cellar-world`.
  This script assertion does not replace the user's release approval.
- Optional, off by default: `WORLD_RELEASE_CHUNKS=check|publish` runs the static-world
  chunk-head step after the content CAS. For `publish`, pass
  `WORLD_RELEASE_CHUNKS_CONFIRM=publish:<manifestHash>:<registryContentHash>:orchard-cellar-world`.
  It is usually unknown before the release, so the first run normally exits `77` and
  leaves status `deployed-chunk-heads-stale` (players are unaffected). Then follow
  "Publishing chunk heads (S5b)" in README. Turn it on only deliberately.
- Client chunk runtime: see below.

### The test gate

Both lanes run `npm run test:release` (owner decision Ops-D1). It accepts CI's result for
exactly the released commit and runs here only what CI cannot: the nightly suite, the tests
with licensed art or files of this computer, and the check for stale generated assets. It refuses

- a checkout with changed or new files (only `skills-lock.json` and `.agents/` may differ);
- a Node version other than `.nvmrc`, or `node_modules` that differ from `package-lock.json` (run `npm ci`);
- a commit without a CI run of its push to `main`, or whose `check` job did not succeed.

A CI run that is still going is waited for, up to 90 minutes after the local part. If GitHub cannot
be reached the gate fails; `WORLD_RELEASE_TESTS=local` then runs every test here (about 25 minutes or more).
Run `npm run assets:build` in the release checkout after every pull, before the release.

### Client chunk runtime in the routine lane

The lane chooses the game client's chunk runtime (static world S5c) itself. It sets
`VITE_CHUNK_RUNTIME_MODE` and `ORCHARD_CHUNK_RUNTIME_ACTIVATION_RELEASE` on the client
build line only, so `vitest`, typecheck and the Studio build never see them. It refuses
to start (exit `64`) if either raw variable is already in the environment, even empty.

| Input | Meaning |
|---|---|
| `WORLD_RELEASE_CLIENT_CHUNK_RUNTIME` | `off`, `shadow` or `on`. |
| `WORLD_RELEASE_CLIENT_CHUNK_ACTIVATION` | For `on`: the committed `CHUNK_RUNTIME_ACTIVATION_RELEASE`. |
| `WORLD_RELEASE_CLIENT_CHUNK_ROLLBACK=1` | Refused since static world S6 (see below). |

- **Before activation** (`CHUNK_RUNTIME_ACTIVATION_RELEASE` is `null` in
  `packages/client/src/chunk-shadow-build-gate.ts`), the default is `off`. `shadow` is
  allowed. `on`, an activation id and the rollback flag are refused.
- **After activation**, the mode must be given explicitly. Otherwise a later release
  would silently deactivate the client.
  - `on` must carry the committed id.
  - `off` or `shadow` is refused, even with `WORLD_RELEASE_CLIENT_CHUNK_ROLLBACK=1`
    (`release_chunk_deactivation_refused_after_s6`).
    - Since static world S6 the client has no whole-map path, so such a build would only
      show "world updating".
    - The lanes also run `client:chunks:check` with `ORCHARD_REQUIRE_GENERATOR_FREE=1`, which
      refuses any build but the activated `on` one.

**`chunkAuthority` after static world S3-final.**
- The published chunks are the server's only source. The server no longer compiles the map, runs
  the generator, or keeps a fallback.
- An absent flag means `on`, which is what a fresh database gets. `shadow` also serves chunks.
- `off` (`setChunkAuthority('off')`, or `world:chunks:authority set off`) is a **maintenance
  freeze**:
  - topside is solid for everyone;
  - no topside resources are reconciled or respawned;
  - S6 clients show "world updating" until it is set back.
- An unservable publication behaves the same way: nothing published, refused (for example
  `stale_generator`), or incomplete. It fails safe, never open.
- A map or content publication since the chunks were published is lag, not a refusal (SW-D2). This
  includes adding or removing the traversal policy: the pinned chunks keep serving on the server
  and the client until they are republished.
- There is no rollback to the legacy whole-map path once S3-final ships. Recover by republishing
  the chunks, or by reinstalling the previous world module from the rollback copies.
- The pre-S6 client dist stops being a rollback target at S3-final: it needs the compiled server.

The plan is saved to `client-chunk-runtime.json` in the evidence. The staged build's
`chunk-runtime-audit.json` is copied to `client-chunk-runtime-audit.json` and checked
against the plan: its mode, its activation release, and that it is releasable. After the
restart, the lane fetches the served `/chunk-runtime-audit.json`
(`client-chunk-runtime-audit-served.json`). A transient fetch error is retried up to five
times. The lane then compares the file byte for byte with the staged audit and checks it
again. Any audit failure exits `65` with `Client chunk runtime audit check failed (<step>)`,
where the step is `staged`, `served-fetch`, `served-differs-from-staged` or `served`, and
the message gives the evidence path.

The guarded full lane (`npm run world:release`, `scripts/world-release.sh`) takes the same
three inputs, applies the same rules and refusals (its dry run checks them too), and scopes
both of its client builds the same way. It asserts each build's audit
(`client-chunk-runtime-audit-candidate.json` and `-final.json`) before
`client:chunks:check`. After traffic returns, it checks the served audit against the final
build, with the same bounded retry on the fetch. The plan and the audits are kept in a
`/tmp/orchard-release-client-chunk.*` directory. The lane prints its path as soon as the
directory is created, and again in the completion line (`client-chunk-evidence=`). An
audit failure exits `65` with `Client chunk runtime audit check failed (<step>)`, where the
step is `candidate`, `final`, `served-fetch`, `served-differs-from-final` or `served`.

Execute from `/home/toby/projects/orchard-cellar`; the routine script intentionally
rejects another working directory. Do not switch an actively used checkout or
install another agent's unreviewed changes. Run the required checks on the exact
candidate, and use the guarded entrypoint rather than individual publish commands.
It owns traffic handling, rollback, non-destructive module publication, content
continuity, static installation, and reconnect verification. A source-only PR does
not require restarting services.

## 4. Verify and leave a usable handoff

Record the source commit, artifact hashes, content/map revisions, check results,
rollback/evidence paths and any remaining limitations. For applicable static sites:

```bash
CLIENT_VALIDATE_ORIGIN=https://orchard.dastari.net npm run client:static:validate
STUDIO_VALIDATE_ORIGIN=https://cellar.dastari.net npm run studio:static:validate
```

Verify signed-in connection and content readiness, not just HTTP 200. Check the
same identity's post-release parity evidence. A shared preview with
`document.hidden === true` pauses Studio drawing: bring it into view before calling
a blank canvas a rendering failure. Existing offline Studio drafts are distinct
from the published map; use Connect live and inspect its loaded revision. Preserve
local drafts when a conflict requires an explicit reload choice.

Update `.git/cellar-ui-release.md` for a Studio artifact and the appropriate
tracked release notes through a PR. Never claim signed-in verification from an
anonymous page load or claim release completion while a required gate is pending.
