# Quality Guidelines

> Code standards and quality gates for this CLI tool.

---

## Quality Gates

These commands **must pass** before committing (per `AGENTS.md`):

```bash
pnpm typecheck   # tsc --noEmit — no type errors
pnpm lint:fix    # eslint . --fix — auto-fix + enforce style
pnpm test:run    # vitest run — all tests pass
```

### Git hooks (auto-enforced)

| Hook         | Command             | Config                     |
| ------------ | ------------------- | -------------------------- |
| pre-commit   | `pnpm lint-staged`  | runs `eslint --fix` on all staged files |

Reference: `package.json:42-47`

---

## Code Style (@antfu/eslint-config)

The project uses `@antfu/eslint-config` with formatters enabled. Key enforced rules:

| Rule                  | Convention                              |
| --------------------- | --------------------------------------- |
| Semicolons            | **None** — no semicolons                |
| Quotes                | Single quotes                           |
| Indentation           | 2 spaces                                |
| If/else single line   | No braces for single-statement bodies   |
| Imports               | ESM-only, `node:` prefix for builtins   |
| Trailing comma        | Always (all/multi-line)                 |
| Equality              | `===` / `!==` (strict)                  |

Reference: `eslint.config.js:1-13`, `src/index.ts:51-52`

```typescript
// Correct — no braces for single statement
if (!args.yes)
  consola.success(`Initialized ${String(projectName)}`)
```

---

## TypeScript Discipline

Per `tsconfig.json`:

| Setting                    | Value  | Impact                                   |
| -------------------------- | ------ | ---------------------------------------- |
| `strict`                   | true   | Full strict mode                         |
| `verbatimModuleSyntax`     | true   | Use `import type` for type-only imports  |
| `noUncheckedIndexedAccess` | true   | Index access returns `T \| undefined`    |
| `noFallthroughCasesInSwitch` | true | No fallthrough in switch cases           |
| `noImplicitOverride`       | true   | Must use `override` keyword              |
| `module`                   | Preserve | ESM-only                               |

### Rules

- Use `import type` for type-only imports (enforced by `verbatimModuleSyntax`).
- Handle `undefined` from indexed access — never assume `arr[0]` exists.
- Do not use `any` — use `unknown` + type narrowing if type is uncertain.
- Avoid `as` assertions unless interfacing with untyped external data.

---

## Testing (Vitest)

- Test files live in `test/` and match `**/*.test.ts`.
- Environment: `node` (not jsdom — this is a CLI, not browser).
- One test file per lib module: `run.test.ts`, `detect.test.ts`, `shell.test.ts`, `nvm.test.ts`, `failure.test.ts`.
- `index.test.ts` is the smoke-test entry point.

Reference: `vitest.config.ts`, `test/*.test.ts`

### Rules

- Test file naming: `<unit>.test.ts` (one per lib module).
- Group related tests with `describe()`.
- Use `expect().toBe()` for primitives, `toEqual()` for objects.
- Use `tmpdir` for filesystem-isolated tests (see `shell.test.ts`).
- No real network/subprocess calls in unit tests — mock or stub.
- Docker E2E tests (`test/docker-e2e.sh`) cover real install + migration, run separately (not in `pnpm test:run`).

---

## Dependency Strategy

| Rule                                                      | Why                                   |
| --------------------------------------------------------- | ------------------------------------- |
| All deps in `devDependencies`                             | tsdown bundles to `dist/index.mjs`    |
| `dependencies` stays empty                                | Runtime zero-dependency output        |
| New bundleable dep → update `tsdown.config.ts` `deps.onlyBundle` | Ensure correct bundling       |

Reference: `tsdown.config.ts:12-14`, `package.json:25-41`

---

## Forbidden Patterns

- No `console.log` in source (use `consola`).
- No runtime `dependencies` in `package.json`.
- No `any` types.
- No CommonJS (`require`, `module.exports`) — ESM-only.
- No committing `dist/` artifacts.
