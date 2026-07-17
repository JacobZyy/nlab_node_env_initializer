---
layout: home

hero:
  name: nlab-node-env-init
  text: 一次收敛 Node 与 pnpm 环境
  tagline: 原生 Rust CLI；交互选择保守 nvm/fnm，或激进迁移至 Vite+。
  image:
    src: https://s1.zhuanstatic.com/u/node_cli_initializer/static/media/terminal.svg
    alt: Terminal
  actions:
    - theme: brand
      text: 开始安装
      link: /guide/install
    - theme: alt
      text: 了解两种模式
      link: /guide/modes

features:
  - title: 保守模式
    details: 复用已有 nvm 或 fnm，精确安装固定 Node/pnpm 组合，仅清理可证明归属的冲突 provider。
  - title: 激进模式
    details: 安装 Vite+，迁移可重建 global package，再经 fresh inventory 授权清理旧环境。
  - title: 安全可见
    details: 首次确认前零 mutation；破坏性清理前再次列出准确路径、formula、package 与影响。
---

## 一条命令安装

正式域名就绪后：

```sh
curl -fsSL https://<host>/install.sh | sh
nlab-node-env-init
```

亦可从 `https://s1.zhuanstatic.com/u/node_cli_initializer/static/install.sh` 取得同字节副本。安装脚本按当前 OS/arch 下载原生 binary，并先校验 SHA-256。
