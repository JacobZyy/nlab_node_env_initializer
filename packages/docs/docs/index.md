---
layout: home

hero:
  name: nlab-node-env-init
  text: 让团队与本机使用同一套 Node 工具链
  tagline: 先收敛开发机，再把 Node、pnpm 与依赖构建授权写进项目仓库。
  image:
    src: /img/terminal.svg
    alt: Terminal
  actions:
    - theme: brand
      text: 快速开始
      link: /guide/install
    - theme: alt
      text: 为什么需要它
      link: /guide/why

features:
  - title: 机器环境收敛
    details: 根命令交互选择保守 nvm/fnm 或激进 Vite+，准备团队支持的 Node/pnpm 版本。
  - title: 项目契约落库
    details: zz 把 Node、pnpm 与 build-script 授权固化为可提交文件，开发机和服务端共同消费。
  - title: 变更先预览
    details: 首次确认前零修改；文件冲突、安装失败和不可回滚的环境清理都明确报告。
---

## 问题不只在“有没有安装 Node”

同一个项目在成员甲机器成功、成员乙机器失败，常见原因并非业务代码，而是仓库没有完整声明运行工具链：Node 版本不同、pnpm 版本不同、全局 CLI 命中不同副本，registry 状态也可能不同。只安装一个版本管理器，并不会自动消除这些漂移。

`nlab-node-env-init` 分两层处理：

1. **开发机层**：准备一致、可复用的 Node/pnpm 环境，并安全迁移旧工具链。
2. **项目层**：把精确版本与依赖构建授权写回仓库，让开发者和服务端按同一份声明安装。

[了解四类漂移与边界 →](/guide/why)

## 最短路径

安装后先初始化机器，再在项目目录生成项目契约：

```sh
curl -fsSL https://nlabtool.zhuanspirit.com/node_cli_initializer/install.sh | sh
nlab-node-env-init

cd /path/to/project
nlab-node-env-init zz
```

`zz` 会预览 `.nvmrc`、`.node-version`、`package.json` 及本地安装/授权动作；确认后才修改。完成后提交这些声明、lockfile 与 pnpm policy，服务端只需执行 frozen install。

[查看完整快速开始 →](/guide/install)

## 两种机器初始化模式

- **保守模式**：复用已有 nvm 或 fnm，安装固定 Node/pnpm 组合，只清理归属明确的冲突 provider。
- **激进模式**：安装 Vite+，迁移可重建 global package，再经 fresh inventory 授权清理旧环境。

[选择适合的模式 →](/guide/modes)
