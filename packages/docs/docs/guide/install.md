# 安装与启动

## 支持平台

- macOS：Apple Silicon、x86_64
- Linux：aarch64、x86_64

发布站须先具备对应平台 archive；若未发布，installer 会在下载前明确报错。

## Hosted installer

```sh
curl -fsSL https://<host>/node_cli_initializer/install.sh | sh
```

默认安装至 `~/.local/bin/nlab-node-env-init`。临时指定目录：

```sh
curl -fsSL https://<host>/node_cli_initializer/install.sh | \
  NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh
```

CDN 中另有同字节副本：

```sh
curl -fsSL https://s1.zhuanstatic.com/u/node_cli_initializer/static/install.sh | sh
```

脚本默认从 GitLab `master/release/<version>` 下载版本化 `tar.gz` 与 `.sha256`，校验成功后才安装 binary。它不会安装 npm package、JavaScript launcher 或 platform npm package。

## 启动

```sh
nlab-node-env-init
```

首版仅接受根命令、`--help/-h`、`--version/-V`。模式、manager 与两次授权均在 TTY 中选择；未知参数返回 exit code `2`。

## 源码旁本地安装

仓库根执行：

```sh
NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh ./packages/cli/install.sh
/tmp/nlab-node-env-init-bin/nlab-node-env-init
```

此路径会在本机运行 `cargo build --release`，与 hosted installer 的静态下载路径不同。
