# Type Safety

> TypeScript conventions for this project. Applies to **all** TypeScript code (CLI source, tests, config).

---

## Overview

This project uses **TypeScript in strict mode** with additional safety flags. The type system is the primary contract — there is no runtime validation library (Zod/Yup) because the CLI's input comes from typed `citty` args and `@clack/prompts` return values.

Reference: `tsconfig.json:1-26`

---

## TypeScript Configuration

| Setting                    | Value    | Why                                         |
| -------------------------- | -------- | ------------------------------------------- |
| `strict`                   | `true`   | Full strict mode — no implicit any          |
| `verbatimModuleSyntax`     | `true`   | Forces `import type` for type-only imports  |
| `noUncheckedIndexedAccess` | `true`   | Array/object index → `T \| undefined`       |
| `noFallthroughCasesInSwitch` | `true` | Exhaustive switch handling                  |
| `noImplicitOverride`       | `true`   | `override` keyword required                 |
| `module`                   | `Preserve` | ESM-only, no CJS interop                  |
| `target`                   | `ESNext` | Latest language features                    |

---

## Type Organization

Currently single-file — types are inline. As the codebase grows:

- **Shared types** → `src/types.ts` (project-wide contracts).
- **Module-local types** → top of the module file (not exported unless reused).
- **Test types** → inline in test files or `test/types.ts`.

---

## Import Type Rule

With `verbatimModuleSyntax: true`, **must** use `import type` for type-only imports:

```typescript
// Correct — value import
import { defineCommand, runMain } from 'citty'
import process from 'node:process'

// Correct — type-only import
import type { CommandArgs } from 'citty'
```

Reference: `src/index.ts:2-6`

---

## Common Patterns

### Argument typing via citty

citty's `defineCommand` infers arg types from the `args` definition. Access via destructuring in `run()`:

```typescript
defineCommand({
  args: {
    name: { type: 'positional', description: 'Project name', required: false },
    template: { type: 'string', alias: ['t'], description: 'Template preset' },
    yes: { type: 'boolean', alias: ['y'], default: false },
  },
  async run({ args }) {
    // args.name: string | undefined
    // args.template: string | undefined
    // args.yes: boolean
  },
})
```

Reference: `src/index.ts:14-31`

### Coercion for output

When interpolating into strings, coerce to `String()` to satisfy strict checks and picocolors typing:

```typescript
consola.info(`Target project: ${pc.cyan(String(projectName))}`)
```

Reference: `src/index.ts:47`

---

## Forbidden Patterns

| Pattern                | Why forbidden                          | Use instead                    |
| ---------------------- | -------------------------------------- | ------------------------------ |
| `any`                  | Bypasses type safety                   | `unknown` + narrowing          |
| `as` assertion         | Hides type mismatch                    | Proper typing / type guard     |
| `as unknown as`        | Double bypass — red flag               | Fix the source type            |
| `!` non-null assertion | Suppresses `undefined`                 | Explicit `undefined` check     |
| `// @ts-ignore`        | Silences real errors                   | Fix the type error             |
| Implicit `any` from `noImplicitAny` | Strict mode catches this     | Annotate the parameter         |

---

## Testing Types

Tests use Vitest's typed assertions:

```typescript
import { describe, expect, it } from 'vitest'

describe('cli', () => {
  it('should be defined', () => {
    expect(true).toBe(true)
  })
})
```

Reference: `test/index.test.ts:1-7`
