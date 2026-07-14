# Context Reset Handoff

## Resume Target

- Repository: `/Users/jacobzha/Documents/workspace/okr-zhuanzhuan/nlab_node_env_initializer`
- Task: `.trellis/tasks/07-14-asset-download-progress-manager`
- Task status: `in_progress`
- Trellis phase: Phase 3.4 boundary; implementation, check, validation, and spec update are done, but commit/archive are not authorized by this task.
- Current branch at planning time: `nlab_node_env_initializer-feature-7161-6`
- Base commit at planning time: `1fb6252 chore(release): v2.0.1`
- Codex mode: inline; `implement.jsonl` / `check.jsonl` are seed-only and do not need curation.

The current Trellis task pointer is session-scoped and may disappear after context reset. The task directory and this handoff are the durable source of truth.

## User Intent

The raw curl stdout added in v2.0.1 is not useful: redirects and multiple assets repeatedly print `% Total / % Received` tables without communicating aggregate progress. Replace that output with a first-class download progress experience.

The user explicitly asked to:

1. research common CLI progress approaches;
2. account for multiple/parallel downloads in the aggressive plan;
3. encapsulate this work in an independent module;
4. create a Trellis task now, then clear context before implementation;
5. preserve concurrent work from another task in the same repository.

## Frozen Planning Decisions

- Current implementation is serial; parallelism is new behavior.
- Only immutable `consumer === 'curl'` assets enter the concurrent pool.
- Default download concurrency is `2`; no public `--concurrency` flag.
- Use async `spawn()` for curl. Do not parse or forward curl's human progress meter.
- Keep curl `--fail`, redirect, retry and resume semantics; add `--silent --show-error`.
- Derive live bytes from the partial file; use response `Content-Length` when reliable and fall back to indeterminate progress when unavailable.
- Download engine and terminal renderer are separate modules connected by typed events.
- TTY renderer uses `cli-progress.MultiBar`; non-TTY emits deterministic lifecycle lines only.
- npm/Corepack/Bun/proto consumer staging and transaction mutations remain sequential.
- Fixed digest, Node SHASUMS pair verification, cache manifest and asset-gate semantics remain intact.
- Any required failure blocks backup/mutation. Verified successful assets may remain reusable in cache.
- No subcommand, alias, JSON mode or global rewrite of synchronous `run()`.
- Version bump, commit and publish are outside this planning authorization.

## Primary Artifacts

Read these completely before implementation:

1. `prd.md` — requirements, acceptance criteria, explicit out-of-scope items.
2. `design.md` — module boundaries, event contract, data flow, renderer behavior and trade-offs.
3. `implement.md` — ordered checklist, review gates, test matrix and rollback points.
4. `.trellis/spec/backend/network-transaction.md`
5. `.trellis/spec/backend/error-handling.md`
6. `.trellis/spec/backend/logging-guidelines.md`
7. `.trellis/spec/backend/quality-guidelines.md`

## Code Evidence Captured During Planning

- `src/lib/network/prefetch.ts` used a sequential `for...of`, called synchronous `run()`, and set `stream: true` for curl.
- `src/lib/run.ts` used `spawnSync()` and inherited stdio when streaming; that blocks event-loop-driven custom progress.
- aggressive and conservative runtimes both call the shared `prefetchCurlAssets()` inside async prefetch steps, so both must `await` the new async API.
- aggressive asset planning can produce multiple Node checksum/archive pairs, Current Node assets and proto binary assets.
- proto/npm/Bun consumer verification operates on shared state and must not be folded into the curl worker pool.
- `package.json` version was `2.0.1`; all runtime libraries lived in `devDependencies`.
- `tsdown.config.ts` bundled all dependencies into one non-code-split `dist/index.mjs`.

These facts were true at planning time. Re-read the files before coding because parallel work is active.

## Concurrent Work Warning

Another task was being created and implemented concurrently:

```text
.trellis/tasks/07-14-curl-bootstrap-standalone-entry/
```

During this planning session, the worktree changed underneath this task. The observed external dirty paths were:

