# 为什么需要它

## 典型现象

同一提交在一台机器能安装、另一台机器 lockfile 变化；本地能启动，服务端却失败；明明升级过某个全局 CLI，终端实际命中的仍是旧版。这些问题通常被笼统称为“Node 环境问题”，实则来自四组相互独立的状态。

| 漂移            | 仓库缺少什么           | 常见结果                                  |
| --------------- | ---------------------- | ----------------------------------------- |
| Node 版本       | 项目级 exact version   | 语法、原生依赖和运行时行为不一致          |
| package manager | exact pnpm 版本        | lockfile 被不同版本反复改写，安装规则不同 |
| 全局 CLI        | 唯一、可解释的命令来源 | 切换 Node 后命令消失，或 PATH 命中旧副本  |
| registry        | 明确的下载源状态       | 国内下载不稳定，或个人配置与团队预期不同  |

安装 nvm、fnm 或 Vite+ 只解决“机器能否切换 Node”。若项目未声明版本，版本管理器仍不知道该选谁；若 `package.json` 未锁定 pnpm，团队和服务端仍可能生成不同 lockfile。

## 两层契约

### 机器环境：`nlab-node-env-init`

根命令负责开发机：

- 保守模式复用 nvm/fnm，补齐固定 Node/pnpm 组合。
- 激进模式由 Vite+ 管理工具链，迁移可重建 global package，并在 fresh preview 后清理旧 provider。
- nrm 的 `taobao` 与 `zz` 配置属于机器级下载源配置，不写入业务项目。

这一步解决“本机是否具备团队支持的运行环境”，不会替项目猜版本。

### 项目仓库：`nlab-node-env-init zz`

在项目根执行 `zz`，把选择固化为仓库可提交的契约：

- `.nvmrc` 保存 exact Node version。
- `.node-version` 相对链接到 `.nvmrc`，避免两份声明漂移。
- `package.json#packageManager` 保存 exact pnpm version。
- pnpm 10.1+ 的 build-script 决策由 pnpm 原生交互写入 policy；lockfile 与 policy 一并提交。

Vite+、nvm/fnm、开发者终端与服务端由此消费同一份版本事实，而不是依赖口头约定或某个人的全局安装。

## 它不承诺什么

- 不把 registry 凭据写入项目，也不读取或打印本机 npm auth 配置。
- 不默认批准全部依赖构建脚本；pnpm 10.1+ 仍由开发者逐项决定。
- 不保证任意 Node/pnpm 组合兼容；自定义版本由项目自行验证。
- 不把机器 cleanup 伪装成可回滚事务；破坏性动作会在执行前再次展示。

下一步：[快速开始](/guide/install)；需要逐项了解写入规则时，查看[详细配置](/guide/configuration)。
