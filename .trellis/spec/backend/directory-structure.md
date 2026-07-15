# Directory Structure

## Ownership

```text
src/index.ts                 root CLI declaration and exit-code boundary
src/app.ts                   network -> snapshot -> choice -> plan -> execution -> report
src/constants.ts             target versions, URLs, registries, managed markers
src/types.ts                 shared domain contracts
src/lib/network/             proxy parsing, probes, assets, cache, consumer gate
src/lib/managers/            nvm/fnm adapters, Vite+ installer, legacy manager inventory
src/lib/plans/               conservative/aggressive preview and runtime
src/lib/migration/           global inventory, dedupe, references, wrappers, cleanup
src/lib/transaction/         plan validation, backup, journal, rollback
test/*.test.ts               isolated unit/integration contracts
test/docker-e2e.sh           isolated HOME shell/E2E fixture
```

## Boundaries

- `src/index.ts` defines `run()` and must not define `subCommands`.
- `src/commands/` must not exist; old names are rejected as unknown positional input.
- Conservative network prefetch/consumer validation finishes before mutation. Aggressive delegates downloads to the official Vite+ installer/shims and verifies additive state before PATH cutover.
- Plans describe order; runtimes perform mutations through transaction helpers.
- The exact Node/pnpm matrix has one owner in `src/constants.ts`.
- All runtime imports are bundled into the sole `dist/index.mjs` output.

## Forbidden

- Tool-specific compatibility routes (`bun`, `fnm`, `corepack`, `nrm`, `all`, `setup`, `network`).
- Mutation from snapshot, probe, preview, or prefetch modules.
- Direct writes to user config without backup and concurrent-change protection.
- Runtime `dependencies` or imports from `dist/`.
