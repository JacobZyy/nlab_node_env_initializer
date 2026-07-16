# 激进模式

激进模式分四阶段；核心安装或配置失败会停止，global migration 的单项失败则保留证据并继续到 cleanup 授权。

## 1. 安装 Vite+

- 复用 canonical `~/.vite-plus/bin/vp`，否则下载上游 installer 后执行。
- 显式注入 Node mirror、`https://registry.npmmirror.com/` 与当前标准 proxy 环境。
- 准备 default Node/default pnpm、五个 Node 版本、三个 pnpm 版本，并安装 nrm。

## 2. 配置

- 确保 `zz=https://rcnpm.zhuanspirit.com/`。
- 移除 `.nrmrc` 对 built-in `taobao` 的 custom 覆盖，再执行 `nrm use taobao`。
- 原子更新 shell 文件中的 Vite+ managed block；并发变化时拒绝覆盖。

## 3. 迁移 globals

fresh 盘点 nvm/fnm/Homebrew/PNPM_HOME/Bun globals；同名 exact semver 取本机最高版本。所有可重建 package 只发一条 `vp install -g ...`；无论该命令成功与否，均回读一次 `vp list -g --json` 判定实际结果。

## 4. 清理旧环境

再次 fresh 探测并展示准确 shell reference、manager root、Homebrew formula、PNPM_HOME 内容、Bun global 与潜在丢失 package。第二次确认后才执行：

- 旧 manager/provider 依其官方方式卸载或经安全 path guard 删除。
- Bun global 全部移除，但 Bun runtime 保留。
- runtime reference 只报告，不改写文件、不停进程。
- 单项失败继续，最终以 partial exit `1`。
