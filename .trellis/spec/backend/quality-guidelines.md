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

Coverage must include root-route rejection, proxy/parser safety, network state and conservative consumer gates, snapshot hash, Corepack three-state detection, mode-specific phase ordering, byte/mode rollback, migration conflicts, shell idempotence, rerun behavior, and failure injection.

Archive installer regressions must preserve the upstream archive's real top-level directory shape, assert every required companion executable is installed, and verify those paths are included in transaction backup.

Use strict TypeScript, type-only imports, named exports, `node:` built-ins, and no `any`. Keep one test file per focused module. All runtime libraries remain in `devDependencies` and must be included by tsdown's bundle policy.

## Scenario: Docker source E2E

### 1. Scope / Trigger

Applies whenever `test/docker-e2e.sh`, the root CLI source entry, Docker image, proxy wiring, or real Vite+ fixture changes. This E2E validates current source behavior; package/bundle validation remains a separate `pnpm build` gate.

### 2. Signatures

```bash
NLAB_E2E_IMAGE=oven/bun:1.3.14-debian \
NLAB_E2E_PROXY=http://127.0.0.1:7890 \
./test/docker-e2e.sh

docker run --rm -i -v "$ROOT:/workspace:ro" "$IMAGE" bash
bun /workspace/src/index.ts <root flags>
```

### 3. Contracts

- Default image is pinned `oven/bun:1.3.14-debian`; both fake conservative and real aggressive fixtures execute `/workspace/src/index.ts` with Bun.
- Mount the local repo at `/workspace:ro`; source and workspace `node_modules` must remain read-only.
- Docker E2E must not run host `pnpm build`, execute `dist/index.mjs`, install the product package from a registry, or fall back to a host HOME fixture.
- Keep `docker run -i`; the heredoc is the fixture program.
- Real aggressive Vite+ runs directly against taobao by default; no rcnpm bridge or alternate-registry diagnostic path exists.
- Rewrite loopback proxy hosts to `host.docker.internal` and add the host gateway without logging proxy credentials.

### 4. Validation & Error Matrix

| Condition | Result |
|---|---|
| Docker client/daemon unavailable | exit non-zero before any fixture |
| pinned Bun image cannot run local source/dependencies | fail; no `dist` or published-package fallback |
| `NLAB_E2E_PROXY` uses `127.0.0.1` or `localhost` | inject equivalent `host.docker.internal` proxy env |
| fake blocked-network case | exit `3` and preserve fixture rcfile bytes |
| required real probe/consumer fails | fail the E2E before claiming aggressive success |
| any package consumer or startup probe still uses rcnpm | fail static registry audit; nrm source declarations are excluded |

### 5. Good / Base / Bad Cases

- Good: Bun executes local TypeScript; fake shell/idempotence cases pass; real aggressive first run and rerun pass against taobao.
- Base: a host proxy is supplied and rewritten for Docker while the same source fixtures pass.
- Bad: host build produces a green `dist` while changed source/dependencies are not the code executed in Docker.

### 6. Tests Required

- Static regression: Bash syntax passes; script contains pinned Bun image, read-only `/workspace`, and `src/index.ts`; script contains no host build or `/cli/index.mjs` entry.
- Docker fake: Bash/Zsh/Fish, rerun idempotence, legacy positional-route rejection, and blocked-network zero mutation.
- Docker real: upstream-default Vite+/Node/pnpm/nrm package downloads through taobao, five Node/pnpm pairs, `packageManager`, `devEngines.packageManager`, default pnpm, round trip, `.nvmrc`, untouched proto data with preserved init and lower PATH priority, unchanged zz/taobao nrm sources, cleanup, and second aggressive rerun.
- Release gate remains separate: `pnpm build`, `node dist/index.mjs --help`, and `node dist/index.mjs --version`.

### 7. Wrong vs Correct

Wrong:

```bash
pnpm build
docker run --rm -i -v "$ROOT/dist:/cli:ro" node:22 node /cli/index.mjs
```

Correct:

```bash
docker run --rm -i -v "$ROOT:/workspace:ro" oven/bun:1.3.14-debian \
  bun /workspace/src/index.ts --version
```
