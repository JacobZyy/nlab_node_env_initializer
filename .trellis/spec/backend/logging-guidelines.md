# Logging Guidelines

## Scenario: Interactive execution lifecycle

### 1. Scope / Trigger

Applies whenever a plan, transaction step, rollback, cleanup, or final outcome is shown in the terminal. Internal domain objects must not leak as raw JSON into the default human interface.

### 2. Signatures

```typescript
formatConservativePreview(preview, plan): string
formatAggressivePreview(preview, plan): string
formatStepStarted(description): string
formatStepCompleted(description, result): string
formatStepFailed(description, error): string
formatRollback(description, result?): string
formatExecutionSummary({ plan, outcome, backupDir, journalPath, cleanupState }): string
```

`ExecutionContext` exposes `onStepStarted`, `onStepCompleted`, `onStepFailed`, `onRollbackStarted`, and `onRollbackCompleted` lifecycle callbacks.

### 3. Contracts

- `PlanStep.description` is the single user-visible step label; `id` remains the journal identifier.
- Build the complete plan and render its preview before confirmation.
- Do not write the execution journal or run a step until confirmation succeeds.
- `--yes` skips only the prompt; it does not hide the preview.
- Default terminal output is human-readable. Structured state remains in the journal; no public `--json` mode exists.

### 4. Validation & Error Matrix

| Condition | Output |
|---|---|
| user rejects confirmation | exit 0; no journal or mutation |
| step succeeds | completed description plus optional result message |
| step fails | failed description and error, followed by rollback progress |
| rollback result fails | explicit manual-check warning |
| verified toolchain with retained old directories | partial completion |
| complete success | completed count, journal path, backup path |

### 5. Good / Base / Bad Cases

- Good: aggressive preview names Corepack/nvm/fnm/legacy proto detach, Vite+ install, migrated packages, retained `.proto`, manual findings, and cleanup behavior.
- Base: conservative preview lists manager, five Node/pnpm pairs, providers, default, assets, and ordered steps.
- Bad: `consola.log(JSON.stringify({ preview, outcome }, null, 2))` exposes internal payloads and makes authorization unreadable.

### 6. Tests Required

- Formatter unit tests assert mode, providers, destructive impact, migration exceptions, references, partial and failure summaries.
- Transaction tests assert start -> complete/fail -> rollback event order.
- Docker E2E asserts the displayed ordered plan and per-step completion while preserving existing idempotence and zero-mutation checks.

### 7. Wrong vs Correct

Wrong:

```typescript
consola.log(JSON.stringify({ preview, outcome }, null, 2))
```

Correct:

```typescript
consola.log(formatAggressivePreview(preview, plan))
if (!await promptConfirm('确认执行以上计划？'))
  return 0
```

- Use `consola` for progress, warnings, failures, and final reports; prompts own interactive UI.
- Print the environment snapshot and plan preview before authorization, then a per-step result and final complete/partial/failed status.
- `--verbose` may show commands and diagnostics but never raw proxy credentials, tokens, URL queries, or unredacted child environments.
- Distinguish `ready`, `cached`, `degraded`, and `blocked`; do not turn a curl-only success into a consumer success.
- Reports must identify skipped conflicts, manual-reference findings, rollback conflicts, and retained old directories.
- Keep command output actionable: name the failed operation and retry boundary without dumping secrets.
