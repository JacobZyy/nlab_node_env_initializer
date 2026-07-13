# CLI Core Development Guidelines

This repository ships one root workflow for converging Node/pnpm toolchains. It is a transactional CLI, not a web service and not a collection of tool-specific subcommands.

## Stack

- Node.js 22+, strict ESM TypeScript
- citty root command and `@clack/prompts`
- tsdown single-file bundle: `dist/index.mjs`
- Vitest plus isolated temporary-HOME E2E
- all bundle inputs in `devDependencies`; published runtime has zero dependencies

## Guides

- [Directory Structure](./directory-structure.md)
- [Network and Transaction Contract](./network-transaction.md)
- [Error Handling](./error-handling.md)
- [Logging Guidelines](./logging-guidelines.md)
- [Quality Guidelines](./quality-guidelines.md)
- [Database Guidelines](./database-guidelines.md) (not applicable)
