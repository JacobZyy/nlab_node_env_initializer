# Logging Guidelines

> How logging and terminal output work in this CLI tool.

---

## Overview

CLI output uses two complementary libraries:

| Library       | Purpose                              |
| ------------- | ------------------------------------ |
| `consola`     | Structured log levels (info/success) |
| `picocolors`  | Terminal text coloring               |
| `@clack/prompts` | UI banners (intro/outro/cancel)   |

Reference: `src/index.ts:3-6`

---

## Log Levels (consola)

| Level         | When to use                              | Example                              |
| ------------- | ---------------------------------------- | ------------------------------------ |
| `consola.info`    | Informational progress messages      | `consola.info('Target project: ...')`|
| `consola.success` | Task completed successfully          | `consola.success('Initialized ...')` |
| `consola.warn`    | Non-fatal warnings                   | (future use)                         |
| `consola.error`   | Failures before exit                 | (future use)                         |
| `consola.debug`   | Verbose debug output (dev only)      | (future use)                         |

Reference: `src/index.ts:47, 52`

---

## Terminal Coloring (picocolors)

Use `picocolors` (imported as `pc`) for emphasis. Nest modifiers for compound styles.

Reference: `src/index.ts:33, 47, 49`

```typescript
// Banner: cyan background + black text
p.intro(pc.bgCyan(pc.black(' nlab node env initializer ')))

// Highlight a value in cyan
consola.info(`Target project: ${pc.cyan(String(projectName))}`)

// Success: green text
p.outro(pc.green('Setup complete!'))
```

### Color usage rules

| Intent          | Color         |
| --------------- | ------------- |
| Success / done  | `pc.green()`  |
| Highlight value | `pc.cyan()`   |
| Warning         | `pc.yellow()` |
| Error           | `pc.red()`    |
| Banner bg       | `pc.bgCyan()` |

- Use color **sparingly** — one highlighted value per line, not whole sentences.
- Always pass strings through `String()` when interpolating possibly-non-string values into colored output: `pc.cyan(String(projectName))`.

---

## Prompt UI (@clack/prompts)

| Function     | Purpose                         |
| ------------ | ------------------------------- |
| `p.intro()`  | Opening banner (start of CLI)   |
| `p.outro()`  | Closing banner (end of CLI)     |
| `p.cancel()` | Cancel banner (user aborted)    |
| `p.text()`   | Text input prompt               |
| `p.select()` | (future) selection prompt       |
| `p.confirm()`| (future) yes/no prompt          |

### Flow pattern

```
p.intro(banner)
  → prompts + logic
  → consola.info / consola.success
p.outro(banner)
```

Reference: `src/index.ts:33-49`

---

## Forbidden Patterns

- Do not use `console.log` — use `consola` for leveled, consistent output.
- Do not over-color — makes terminal unreadable.
- Do not print raw `undefined` / objects — coerce with `String()` or `JSON.stringify()`.
- Do not skip `p.intro` / `p.outro` — they frame the CLI experience.