```text
.trellis/spec/backend/error-handling.md
.trellis/spec/backend/network-transaction.md
.trellis/spec/backend/quality-guidelines.md
src/lib/managers/proto.ts
src/lib/plans/aggressive-runtime.ts
test/aggressive-runtime.test.ts
test/proto-manager.test.ts
```

`src/lib/plans/aggressive-runtime.ts` and the backend specs are confirmed overlap points. These changes were not made, staged or reverted by this task.

On resume:

- treat the list as a dated snapshot, not a guarantee of current state;
- inspect whether the other task is still dirty, committed or archived;
- re-read its landed code/spec contracts before editing overlap points;
- never modify or stage the other task directory;
- never use `git add .`; stage explicit task-owned paths only;
- preserve all unrelated dirty work and avoid whole-file restoration commands.

## Exact Resume Sequence

```bash
cd /Users/jacobzha/Documents/workspace/okr-zhuanzhuan/nlab_node_env_initializer
python3 ./.trellis/scripts/get_context.py
python3 ./.trellis/scripts/get_context.py --mode phase
git status --short
cat .trellis/tasks/07-14-asset-download-progress-manager/handoff.md
cat .trellis/tasks/07-14-asset-download-progress-manager/prd.md
cat .trellis/tasks/07-14-asset-download-progress-manager/design.md
cat .trellis/tasks/07-14-asset-download-progress-manager/implement.md
python3 ./.trellis/scripts/task.py validate 07-14-asset-download-progress-manager
python3 ./.trellis/scripts/get_context.py --mode phase --step 1.4 --platform codex
```

If `get_context.py` reports no current task after reset, continue planning from the explicit task path above. Do not use `task.py start` merely to restore a pointer: it changes status to `in_progress`.

Implementation has already started and completed in the current worktree. Do not re-run `task.py start`.

The original pre-implementation resume command was:

```bash
python3 ./.trellis/scripts/task.py start 07-14-asset-download-progress-manager
```

If resuming from here, inspect current diff and continue at the explicit commit/archive authorization boundary.

## Current Verification

At handoff creation time:

- `task.json` parsed successfully;
- `prd.md`, `design.md`, `implement.md` were complete with no unresolved placeholders;
- `task.py validate 07-14-asset-download-progress-manager` passed;
- task status remained `planning`;
- no business-code changes were made by this task;
- no files were staged, committed, pushed or published by this task.

## Implementation Result

Implemented:

- `src/lib/network/download-manager.ts` async bounded queue for curl assets, default concurrency `2`.
- `src/lib/network/download-job.ts` per-job curl lifecycle, unique partial/header files, sampling, integrity and cleanup.
- `src/lib/network/download-runner.ts` async `spawn()` runner with timeout/abort kill and sanitized errors.
- `src/lib/network/download-progress.ts` and `download-progress-tty.ts` typed event renderers: non-TTY lifecycle lines, TTY `cli-progress.MultiBar`.
- `prefetchCurlAssets()` is now async and emits typed events; cache hit, fixed integrity and Node SHASUMS pair verification semantics are preserved.
- aggressive/conservative runtimes explicitly `await` curl prefetch; package/proto/Bun/Corepack consumer verification remains serial.
- `cli-progress` and `@types/cli-progress` are in `devDependencies`; `dependencies` remains empty and tsdown bundles `cli-progress` into `dist/index.mjs`.
- Added focused tests for manager concurrency/order/cleanup/redaction, renderer non-TTY behavior, and async prefetch behavior.
- Updated `.trellis/spec/backend/network-transaction.md` with the executable curl prefetch progress-manager contract.

Verification passed:

- `pnpm typecheck`
- `pnpm lint:fix`
- `pnpm test:run`
- `pnpm build`
- `git diff --check`
- `node dist/index.mjs --help`
- `node dist/index.mjs --version`
- `test/docker-e2e.sh` (Docker daemon unavailable; script ran identical isolated local HOME fixture and passed)
- bundle check confirmed `cli-progress` in `dist/index.mjs`
- package check confirmed runtime `dependencies` empty

Outstanding:

- No commit, push, publish, task archive, or version-management action was performed because the task PRD marks those out of scope without later explicit authorization.
