# Directory Structure

> How CLI core code is organized in this project.

---

## Overview

This is a **single-entry CLI tool** bundled by tsdown into one file (`dist/index.mjs`). The source is intentionally flat — one entry point defines the command, parses args, and drives the interactive flow.

---

## Directory Layout

```
nlab_node_env_initializer/
├── src/
│   └── index.ts          # Single entry — shebang + command definition + run logic
├── test/
│   └── index.test.ts     # Vitest entry point (one per AGENTS.md convention)
├── dist/
│   └── index.mjs         # tsdown bundle output (gitignored, zero runtime deps)
├── tsdown.config.ts      # Build config: entry, format, platform, deps.onlyBundle
├── tsconfig.json         # strict, ESM, verbatimModuleSyntax
├── eslint.config.js      # @antfu/eslint-config + formatters
├── vitest.config.ts      # include: test/**/*.test.ts, environment: node
├── package.json          # devDependencies only (bundle strategy)
├── .npmrc                # registry → rcnpm internal
├── .nvmrc                # Node version pin (24.15.0)
└── AGENTS.md             # Project conventions for AI agents
```

---

## Module Organization

### Entry point pattern

All CLI logic lives in `src/index.ts`. The file follows this structure:

1. **Shebang** — `#!/usr/bin/env node` must be the first line (required for `bin` field).
2. **Imports** — `node:` built-in first, then third-party packages.
3. **Command definition** — `defineCommand({ meta, args, run })`.
4. **Bootstrap** — `runMain(main)` at file bottom.

Reference: `src/index.ts:1-56`

### When to split into modules

Currently single-file. Split into `src/` submodules when:
- A distinct responsibility emerges (e.g., `src/templates/`, `src/utils/fs.ts`).
- The file exceeds ~300 lines or 3+ unrelated concerns.
- Shared logic is needed by both CLI and tests.

Proposed future layout (when growth warrants):
```
src/
├── index.ts          # entry — command definition, delegates to modules
├── prompts/          # interactive prompt flows (@clack/prompts wrappers)
├── templates/        # scaffold templates / preset configs
├── utils/            # fs operations, package.json manipulation, etc.
└── types.ts          # shared TypeScript types
```

---

## Naming Conventions

| Item             | Rule                          | Example               |
| ---------------- | ----------------------------- | --------------------- |
| Source files     | `kebab-case.ts`               | `package-manager.ts`  |
| Test files       | `<name>.test.ts` in `test/`   | `index.test.ts`       |
| Directories      | `kebab-case`                  | `templates/`, `utils/`|
| Config files     | tool convention               | `tsdown.config.ts`    |
| Exports          | named exports (no `default`)  | `export function foo` |
| Constants        | `UPPER_SNAKE_CASE`            | `const TEMPLATE_DIR`  |

---

## Build Output

- tsdown bundles everything into `dist/index.mjs` (ESM, platform: node, target: node22).
- `dist/` is gitignored — never commit build artifacts.
- `package.json` `bin` field points to `dist/index.mjs`.
- All runtime dependencies are bundled — `dependencies` stays empty, everything in `devDependencies`.

Reference: `tsdown.config.ts:1-16`, `package.json:9-11`

---

## Forbidden Patterns

- Do not add runtime `dependencies` to `package.json` — use `devDependencies` only (tsdown bundles).
- Do not create `src/` subdirectories without a clear boundary — keep flat until justified.
- Do not import from `dist/` in source or tests.
