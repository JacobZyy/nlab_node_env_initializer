# Network and Transaction Contract

## Scenario: Root toolchain convergence

### 1. Scope / Trigger

This contract applies whenever the root CLI changes network probing, asset consumers, manager state, shell files, global packages, or old-manager cleanup.

### 2. Signatures

```text
nlab-node-env-init [--mode conservative|aggressive]
  [--manager nvm|fnm]
  [--nrm-provider bun|node]
  [--global-provider bun|vite-plus]
  [--cleanup-old-env|--keep-old-env]
  [--proxy "KEY=value"] [--non-interactive] [--yes]
```

The root command owns the only orchestration path. Positional legacy command names return exit `2` before startup probes.

### 3. Contracts

- Proxy env allowlist: `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY` and lowercase aliases.
- Network state: `ready | cached | degraded | blocked`.
- Phase order: `prefetch -> backup -> detach -> install -> configure -> verify -> cleanup`.
- Exit codes: cancel `0`, usage `2`, startup network blocked `3`, execution/verification failure `1`.
- `cached` means the required asset gate can reuse verified cache entries. It does not promise that the complete installation is supported without a network connection.
- A discovered manager executable is inventory evidence, not a cleanup root. Only an executable or manager directory already inside exact `$HOME/.nvm` or `$HOME/.fnm` may produce that root as a cleanup candidate; `/opt/homebrew/bin/fnm` produces no candidate.

### 4. Validation & Error Matrix

| Condition | Result |
|---|---|
| unknown proxy key, shell syntax, malformed URL, conflicting alias | reject the whole input |
| startup required probe fails in non-interactive mode | exit `3`, no mutation |
| required consumer staging fails | `blocked`, no backup/detach/install |
| snapshot hash changes before execution | reject stale plan |
| reversible step fails after mutation | run its rollback, then completed-step rollback |
| cleanup requested before verified | reject plan |
| cleanup path escapes exact HOME allowlist or is a symlink | reject cleanup |
| interactive cleanup validation fails after verification | delete nothing, write `partial`, print the failure and summary, exit `1` without rolling back the verified toolchain |

### 5. Good / Base / Bad Cases

- Good: normal network, all actual consumers stage successfully, plan executes and fresh shells verify.
- Base: verified assets are reused and the normal installation network remains available.
- Bad: curl succeeds but npm/Corepack/Bun/Vite+ staging fails; the gate remains blocked.

### 6. Tests Required

- Unit: proxy parser, probe classification, cache integrity, consumer gate, phase validation, byte/mode rollback, symlink identity/relative-target rollback, newly created Vite+ shim removal, concurrent edits.
- Integration: conservative and aggressive runtimes with fake absolute manager binaries and fault injection.
- Regression: `/opt/homebrew/bin/fnm` yields no cleanup candidate; `$HOME/.fnm/bin/fnm` yields exactly `$HOME/.fnm`; one invalid target prevents every prevalidated target from being deleted.
- E2E: `docker run -i` temporary HOME fixture for bash/zsh/Fish, rerun idempotence, legacy-route rejection, and network zero-mutation.
- Assertion: Docker heredoc fixtures require `-i`; without it, `bash` can exit `0` without executing the fixture.

### 7. Wrong vs Correct

Wrong:

```bash
docker run --rm image bash <<'EOF'
```

```typescript
// A binary location is not a removable manager root.
dirname(dirname('/opt/homebrew/bin/fnm')) // /opt/homebrew
```

Correct:

```bash
docker run --rm -i image bash <<'EOF'
```

```typescript
const root = resolve(home, '.fnm')
const pathFromRoot = relative(root, resolve(managerPath))
const insideRoot = pathFromRoot === ''
  || (!isAbsolute(pathFromRoot) && pathFromRoot !== '..' && !pathFromRoot.startsWith(`..${sep}`))
const cleanupRoot = insideRoot ? root : undefined
```

## Network

