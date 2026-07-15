# Network and Transaction Contract

## Scenario: Root toolchain convergence

### 1. Scope / Trigger

This contract applies whenever the root CLI changes network probing, asset consumers, manager state, shell files, global packages, or old-manager cleanup.

### 2. Signatures

```text
nlab-node-env-init [--mode conservative|aggressive]
  [--manager nvm|fnm]
  [--nrm-provider bun|node]
  [--cleanup-old-env]
  [--proxy "KEY=value"] [--non-interactive] [--yes]
```

```typescript
interface GlobalPackageMigrationResult {
  name: string
  spec?: string
  required: boolean
  origins: GlobalPackageOrigin[]
  status: 'installed' | 'failed' | 'not-attempted'
  installedVersion?: string
  reason?: 'unreconstructable-spec' | 'version-not-selected'
  error?: string
}

interface OldManagerCleanupTarget {
  manager: 'nvm' | 'fnm'
  kinds: Array<'launcher' | 'data'>
  path: string
}
```

The root command owns the only orchestration path. Positional legacy command names return exit `2` before startup probes.

### 3. Contracts

- Proxy env allowlist: `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY` and lowercase aliases.
- Mode is selected before network probing. Both modes probe taobao/Node mirror; conservative adds GitHub, aggressive adds the Vite+ installer.
- Every package consumer uses `https://registry.npmmirror.com/`: npm staging, Corepack, Vite+ installer, Vite+ global installs, target pnpm installs, and migration packages. This does not change nrm source configuration or current selection.
- Network state: `ready | cached | degraded | blocked`.
- Conservative phase order begins at `prefetch`; aggressive begins at `backup`, then performs additive Vite+ install/configuration, cutover, verification, and cleanup.
- Aggressive has one provider: Vite+. Non-interactive aggressive requires `--cleanup-old-env`; `--yes` alone never authorizes deletion.
- Aggressive global migration installs one exact package spec per Vite+ command. Ordinary package failure is journaled and does not block remaining packages, PATH cutover, or old-manager cleanup. `nrm` uses the same channel but remains required: install/version/source verification failure stops before cutover.
- `npm` and Corepack follow the Vite+-managed default Node; Vite+ provisions default `pnpm`. They do not enter the old-global reinstall queue. `nrm` remains a user global: use the observed exact version when present, otherwise install the upstream default.
- Inventory is factual. Engine ranges, native addons, missing/conflicting bins, and source kinds never pre-filter an otherwise reconstructable exact package spec. Only an invalid spec or an unselected same-name version becomes `not-attempted`.
- `.nvmrc` is the project Node-version source of truth. When it exists, `.node-version` must be the relative symlink `.node-version -> .nvmrc`; replacement participates in backup and rollback. Never copy or rewrite `.nvmrc`.
- Standalone `PNPM_HOME`, its shell lines, executable directory, and fallback PATH entry remain untouched. The final Vite+ shell block wins command resolution without claiming the old pnpm installation was deleted.
- `RunJournal.globalPackageResults` is updated after each package attempt; cleanup derives Bun removal only from results whose status is `installed` and persists the per-target cleanup result.
- Exit codes: cancel `0`, usage `2`, startup network blocked `3`, execution/verification failure `1`.
- `cached` means the required asset gate can reuse verified cache entries. It does not promise that the complete installation is supported without a network connection.
- A discovered manager executable is inventory evidence, not a cleanup root. Only an executable or manager directory already inside exact `$HOME/.nvm` or `$HOME/.fnm` may produce that launcher root; `/opt/homebrew/bin/fnm` produces no candidate. A captured `FNM_DIR` may add one separate data-root candidate under HOME after realpath, symlink, basename, and FNM-structure validation.

### 4. Validation & Error Matrix

| Condition | Result |
|---|---|
| unknown proxy key, shell syntax, malformed URL, conflicting alias | reject the whole input |
| startup required probe fails in non-interactive mode | exit `3`, no mutation |
| conservative required consumer staging fails | `blocked`, no backup/detach/install |
| aggressive Vite+ installer/shim download or verification fails | rollback additive Vite+/config mutations; do not cut over PATH or clean old environment |
| required nrm install, exact-version check, or zz/taobao verification fails | record nrm failure, rollback reversible state, do not cut over PATH or clean old environment |
| one ordinary global package install fails | record the package error and continue; remove a Bun source only for a successful target install |
| package name/version cannot form an exact safe spec, or a same-name version is not selected | record `not-attempted` with origins; do not pretend target ownership or delete that Bun source |
| `.nvmrc` exists and `.node-version` is a file, wrong link, or broken link | back up the original entry, then atomically replace it with the relative `.nvmrc` symlink |
| `.nvmrc` is absent | leave `.node-version` unchanged; never reverse-generate `.nvmrc` |
| taobao probe or required taobao package consumer fails | stop at its existing gate; never retry against zz or another implicit registry |
| snapshot hash changes before execution | reject stale plan |
| reversible step fails after mutation | run its rollback, then completed-step rollback |
| cleanup requested before verified | reject plan |
| launcher cleanup escapes exact HOME `.nvm/.fnm`, or FNM data cleanup escapes HOME / differs from captured `FNM_DIR` / contains a symlink / lacks known structure | reject that cleanup target |
| one cleanup target fails after verification | continue remaining authorized cleanup, write `partial`, print per-target results, exit `1` without rolling back the verified toolchain |

