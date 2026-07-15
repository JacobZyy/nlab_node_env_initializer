# Corepack enable/global/use semantics

Research date: 2026-07-15

## Official behavior

- [`corepack enable [... name]`](https://github.com/nodejs/corepack/blob/main/README.md#corepack-enable-name) creates package-manager shims next to Corepack. Selecting `pnpm` creates both supported pnpm binaries, `pnpm` and `pnpx`.
- [`corepack install -g`](https://github.com/nodejs/corepack/blob/main/README.md#corepack-install--g--global--nameversion) installs a selected package-manager release as the default used outside projects that declare `packageManager`. It is not required merely to expose pnpm shims.
- [`corepack use pnpm@<version>`](https://github.com/nodejs/corepack/blob/main/README.md#corepack-use-nameversion) writes the current project's `package.json` and runs an install. It is unsuitable for a HOME environment preset.
- [`corepack pnpm ...`](https://github.com/nodejs/corepack/blob/main/README.md#corepack-binary-nameversion--args) invokes pnpm and forwards the remaining arguments. Therefore `corepack pnpm use <version>` is not Corepack version selection.
- Node's documented normal flow is `corepack enable`, after which project `packageManager` declarations select versions on demand: [Node 22 Corepack docs](https://nodejs.org/download/release/v22.4.1/docs/api/corepack.html).

## Local compatibility probe

The fnm-managed Node `24.15.0` on the development machine bundles Corepack `0.34.6`.

```text
corepack enable pnpm --install-directory <temp>
=> creates <temp>/pnpm and <temp>/pnpx

corepack enable pnpm pnpx --install-directory <temp>
=> Usage Error: Invalid package manager name 'pnpx'
```

## Decision

The `fnm-node-globals` preset executes only:

```bash
fnm exec --using 24.15.0 corepack enable pnpm
```

It does not install/upgrade Corepack with npm, set a Corepack global pnpm default, use legacy `prepare --activate`, or mutate a project with `corepack use`.
