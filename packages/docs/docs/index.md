---
layout: home

hero:
  name: nlab-node-env-init
  text: 统一 Node 工具链
  tagline: 先整机器；再锁 exact Node、pnpm 与 build-script policy。
  image:
    src: /img/terminal.svg
    alt: 工具链初始化终端
  actions:
    - theme: brand
      text: 快速开始
      link: /guide/install
    - theme: alt
      text: 为何需要
      link: /guide/why

features:
  - title: 收敛机器
    details: 复用 nvm/fnm，或迁至 Vite+；备齐团队 Node/pnpm。
    link: /guide/modes
    linkText: 选择模式
  - title: 固化项目
    details: zz 写入 exact 版本、lockfile 与 build-script policy。
    link: /guide/configuration
    linkText: 查看契约
  - title: 先看后改
    details: mutation 前预览；清理前 fresh 探测并二次确认。
    link: /guide/safety
    linkText: 查看边界
---

## 最短路径

先初始化机器；再于项目根固化契约：

```sh
curl -fsSL https://nlabtool.zhuanspirit.com/node_cli_initializer/install.sh | sh
nlab-node-env-init

cd /path/to/project
nlab-node-env-init zz
```

`zz` 不绑定初始化模式；fresh 采用能提供所选 exact pair 的 Vite+、nvm 或 fnm。完成后提交版本声明、lockfile 与 pnpm policy；服务端仅跑 frozen install。

[读快速开始](/guide/install) · [辨四类漂移](/guide/why)
