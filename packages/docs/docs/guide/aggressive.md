# 激进模式

分四阶段。核心安装、配置若败即止；global migration 单项败则留证，仍可进 cleanup 授权。

## 1. 安装

- 复用 canonical `~/.vite-plus/bin/vp`；否则下载并执行上游 installer。
- 注入 Node mirror、`https://registry.npmmirror.com/` 与标准 proxy。
- 备 default Node/pnpm、五个 Node、三个 pnpm，并装 nrm。

## 2. 配置

- 确保 `zz=https://rcnpm.zhuanspirit.com/`。
- 移除 `.nrmrc` 对 built-in `taobao` 的 custom 覆盖；执行 `nrm use taobao`。
- 原子写 Vite+ shell block；并发变动则拒绝覆盖。

## 3. 迁 globals

fresh 盘 nvm/fnm/Homebrew/PNPM_HOME/Bun globals；同名 exact semver 取本机最高版。可重建者只发一条 `vp install -g ...`。无论其成败，皆回读一次 `vp list -g --json` 判实绩。

## 4. 清旧环境

再 fresh 探测 shell reference、manager root、Homebrew formula、PNPM_HOME、Bun global 与潜在丢包；展示 exact 范围，二次确认后始删。

- provider 走官方卸载或安全 path guard。
- Bun globals 全删，Bun runtime 留。
- runtime reference 只报，不改文件、不停进程。
- 单项失败仍续；终以 partial exit `1`。

删除门禁见[安全边界](/guide/safety)。