- Proxy text is parsed as data. Never evaluate shell syntax.
- Allow only HTTP(S)/ALL/NO proxy keys, normalize upper/lower aliases, reject conflicting duplicates, and redact credentials.
- Startup probes classify failures; every required asset is fully downloaded and integrity-checked in cache.
- curl success is insufficient: the actual npm/Corepack/Bun/Vite+ consumer required by the plan must pass staging.
- Curl asset prefetch uses an async bounded download manager, not `run(..., { stream: true })` or curl's default progress meter.
- Locked manager archives are unpacked in an isolated temporary directory, their release-root layout is normalized, and only the complete expected executable set is atomically installed.
- Every installed executable, Vite+ shim, and mutable wrapper/config file participates in backup, concurrent-change detection, and rollback. Symlink backup preserves link identity and the exact relative target instead of dereferencing it.
- Versioned Vite+ runtime/package directories are additive reusable caches; rollback removes their authority shims but does not delete downloaded cache directories.
- A blocked gate performs zero environment mutation. Partial downloads never become cache entries.

## Scenario: Curl asset prefetch progress manager

### 1. Scope / Trigger

Applies when `prefetchCurlAssets()` downloads assets with `consumer === 'curl'` before the asset gate. Package consumer staging, isolated Vite+ toolchain installation, Bun, npm and Corepack verification stay outside this concurrent pool.

### 2. Signatures

```typescript
prefetchCurlAssets(assets, cacheDir, env, existingEntries, {
  runner?: DownloadRunner
  concurrency?: number
  timeoutMs?: number
  renderer?: DownloadProgressRenderer
  onEvent?: (event: DownloadProgressEvent) => void
}): Promise<PrefetchResult>
```

`DownloadProgressEvent` is the only event contract for progress rendering: `batch-started`, `asset-cached`, `asset-started`, `asset-progress`, `asset-completed`, `asset-failed`, and `batch-completed`.

### 3. Contracts

- Default curl concurrency is `2`; queue order follows input order and final entries preserve input order.
- Curl args must include `--fail --silent --show-error --location --retry 3 --continue-at - --dump-header <header> --output <partial> <url>`.
- Each job owns unique partial and header paths for the current run. Only verified non-empty partials may be atomically renamed into final cache entries.
- Events carry asset IDs and byte metrics only; never emit full child env, proxy credentials, or credential-bearing URLs.
- TTY renderer may use `cli-progress.MultiBar`; non-TTY renderer prints only lifecycle lines, never sampling ticks.

### 4. Validation & Error Matrix

| Condition | Result |
|---|---|
| verified cache hit | emit `asset-cached`; do not start curl |
| curl non-zero, timeout, abort, empty file | delete job temp files; mark asset failed |
| sha256/sha512 mismatch | delete partial; no final cache entry |
| Node SHASUMS/archive pair mismatch | remove both pair entries from accepted result |
| any required curl asset fails | `PrefetchResult.state = blocked`; no backup/mutation |

### 5. Good / Base / Bad Cases

- Good: multiple uncached curl assets run concurrently up to `2`, complete out of order, and return entries in original asset order.
- Base: cache hits plus downloads share one progress batch, and package/Vite+/Bun/Corepack consumers still verify sequentially after curl prefetch.
- Bad: raw curl `% Total` table appears in CLI output, or a failed partial file remains as a cache entry.

### 6. Tests Required

- Unit: concurrency cap, out-of-order completion, cache hit without runner call, checksum mismatch cleanup, failure aggregation, abort/timeout behavior, secret redaction.
- Renderer: TTY known/unknown size projection and non-TTY deterministic lifecycle lines without ANSI cursor controls.
- Runtime: aggressive and conservative prefetch await the async result, write only verified manifest entries, and stop before backup/mutation when the gate is blocked.
- Build: `cli-progress` stays in `devDependencies`, is bundled into `dist/index.mjs`, and `dependencies` remains empty.

### 7. Wrong vs Correct

Wrong:

```typescript
run('curl', args, { stream: true })
```

Correct:

```typescript
await prefetchCurlAssets(assets, cacheDir, env, manifest, { onEvent })
```

## Transaction

Required phase order:

```text
snapshot -> preview -> prefetch -> backup -> detach -> install -> verify -> cleanup
```

- `cleanup` is optional, explicitly authorized, and may run only after verification.
- Backups preserve original bytes and modes and record absent files.
- Rollback restores only files that still match the transaction's observed mutation; concurrent user edits become manual-merge findings.
- Every step is journaled with planned/executing/final state.
- Destructive cleanup is restricted to a prevalidated allowlist under the exact HOME and must reject symlink escapes.
