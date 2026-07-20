# pnpm Build Approval Research

## Version facts

- pnpm `approve-builds` 自 10.1.0 增加；`--all` 到 10.32.0 才增加。固定 pnpm `10.12.4` 不可调用 `--all`。
- pnpm 7/9 没有 approve-builds，依赖 lifecycle scripts 依旧版默认执行。
- pnpm 10 默认阻止未批准 script 但 `strictDepBuilds` 默认 false；pnpm 11 默认 strict，发现 pending build 可使 install 非零。
- pnpm 10 使用 `onlyBuiltDependencies` / `ignoredBuiltDependencies`；pnpm 11 以 `allowBuilds` 取代。让所选 pnpm 自己写 policy 比 CLI 自行编辑 YAML 更可靠。
- `dangerouslyAllowAllBuilds` 会允许当前及未来所有传递依赖运行安装脚本，不能作为默认的“服务端免交互”方案。

## Chosen flow

本地 migration 先写 exact `packageManager`，然后通过 Vite+ 调用该 pnpm：

```text
pnpm < 10:   vp install -> vp install --frozen-lockfile
pnpm 10 <10.1.0: mutation 前拒绝（含 prerelease；尚无 approve-builds）
pnpm >=10.1: vp install -- --config.strict-dep-builds=false
              -> vp pm approve-builds
              -> vp install --frozen-lockfile
```

批准动作必须在开发者 TTY 完成，并把 policy 与 lockfile 提交。服务端仅运行 frozen install，不执行 approval UI。

## Primary sources

- pnpm 10 approve-builds: https://pnpm.io/10.x/cli/approve-builds
- pnpm 10 build settings: https://pnpm.io/10.x/settings#onlybuiltdependencies
- pnpm 11 approve-builds: https://pnpm.io/cli/approve-builds
- pnpm 11 allowBuilds: https://pnpm.io/settings#allowbuilds
- Vite+ install/pm wrapper: https://viteplus.dev/guide/install

## Security note

不得通过 `pnpm config list --json` 探测此能力：该输出可能包含本机 registry auth token。实现只根据用户所选 exact semver 决定命令分支，日志不读取 auth config。
