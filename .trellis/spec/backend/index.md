# CLI Core Development Guidelines

> Conventions for the `nlab_node_env_initializer` CLI tool — a Node.js command-line tool that initializes node environment management tools (bun / fnm / corepack / nrm) via subcommands with interactive prompts.

> **Note**: This project is a **standalone CLI tool**, not a web service. "Backend" here refers to the CLI core code (entry point, subcommand definitions, lib modules, shell config, tool detection). There is no database, no HTTP server, no API layer.

---

## Tech Stack

| Concern         | Choice                              |
| --------------- | ----------------------------------- |
| Runtime         | Node.js 22+ (`.nvmrc` pins 24.15.0) |
| Language        | TypeScript (strict, ESM-only)       |
| CLI framework   | citty (unjs)                        |
| Prompts         | @clack/prompts                      |
| Logging         | consola                             |
| Terminal color  | picocolors                          |
| Build           | tsdown (rolldown) → `dist/index.mjs`|
| Test            | Vitest                              |
| Lint            | @antfu/eslint-config                |
| Package manager | pnpm (registry: rcnpm internal)     |

---

## Guidelines Index

| Guide                                               | Description                            | Status   |
| --------------------------------------------------- | -------------------------------------- | -------- |
| [Directory Structure](./directory-structure.md)     | Entry point, src layout, dist output   | Filled   |
| [Database Guidelines](./database-guidelines.md)     | N/A — CLI tool has no database         | N/A      |
| [Error Handling](./error-handling.md)               | Cancel handling, process.exit, throws  | Filled   |
| [Logging Guidelines](./logging-guidelines.md)       | consola levels, picocolors formatting  | Filled   |
| [Quality Guidelines](./quality-guidelines.md)       | typecheck, lint, test gates            | Filled   |

---

**Language**: All documentation written in **English**.
