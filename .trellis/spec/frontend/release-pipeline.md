# Scenario: Root Vite+ Release and Pre-commit Artifact Pipeline

## 1. Scope / Trigger

适用于根 `package.json`、`vite.config.ts`、Git hook、Rust artifact staging、VitePress build 与公司 `dist` 形态的变更。此链路跨越 Rust、Node、Git index 与部署目录，必须保持“提交时编译、FE build 只消费”的边界。

## 2. Signatures

```text
pnpm build
  -> vp run release
  -> turbo run build --filter=@nlab/docs
  -> node packages/docs/scripts/assemble-dist.mjs

pnpm release:cli [platform-label]
  -> sh packages/cli/scripts/package-release.sh [platform-label]

git commit
  -> .vite-hooks/pre-commit
  -> vp staged
  -> staged task returns `vp run precommit-cli`
  -> sh packages/cli/scripts/precommit.sh
```

支持的 artifact label：`darwin-arm64`、`darwin-x86_64`、`linux-arm64`、`linux-x86_64`。

## 3. Contracts

- `vite.config.ts` 是根任务唯一 owner：`release` 先 build docs 再 assemble dist；`staged` 仅返回 `vp run precommit-cli`，不执行 staged lint；`precommit-cli` 只调用 CLI precommit script。
- `NLAB_RELEASE_BASE_URL` 可选，必须是无 credentials/query/fragment 的 HTTPS URL；缺省为 localhost HTTPS release URL。
- package script 必须 exact pin Node 24.15.0、pnpm 10.12.4、Turbo 2.10.5、Vite+ 0.2.4、VitePress 1.6.4。
- pre-commit 根据当前 `uname -s/-m` 选择 label，执行 release build，生成并暂存 `packages/cli/artifacts/<version>/<archive>{,.sha256}`。
- `pnpm build` 只读已提交 artifact；即使 PATH 中没有 `cargo`/`rustc` 也必须成功。
- assembler 每次重建 `dist`，复制 VitePress 输出，渲染 installer，复制通过 SHA-256 校验的 artifact，并创建空 `dist/webserver`。

## 4. Validation & Error Matrix

| 条件 | 结果 |
| --- | --- |
| 当前 pre-commit OS/arch 不支持 | 提交失败，不暂存猜测 label |
| Rust compile/package 失败 | 提交失败，保留原 index |
| artifact 目录缺失或无 archive | `pnpm build` 失败 |
| archive 无 checksum、checksum 错、命名非法 | `pnpm build` 失败 |
| release base 非 HTTPS 或含敏感 URL 字段 | assembler 失败 |
| VitePress build/link 失败 | release task 停止，不组装新 dist |
| FE 构建机没有 Cargo | 不影响 `pnpm build` |

## 5. Good / Base / Bad Cases

- Good：在 macOS arm64 提交 Rust 变更，hook 只更新并暂存 darwin-arm64 archive/checksum。
- Base：仅改文档仍会重新打包当前平台，产物内容相同则 Git index 无额外 diff。
- Bad：`pnpm build` 现场运行 Cargo，或 assembler 从 `target/release` 复制 binary。
- Bad：hook 使用 `git add -A`，把用户其他未暂存文件卷入提交。

## 6. Tests Required

- Node unit：Cargo version、URL、installer、archive/checksum discovery、缺失/损坏 artifact。
- Node integration：TempDir 内从 docs output 与 committed artifact 生成完整 `dist`，断言 `webserver` 是目录且无需 server file。
- Release gate：在不含 Cargo 的 PATH 中执行 `pnpm build` 并运行 `verify-dist.mjs`。
- Hook gate：执行 `vp run precommit-cli`，断言当前 label 的 archive/checksum 存在且 `git diff --cached --name-only` 只包含预期路径（连同调用前已有 staged files）。
- Shell syntax：`sh -n` 检查 hook、packager、installer 与 local HTTPS scripts。

## 7. Wrong vs Correct

Wrong：

```json
{ "build": "cargo build --release && vitepress build" }
```

Correct：

```json
{ "build": "vp run release" }
```

```ts
release: {
  command: [
    "turbo run build --filter=@nlab/docs",
    "node packages/docs/scripts/assemble-dist.mjs",
  ],
}
```
