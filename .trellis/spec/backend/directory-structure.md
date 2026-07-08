# Directory Structure

> How CLI core code is organized in this project.

---

## Overview

This is a **multi-subcommand CLI tool** bundled by tsdown into one file (`dist/index.mjs`). The source is split by responsibility: entry point registers subcommands, each subcommand delegates to shared lib modules for detection, shell config, install, and migration.

---

## Directory Layout

```
nlab_node_env_initializer/
├── src/
│   ├── index.ts          # Entry — shebang + main command (subCommands registry + global flags)
│   ├── types.ts          # Shared TypeScript types (InstallMethod, ToolName, CliContext, DetectionResult...)
│   ├── constants.ts      # NRM_REGISTRIES, TOOL_BIN_PATHS, SHELL_RC_MAP, NVM_LINE_PATTERNS, BUN_ACCEPTABLE_METHODS...
│   ├── commands/         # Subcommand definitions (citty defineCommand)
│   │   ├── bun.ts        # Install bun via official curl script
│   │   ├── fnm.ts        # Install fnm + nvm→fnm migration (most complex)
│   │   ├── corepack.ts   # Install corepack via bun -g + activate pnpm
│   │   ├── nrm.ts        # Install nrm + preset 8 registries
│   │   └── all.ts        # Orchestrate bun → fnm → corepack → nrm in order
│   └── lib/              # Shared library modules
│       ├── run.ts        # spawnSync wrapper + RunError
│       ├── detect.ts     # Tool detection (which/inferMethodFromPath/getVersion/detectTool/detectNvm/detectNode)
│       ├── shell.ts      # Shell config: detectShell/buildSnippet/markerBlock/atomicWrite/removeNvmLines
│       ├── install.ts    # installBun/installFnm/installCorepack/installNrm (official curl scripts)
│       ├── uninstall.ts  # uninstallTool by method (brew/cargo/npm-global/bun-global/binary/node-bundled)
│       ├── nvm.ts        # nvm enumeration + migration plan + executeMigration
│       ├── failure.ts    # FailureList accumulator + printSummary
│       └── confirm.ts    # confirmOrYes wrapper (--yes short-circuit)
├── test/
│   ├── index.test.ts     # Vitest entry point
│   ├── run.test.ts       # run() + RunError + timeout
│   ├── detect.test.ts    # inferMethodFromPath + detectTool
│   ├── shell.test.ts     # detectShell/buildSnippet/removeNvmLines/markerBlock idempotency
│   ├── nvm.test.ts       # enumerateNvmVersions/buildMigrationPlan/executeMigration
│   ├── failure.test.ts   # FailureList add/hasCritical/printSummary
│   └── docker-e2e.sh     # Docker E2E test script (4 scenarios: fresh/nvm-migrate/idempotent/all)
├── dist/
│   └── index.mjs         # tsdown bundle output (gitignored, zero runtime deps)
├── tsdown.config.ts      # Build config: entry, format, platform, deps.onlyBundle
├── tsconfig.json         # strict, ESM, verbatimModuleSyntax, noUncheckedIndexedAccess
├── eslint.config.js      # @antfu/eslint-config + formatters
├── vitest.config.ts      # include: test/**/*.test.ts, environment: node
├── package.json          # devDependencies only (bundle strategy)
├── .npmrc                # registry → rcnpm internal
├── .nvmrc                # Node version pin
└── AGENTS.md             # Project conventions for AI agents
```

---

## Module Organization

### Entry point (`src/index.ts`)

1. **Shebang** — `#!/usr/bin/env node` must be the first line (required for `bin` field).
2. **Imports** — `node:` built-in first, then third-party, then local commands.
3. **Main command** — `defineCommand({ meta, args, subCommands })`. **No `run()`** — citty v0.2.2 calls main.run after subcommand if both defined (double-execution bug). Let citty auto-print help when no subcommand given.
4. **Bootstrap** — `runMain(main)` at file bottom.

Reference: `src/index.ts:1-44`

### Subcommand pattern (`src/commands/*.ts`)

Each subcommand follows the same skeleton:

```typescript
export const <tool> = defineCommand({
  meta: { name, description },
  args: { yes, registry, verbose },  // shared global flags
  async run({ args }): Promise<CommandResult> {
    // 1. Build ctx from args
    // 2. detectTool(tool, preferred) → log status
    // 3. If installed && acceptable → skip
    // 4. If installed && !acceptable → confirmOrYes → uninstallTool → install
    // 5. install<Tool>(ctx)
    // 6. writeShellConfig (if tool needs PATH/env)
    // 7. failures.printSummary()
    // 8. return { ok, completed, failures }
  },
})
```

### Lib modules (`src/lib/*.ts`)

| Module | Responsibility | Key exports |
|--------|---------------|-------------|
| `run.ts` | Synchronous shell execution | `run()`, `RunError` |
| `detect.ts` | Tool presence + method detection | `which()`, `inferMethodFromPath()`, `detectTool()`, `detectNvm()`, `detectNode()` |
| `shell.ts` | Shell rcfile management | `detectShell()`, `getRcFiles()`, `writeShellConfig()`, `removeNvmLines()` |
| `install.ts` | Official install scripts | `installBun()`, `installFnm()`, `installCorepack()`, `installNrm()` |
| `uninstall.ts` | Method-based uninstall | `uninstallTool()` |
| `nvm.ts` | nvm→fnm migration | `enumerateNvmVersions()`, `buildMigrationPlan()`, `executeMigration()` |
| `failure.ts` | Failure accumulation + summary | `FailureList` |
| `confirm.ts` | Prompt wrapper | `confirmOrYes()` |

---

## Naming Conventions

| Item             | Rule                          | Example               |
| ---------------- | ----------------------------- | --------------------- |
| Source files     | `kebab-case.ts`               | `shell.ts`            |
| Command files    | `<tool>.ts` in `commands/`    | `bun.ts`, `fnm.ts`    |
| Lib files        | `<concern>.ts` in `lib/`      | `detect.ts`, `run.ts` |
| Test files       | `<name>.test.ts` in `test/`   | `shell.test.ts`       |
| Exports          | named exports (no `default`)  | `export function foo` |
| Constants        | `UPPER_SNAKE_CASE`            | `NRM_REGISTRIES`      |
| Types            | `PascalCase`                  | `CliContext`          |

---

## Build Output

- tsdown bundles everything into `dist/index.mjs` (ESM, platform: node, target: node22).
- `dist/` is gitignored — never commit build artifacts.
- `package.json` `bin` field points to `dist/index.mjs`.
- All runtime dependencies are bundled — `dependencies` stays empty, everything in `devDependencies`.

Reference: `tsdown.config.ts`, `package.json`

---

## Forbidden Patterns

- Do not add runtime `dependencies` to `package.json` — use `devDependencies` only (tsdown bundles).
- Do not define `run()` on the main command alongside `subCommands` — citty v0.2.2 double-execution bug.
- Do not import from `dist/` in source or tests.
- Do not create circular imports between `lib/` modules (commands orchestrate, libs don't call each other except via explicit dependency chain).
