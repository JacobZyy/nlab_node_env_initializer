# Frontend Development Guidelines

> **N/A — This is a CLI tool with no UI layer.**

> This project (`nlab_node_env_initializer`) is a command-line tool. There are no frontend components, hooks, state management, or browser UI. The files below are retained for structural consistency with the Trellis spec scaffold but are either marked N/A or repurposed for TypeScript conventions that apply to the CLI source.

---

## What IS relevant (cross-cutting TypeScript conventions)

Two files below contain conventions that apply to **all** TypeScript code in this project, including CLI source:

| Guide                                             | Description                          | Status  |
| ------------------------------------------------- | ------------------------------------ | ------- |
| [Type Safety](./type-safety.md)                   | TypeScript strict conventions        | Filled  |
| [Quality Guidelines](./quality-guidelines.md)     | Lint, test, build gates              | Filled  |

## What is N/A (no browser/frontend layer)

| Guide                                             | Reason                              |
| ------------------------------------------------- | ----------------------------------- |
| [Directory Structure](./directory-structure.md)   | No frontend — see backend spec      |
| [Component Guidelines](./component-guidelines.md) | No UI components                     |
| [Hook Guidelines](./hook-guidelines.md)           | No React/Vue hooks                   |
| [State Management](./state-management.md)         | No client state — CLI is stateless   |

---

**Language**: All documentation written in **English**.
