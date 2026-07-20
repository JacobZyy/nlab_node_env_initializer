# 为什么需要它

同码异果，多非业务代码之过，乃四类状态漂移：

| 漂移            | 仓库所缺           | 后果                             |
| --------------- | ------------------ | -------------------------------- |
| Node            | exact version      | 语法、原生依赖、运行行为不一     |
| package manager | exact pnpm version | lockfile 反复改写，安装规则不一  |
| global CLI      | 唯一且可解释之来源 | 切 Node 后消失，或 PATH 命中旧版 |
| registry        | 明确下载源         | 下载不稳，个人配置异于团队       |

装 nvm、fnm 或 Vite+，只得切换能力；项目未声明 exact 版本，漂移仍存。

## 两层契约

### 机器：`nlab-node-env-init`

- 保守：复用 nvm/fnm，补固定 Node/pnpm。
- 激进：交 Vite+ 管理，迁 global package；fresh preview 后清旧 provider。
- nrm `taobao`、`zz` 仅属机器，不写业务仓库。

### 项目：`nlab-node-env-init zz`

- `.nvmrc`：exact Node。
- `.node-version`：相对链接至 `.nvmrc`。
- `package.json#packageManager`：exact pnpm。
- pnpm 10.1+：原生交互写 build-script policy；与 lockfile 同交。

开发机、服务端由此共食一份版本事实。

## 不作之事

- 不读写 registry auth。
- 不全准依赖 build script。
- 不担保任意 Node/pnpm 组合。
- 不伪称 destructive cleanup 可回滚。

详见[快速开始](/guide/install)、[安全边界](/guide/safety)。