### 5. Good / Base / Bad Cases

- Good: normal network; all package consumers use taobao, conservative gates consumers before mutation, and aggressive verifies each actual Vite+ installer/shim operation before PATH cutover; fresh shells pass.
- Base: conservative reuses verified assets; aggressive reuses a valid canonical Vite+ installation without upgrading it.
- Bad: any package command falls back to zz/user current registry, or Vite+ bootstrap, target matrix, required nrm, base tool, or fresh-shell verification fails; old PATH and old directories remain available or are restored. Ordinary migrated package bins are not a cutover gate.

### 6. Tests Required

- Unit: proxy parser, probe classification, cache integrity, consumer gate, taobao env/argument propagation for every package manager, exact/default nrm, ordinary per-package failure continuation, immediate journal result persistence, success-driven Bun cleanup, phase validation, byte/mode rollback, `.node-version` relative-symlink identity/rollback, PNPM_HOME retention, newly created Vite+ shim removal, concurrent edits.
- Integration: conservative and aggressive runtimes with fake absolute manager binaries and fault injection.
- Regression: `/opt/homebrew/bin/fnm` yields no launcher candidate; `$HOME/.fnm/bin/fnm` yields `$HOME/.fnm`; captured `$HOME/.local/share/fnm` yields a separate data target; cleanup rejects fake/symlinked data roots, continues after an individual target failure, and returns nonzero.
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

```typescript
const packageRegistry = process.env.npm_config_registry
```

```typescript
if (!pkg.engineCompatible || pkg.bins.length === 0)
  skip(pkg)
writeFileSync('.node-version', readFileSync('.nvmrc'))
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

```typescript
const packageRegistry = 'https://registry.npmmirror.com/'
```

```typescript
const result = installVitePlusGlobal({ spec: `${pkg.name}@${pkg.version}`, ...options })
symlinkSync('.nvmrc', temporaryNodeVersionPath)
renameSync(temporaryNodeVersionPath, '.node-version')
```

## Network

- Proxy text is parsed as data. Never evaluate shell syntax.
- Allow only HTTP(S)/ALL/NO proxy keys, normalize upper/lower aliases, reject conflicting duplicates, and redact credentials.
- Startup probes classify failures. Conservative required assets are fully downloaded, integrity-checked, and staged by their actual consumers.
- Aggressive does not maintain a duplicate fixed Vite+ asset manifest. The official installer and Vite+ shims own downloads; each resulting CLI/runtime is verified before authority cutover.
- The official Vite+ installer and later Vite+ package commands run with `NPM_CONFIG_REGISTRY`/`npm_config_registry` set to `https://registry.npmmirror.com/`.
- The official installer process is awaited asynchronously and captured. This preserves the parent TTY spinner during upstream silent downloads; a synchronous child runner is forbidden for this step because it freezes the renderer event loop.
- Curl asset prefetch uses an async bounded download manager, not `run(..., { stream: true })` or curl's default progress meter.
- Locked manager archives are unpacked in an isolated temporary directory, their release-root layout is normalized, and only the complete expected executable set is atomically installed.
- Every mutable Vite+ authority shim/config file participates in backup, concurrent-change detection, and rollback. Symlink backup preserves link identity and exact relative targets.
- A blocked gate performs zero environment mutation. Partial downloads never become cache entries.

## Scenario: Curl asset prefetch progress manager

### 1. Scope / Trigger

Applies when conservative `prefetchCurlAssets()` downloads assets with `consumer === 'curl'` before the asset gate. Package consumer staging, Bun, npm and Corepack verification stay outside this concurrent pool. Aggressive Vite+ bootstrap does not use this pool.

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
- Runtime: conservative prefetch awaits the async result, writes only verified manifest entries, and stops before backup/mutation when the gate is blocked.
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
conservative: snapshot -> preview -> prefetch -> backup -> install/configure -> verify
aggressive:   snapshot -> preview -> confirm -> backup -> additive install/configure -> cutover -> verify -> cleanup
```

- Aggressive `cleanup` is required by the product flow, explicitly authorized by the final confirmation or non-interactive `--cleanup-old-env`, and may run only after verification.
- Backups preserve original bytes and modes and record absent files.
- Rollback restores only files that still match the transaction's observed mutation; concurrent user edits become manual-merge findings.
- Every step is journaled with planned/executing/final state.
- Destructive cleanup is restricted to exact HOME launcher roots plus the captured, structurally verified FNM data root under HOME; every target rejects symlink escapes.
