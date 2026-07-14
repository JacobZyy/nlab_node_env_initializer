# 并行资产下载与进度展示：技术设计

## 1. Problem

当前 curl 的原始进度表对多资产场景只会重复表头，无法表达“总共多少资产、当前并发哪些、整体还剩多少”。根因不是格式，而是下载路径由 `spawnSync()` 串行执行并直接继承 stdio。

本设计只重构 curl asset prefetch；资产门禁、consumer staging、transaction 顺序不变。

## 2. Architecture

```text
aggressive/conservative runtime
  -> await prefetchCurlAssets(...)
       -> verify existing cache
       -> DownloadManager (bounded concurrency = 2)
            -> async spawn curl
            -> partial/header polling
            -> typed DownloadProgressEvent
       -> DownloadProgressRenderer
            -> TTY: cli-progress.MultiBar
            -> non-TTY: deterministic lifecycle lines
       -> fixed integrity verification
       -> Node checksum/archive pair verification
       -> PrefetchResult
  -> write cache manifest
  -> sequential consumer staging
  -> asset gate
  -> backup/mutation only when gate passes
```

### Module ownership

| Module | Responsibility |
|---|---|
| `src/lib/network/download-manager.ts` | job construction contract, bounded pool, async curl lifecycle, byte sampling, timeout/cancel, integrity, atomic rename, typed events |
| `src/lib/network/download-progress.ts` | event projection, aggregate state, TTY MultiBar and non-TTY line renderer |
| `src/lib/network/prefetch.ts` | cache selection, manager invocation, Node pair verification, `PrefetchResult` classification |
| aggressive/conservative runtimes | await prefetch, persist valid cache entries, run consumer gate sequentially |
| `src/lib/run.ts` | remains the synchronous runner for unrelated commands; download manager does not use `stream: true` |

The download subsystem owns its event types. Renderer and tests import those types rather than casting payloads or parsing text.

## 3. Contracts

Illustrative API; exact field names may adjust during implementation without changing semantics:

```typescript
export interface DownloadManagerOptions {
  concurrency: number
  timeoutMs: number
  env: Record<string, string | undefined>
  signal?: AbortSignal
  onEvent?: (event: DownloadProgressEvent) => void
  runner?: DownloadRunner
}

export type DownloadProgressEvent
  = | { type: 'batch-started', total: number, concurrency: number }
    | { type: 'asset-cached', assetId: string, completed: number, total: number, bytes: number }
    | { type: 'asset-started', assetId: string, index: number, total: number }
    | { type: 'asset-progress', assetId: string, downloadedBytes: number, totalBytes?: number, bytesPerSecond: number, elapsedMs: number }
    | { type: 'asset-completed', assetId: string, completed: number, total: number, bytes: number, elapsedMs: number }
    | { type: 'asset-failed', assetId: string, completed: number, total: number, error: string }
    | { type: 'batch-completed', completed: number, failed: number, cached: number }
```

Rules:

- `download-manager.ts` is the only producer of these events.
- Events carry asset IDs, byte metrics and sanitized error text; never carry full env or credential-bearing URLs.
- Renderer state is a reducer over event order, not a second downloader state machine.
- `onEvent` failures must not leave curl children or terminal renderers running; cleanup occurs in `finally`.

## 4. Download Flow

1. `prefetchCurlAssets()` filters `consumer === 'curl'` and verifies existing entries.
2. Valid cache hits emit `asset-cached`; misses become download jobs in stable asset order.
3. Manager creates at most two workers. Each job receives unique partial and response-header paths containing a run/job identifier.
4. Worker asynchronously spawns curl with:

   ```text
   --fail --silent --show-error --location --retry 3
   --continue-at - --dump-header <header>
   --output <partial> <url>
   ```

5. While curl runs, a bounded timer samples partial file size. The latest successful response header supplies `Content-Length` when available; redirects, chunked responses and missing length fall back to indeterminate progress.
6. Speed uses a short rolling byte/time window; UI formatting never affects download state.
7. On exit `0`, require a non-empty partial file, verify fixed sha256/sha512 when provided, then atomically rename to final cache path.
8. On non-zero exit, timeout, abort or integrity mismatch, kill the child if necessary, remove this job's temporary files and record failure.
9. Continue remaining jobs so the gate can report the complete failed asset set.
10. After all workers settle, run existing Node SHASUMS pair verification and return the final `PrefetchResult`.

## 5. Renderer

### TTY

