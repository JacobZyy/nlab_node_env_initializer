# Vite+ 项目上下文切换能力 spike

## 结论

Vite+ 0.2.4 能按项目 `.node-version` 与 `packageManager` 独立解析并自动切换 Node/pnpm；未声明 pnpm 时，可以通过预装 `pnpm@latest` 提供默认版本。

macOS arm64 + Node 14 需要一个安装期 fallback：使用同版本 x64 Vite+ binary + Rosetta，把官方 `darwin-x64` Node 14 预装进同一 `VP_HOME`。预装后仍由原生 arm64 Vite+ shim 自动切换；Node 14 运行 x64，Node 16+ 保持 arm64，无需双 `VP_HOME` 或运行时 wrapper。

## 测试边界

- 日期：2026-07-14
- Vite+：0.2.4
- Vite+ 源码参考：`voidzero-dev/vite-plus@19efdd05866f3eb9181654649dee27b8571c4a4d`
- 机器：macOS arm64；Rosetta 可用
- Node mirror：`https://npmmirror.com/mirrors/node`
- package registry：本机 `zz` 当前网络失败，能力测试临时使用 `https://registry.npmjs.org` + `http://127.0.0.1:7890`
- 隔离：真实 HOME/PATH 未修改；使用 `/tmp/nlab-vp-capability-demo-*` 下的独立 `HOME`、`VP_HOME`

`zz` consumer 尚未通过，不得把本次功能通过解释为正式资产门禁通过。

## Demo

脚本：`research/viteplus-switch-demo.sh`

fixtures：

| fixture | Node | pnpm |
|---|---:|---:|
| `node14-pnpm7` | 14.21.3 | 7.4.1 |
| `node16-pnpm7` | 16.19.0 | 7.4.1 |
| `node24-pnpm10` | 24.15.0 | 10.12.4 |
| `node24-latest-pnpm` | 24.15.0 | 未声明；使用 latest |

准备路径：

```bash
vp env setup --refresh
vp env default 24.15.0
vp install -g pnpm@latest --node 24.15.0
```

第三条命令建立 `$VP_HOME/bin/pnpm` shim。Vite+ 随后在有 `packageManager` 的项目中下载并执行声明版本；无声明项目回退到已安装的 latest。

## 原生 arm64 结果

通过：

- Node 16.19.0 + pnpm 7.4.1
- Node 24.15.0 + pnpm 10.12.4
- Node 24.15.0 + 未声明 pnpm，实测解析为 11.13.0
- `16/7 → 24/10 → latest → 16/7` 来回切换
- `node`、`pnpm` 均来自隔离 `$VP_HOME/bin` shim

失败：

```text
vp: Failed to install Node 14.21.3: Hash not found for node-v14.21.3-darwin-arm64.tar.gz in SHASUMS256.txt
```

Vite+ 0.2.4 按自身编译目标选择架构；`vite_js_runtime/src/platform.rs` 只从 `target_arch` 得到 `x64|arm64`，没有运行时 arch override。Node provider 据此构造 `node-v<version>-darwin-<arch>.tar.gz`，没有 Rosetta fallback。

### 与 fnm/nvm 的差异

“没有官方 `darwin-arm64` archive”只表示 Node.js 没有发布可直接下载的 macOS ARM64 预编译包；不表示 Apple Silicon 完全不能运行 Node 14。

fnm 内置了 Node 14 的 Apple Silicon 特判：把目标架构从 `arm64` 自动降为 `x64`，下载 `node-v14.21.3-darwin-x64`，再由 macOS Rosetta 执行。nvm 的路径不同：Node `14.17+` 在原生 arm64 shell 下会尝试 `darwin-arm64` binary，下载失败后回退到实验性 arm64 源码编译；在 Rosetta/x64 shell 下则使用 x64。隔离复现结果：

```text
fnm 1.39.0: Installing Node v14.21.3 (x64)
file: Mach-O 64-bit executable x86_64
process: {"version":"v14.21.3","arch":"x64","platform":"darwin"}
nvm 0.40.3 Node 14 binary slug (native shell): node-v14.21.3-darwin-arm64
nvm Node 16 slug: node-16.20.0-darwin-arm64
```

因此 fnm 可以在同一套 manager 下实现 Node 14=x64、Node 16+=arm64；nvm 则通过源码编译或 Rosetta/x64 shell 解决 Node 14。Vite+ 0.2.4 缺少这两种 fallback，不是 Node 版本解析或混合架构存储能力。

## x64 Vite+ + Rosetta 结果

在同一台 Apple Silicon Mac 上安装 x64 Vite+，确认 binary 为 `Mach-O 64-bit executable x86_64`，完整 demo 通过：

```text
PASS node14-pnpm7 node: v14.21.3
PASS node14-pnpm7 pnpm: 7.4.1
PASS node16-pnpm7 node: v16.19.0
PASS node16-pnpm7 pnpm: 7.4.1
PASS node24-pnpm10 node: v24.15.0
PASS node24-pnpm10 pnpm: 10.12.4
PASS node14-pnpm7 node: v14.21.3
PASS node14-pnpm7 pnpm: 7.4.1
PASS node24-latest-pnpm node: v24.15.0
PASS node24-latest-pnpm pnpm: 11.13.0
PASS round-trip latest pnpm: 11.13.0
```

该路径能证明 x64 Vite+ 本身可运行完整 matrix，但不是最终推荐架构，因为高版本 Node 也会变成 x64。

## 同一 VP_HOME 混合架构结果

进一步测试使用原生 arm64 Vite+ 作为正式安装，只把 x64 Vite+ 0.2.4 binary 临时复制为外部 `node` shim，在 Node 14 fixture 中执行一次。x64 shim 将 Node 14.21.3 安装到正式 `VP_HOME/js_runtime/node/14.21.3`；随后继续只使用正式 arm64 shims，完整 demo 通过：

```text
PASS node14-pnpm7 node: v14.21.3
PASS node14-pnpm7 pnpm: 7.4.1
PASS node16-pnpm7 node: v16.19.0
PASS node16-pnpm7 pnpm: 7.4.1
PASS node24-pnpm10 node: v24.15.0
PASS node24-pnpm10 pnpm: 10.12.4
PASS node14-pnpm7 node: v14.21.3
PASS node24-latest-pnpm pnpm: 11.13.0
Node 14.21.3: x64
Node 16.19.0: arm64
Node 24.15.0: arm64
```

最终建议：macOS arm64 正式安装原生 Vite+；仅在资产门禁/初始化阶段下载相同锁定版本的 x64 CLI asset，并在 Rosetta 下预装 Node 14 x64。此后项目切换不需要调用 x64 `vp`，也不增加常驻 wrapper。Rosetta 缺失时，只有 Node 14 组合应 blocked；Node 16+ 不受影响。
