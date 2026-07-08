# Quality Guidelines

> Lint, test, and build gates for this project. Applies to **all** code.

---

## Quality Gates

Run before every commit (per `AGENTS.md`):

```bash
pnpm typecheck   # tsc --noEmit
pnpm lint:fix    # eslint . --fix
pnpm test:run    # vitest run
```

All three must pass. Pre-commit hook (`simple-git-hooks` + `lint-staged`) auto-runs `eslint --fix` on staged files.

Reference: `package.json:12-21, 42-47`

---

## Lint (@antfu/eslint-config)

Configuration: `eslint.config.js`

Key enforced conventions:
- No semicolons
- Single quotes
- 2-space indentation
- No braces for single-statement `if` bodies
- ESM-only imports (`node:` prefix for builtins)
- Formatters enabled (CSS/HTML/Markdown auto-format)

Ignored paths: `dist/`, `node_modules/`, `.opencode/`, `.trellis/`, `.codegraph/`, `*.md`

---

## Test (Vitest)

Configuration: `vitest.config.ts`

- Entry: `test/**/*.test.ts`
- Environment: `node`
- Run: `pnpm test:run` (CI) or `pnpm test` (watch) or `pnpm test:ui` (browser UI)

---

## Build (tsdown)

Configuration: `tsdown.config.ts`

- Entry: `src/index.ts`
- Output: `dist/index.mjs` (ESM, platform: node, target: node22)
- Clean build: `clean: true` (wipes `dist/` each build)
- Sourcemap: enabled
- Minify: disabled
- Deps: `onlyBundle: false` (deps go in `devDependencies`)

---

## Dependency Rules

- All dependencies in `devDependencies` (tsdown bundles).
- `dependencies` stays empty — runtime zero-dependency.
- New runtime dep → also update `tsdown.config.ts` `deps.onlyBundle` list.

Reference: `package.json:25-41`, `tsdown.config.ts:12-14`

---

## Commit Standards

- Conventional Commits format (`feat:`, `fix:`, `chore:`, `docs:`).
- Subject ≤50 chars, body when "why" isn't obvious.
- Never commit secrets, keys, or `dist/` artifacts.
