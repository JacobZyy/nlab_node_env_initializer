# Quality Guidelines

## Required gates

```bash
pnpm typecheck
pnpm lint:fix
pnpm test:run
pnpm build
git diff --check
node dist/index.mjs --help
node dist/index.mjs --version
test/docker-e2e.sh
```

Unit tests never use the real network or HOME. Mutation tests use a temporary HOME and fake binaries; E2E must print its isolation root and assert the real HOME is untouched.

Coverage must include root-route rejection, proxy/parser safety, network state and consumer gates, snapshot hash, Corepack three-state detection, phase ordering, byte/mode rollback, migration conflicts, shell idempotence, rerun behavior, and failure injection.

Archive installer regressions must preserve the upstream archive's real top-level directory shape, assert every required companion executable is installed, and verify those paths are included in transaction backup.

Use strict TypeScript, type-only imports, named exports, `node:` built-ins, and no `any`. Keep one test file per focused module. All runtime libraries remain in `devDependencies` and must be included by tsdown's bundle policy.
