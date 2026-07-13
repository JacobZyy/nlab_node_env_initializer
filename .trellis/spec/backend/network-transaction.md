# Network and Transaction Contract

## Scenario: Root toolchain convergence

### 1. Scope / Trigger

This contract applies whenever the root CLI changes network probing, asset consumers, manager state, shell files, global packages, or old-manager cleanup.

### 2. Signatures

```text
nlab-node-env-init [--mode conservative|aggressive]
  [--manager nvm|fnm]
  [--nrm-provider bun|node]
  [--global-provider bun|proto]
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

### 5. Good / Base / Bad Cases

- Good: normal network, all actual consumers stage successfully, plan executes and fresh shells verify.
- Base: verified assets are reused and the normal installation network remains available.
- Bad: curl succeeds but npm/Corepack/Bun/proto staging fails; the gate remains blocked.

### 6. Tests Required

- Unit: proxy parser, probe classification, cache integrity, consumer gate, phase validation, byte/mode rollback, concurrent edits.
- Integration: conservative and aggressive runtimes with fake absolute manager binaries and fault injection.
- E2E: `docker run -i` temporary HOME fixture for bash/zsh/Fish, rerun idempotence, legacy-route rejection, and network zero-mutation.
- Assertion: Docker heredoc fixtures require `-i`; without it, `bash` can exit `0` without executing the fixture.

### 7. Wrong vs Correct

Wrong:

```bash
docker run --rm image bash <<'EOF'
```

Correct:

```bash
docker run --rm -i image bash <<'EOF'
```

## Network

- Proxy text is parsed as data. Never evaluate shell syntax.
- Allow only HTTP(S)/ALL/NO proxy keys, normalize upper/lower aliases, reject conflicting duplicates, and redact credentials.
- Startup probes classify failures; every required asset is fully downloaded and integrity-checked in cache.
- curl success is insufficient: the actual npm/Corepack/Bun/proto consumer required by the plan must pass staging.
- A blocked gate performs zero environment mutation. Partial downloads never become cache entries.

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