- Use `cli-progress.MultiBar` with one aggregate bar plus at most `concurrency` active asset bars.
- Known total: label, percentage, downloaded/total, speed, ETA.
- Unknown total: activity marker, downloaded bytes, speed and elapsed time; do not invent a percentage.
- Cached items advance aggregate state without starting an activity bar.
- Failures use the MultiBar-safe logging path, then retain a concise failed result.
- Asset labels are width-bounded so narrow terminals remain usable.
- `stop()` is idempotent and always called from `finally`.

### Non-TTY / CI

Only lifecycle transitions produce lines:

```text
[2/13] 开始 Node 22.21.0 archive
[2/13] 完成 Node 22.21.0 archive · 19.9 MiB · 39s
[3/13] 缓存 proto 0.58.2 · 8.1 MiB
[4/13] 失败 Node 24.15.0 archive · curl exit 28
```

No cursor control, animation ticks or raw curl progress are emitted.

## 6. Concurrency and Safety

- Concurrency applies only to immutable curl downloads targeting distinct temporary files.
- Default `2` is an internal constant/options default; it is not a CLI surface.
- Queue order is deterministic; result ordering follows original asset order even if jobs finish out of order.
- Fixed integrity and Node pair integrity remain mandatory before final entries are accepted.
- A failed required asset blocks the gate; no backup or mutation is allowed.
- Consumer staging and proto/npm/Bun operations stay sequential because they share install/config directories.
- Cache manifest is written once by the runtime after manager completion, preserving only verified entries.
- Per-run unique temporary paths prevent two workers from sharing a partial file. Cross-process cache locking is not introduced in this task.

## 7. Compatibility

- `prefetchCurlAssets()` becomes async; both callers already live inside async `prefetch` plan steps and must explicitly `await` it.
- Existing `PrefetchResult`, cache manifest and asset gate formats remain compatible.
- Existing sync `run()` remains available for managers and consumer commands.
- `cli-progress` is installed in `devDependencies`; `deps.onlyBundle: [/.*/]` must still produce one executable `dist/index.mjs` with no runtime dependency install.
- No new positional input, subcommand or public flag.

## 8. Trade-offs

| Decision | Reason | Cost |
|---|---|---|
| `cli-progress.MultiBar` | Purpose-built concurrent TTY bars and non-TTY support | One bundled library |
| Do not use Listr2 | Avoid replacing/duplicating existing plan and transaction model | Custom small queue/event layer |
| Do not use Clack tasks as engine | Clack tasks model is primarily sequential; single progress does not represent concurrent assets | Renderer is separate from prompts |
| Poll partial file size | Stable across curl versions and avoids parsing human output | Sampling timer and optional total size |
| Concurrency `2` | Useful overlap without aggressively saturating proxy/VPN | Less peak throughput than larger pools |
| All-settled downloads | Preserve complete failure reporting and reusable verified downloads | Some work continues after first required failure |

## 9. Failure and Rollback Shape

This phase is pre-mutation, so rollback means process/file cleanup rather than environment restoration:

- terminate timed-out/aborted curl child;
- stop sampling timers and renderer;
- delete the failed job's temporary header/partial files;
- never rename an unverified partial file;
- return failed asset IDs to the existing gate;
- leave verified final cache entries reusable for the next run.

## 10. Coordination With Concurrent Repository Work

- `.trellis/tasks/07-14-curl-bootstrap-standalone-entry/` is independently owned and must not be edited or staged by this task.
- During this planning turn, that concurrent work introduced modifications to `src/lib/managers/proto.ts`, `src/lib/plans/aggressive-runtime.ts`, `test/aggressive-runtime.test.ts` and `test/proto-manager.test.ts`. `aggressive-runtime.ts` is a confirmed overlap point, not a hypothetical risk.
- It subsequently modified backend `network-transaction`, `error-handling` and `quality` specs. Implementation and final spec updates must use those landed versions as the new baseline rather than this planning-turn snapshot.
- Before implementation, re-read `git status`, task state, `prefetch.ts`, `run.ts`, `package.json` and `pnpm-lock.yaml`; the curl-bootstrap task may land overlapping changes after this plan was written.
- Resolve source overlap semantically; never overwrite another task's uncommitted work or restore files wholesale.
- Stage explicit paths only. Avoid `git add .` while both task directories are untracked.

## 11. References

- Node.js async child processes: <https://nodejs.org/api/child_process.html>
- cli-progress MultiBar: <https://www.npmjs.com/package/cli-progress>
- Clack prompts/progress: <https://bomb.sh/docs/clack/packages/prompts/>
- Listr2 task output: <https://listr2.kilic.dev/task/output.html>
- curl options: <https://curl.se/docs/manpage.html>
