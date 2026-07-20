# Scenario: Root Vite+ Release and Pre-commit Artifact Pipeline

## 1. Scope / Trigger

适用于根 `package.json`、`vite.config.ts`、Git hook、Rust release staging、VitePress build 与公司 `dist` 形态的变更。此链路跨越 Rust、Node、Git index 与部署目录，必须保持“提交时编译、FE build 仅读取”的边界。

## 2. Signatures

```text
pnpm build
  -> vp run release
  -> turbo run build --filter=@nlab/docs
  -> node packages/docs/scripts/assemble-dist.mjs

https://<webserver>/node_cli_initializer/index.html
  -> dist/webserver/index.html

https://s1.zhuanstatic.com/u/node_cli_initializer/<category>/<asset>
  -> dist/<category>/<asset>
  -> mirror of dist/static/<category>/<asset>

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
- hosted installer 的 `DEFAULT_RELEASE_BASE_URL` 固定为 `https://gitlab.zhuanspirit.com/zz-n-lab/nlab_node_env_initializer/-/raw/master/release`；运行时仍可用 `NLAB_RELEASE_BASE_URL` 覆盖，本地测试据此指向 `/release`。
- package script 必须 exact pin Node 24.15.0、pnpm 10.12.4、Turbo 2.10.5、Vite+ 0.2.4、VitePress 1.6.4。
- pre-commit 根据当前 `uname -s/-m` 选择 label，执行 release build，生成并暂存 `release/<version>/<archive>{,.sha256}`；gzip 不写原文件名与时间戳，相同 binary 重打包不得产生 checksum 漂移。
- `pnpm build` 只读根 `release` 中已提交制品，以验证 checksum 并渲染平台列表；即使 PATH 中没有 `cargo`/`rustc` 也必须成功。
- assembler 每次重建 `dist`：HTML、路由、`hashmap.json` 与一份 `install.sh` 置 `dist/webserver`；JS/CSS/font/image/media canonical 集与同字节 `install.sh` 置 `dist/static`，并镜像到 `dist` 根；不复制 release archive。
- VitePress 生成的 HTML 只能以 `https://s1.zhuanstatic.com/u/node_cli_initializer/` 索引 assets，不得附加 `/static`；`renderBuiltUrl` 处理 build asset，`transformHtml` 对齐 `vp-icons.css`。
- VitePress page chunk 是运行时字符串，绕过 `renderBuiltUrl`；固定 pre-transform 将 `base + assetsDir` expression 改成 CDN `/js`。expression 不匹配时构建失败，避免 hydration 后因 chunk 取得 HTML 而转为 404。
- VitePress `base` 固定为 `/node_cli_initializer/`；否则 webserver 即使返回 `index.html` 与 HTTP 200，客户端仍会把 `/node_cli_initializer/index.html` 判为未知 route 并渲染 VitePress 404。
- `terminal.svg` 是 webserver public asset 例外：文件置 `dist/webserver/img/terminal.svg`，HTML 以 `/node_cli_initializer/img/terminal.svg` 引用，不走 CDN。

## 4. Validation & Error Matrix

| 条件 | 结果 |
| --- | --- |
| 当前 pre-commit OS/arch 不支持 | 提交失败，不暂存猜测 label |
| Rust compile/package 失败 | 提交失败，保留原 index |
| 根 `release/<version>` 缺失或无 archive | `pnpm build` 失败 |
| archive 无 checksum、checksum 错、命名非法 | `pnpm build` 失败 |
| installer 尚有 `__NLAB_*__` placeholder 或漏列已发布平台 | verification 失败 |
| GitLab raw 对匿名 `curl` 跳至登录页 | installer 下载后校验失败；发布前须赋予目标用户 raw read 能力，不得把 token 写入 installer |
| VitePress build/link 失败 | release task 停止，不组装新 dist |
| VitePress base 缺失或不等于 `/node_cli_initializer/` | 浏览器访问部署入口虽可获 HTTP 200，客户端渲染 `404 | nlab-node-env-init` |
| `dist/webserver/index.html` 缺失、dist 根存在 index、`dist/static` 含 HTML，或 `dist` 含 release archive | verification 失败 |
| HTML asset 未使用固定 zhuanstatic CDN、CDN URL 含额外 `/static`、或 page chunk 仍指向站点 base | verification/build 失败 |
| root/static/webserver 三份 installer 不同 | verification 失败 |
| `dist/{css,js,font,img,media}` 镜像缺失 | verification 失败；`jacobzy`/CDN 根 URL 将 404 |
| FE 构建机没有 Cargo | 不影响 `pnpm build` |

## 5. Good / Base / Bad Cases

- Good：`dist/webserver/index.html` 为入口，route HTML 同置 webserver；页面 assets 从无 `/static` 层的固定 zhuanstatic CDN 加载；三份 installer 相同；archive 只留根 `release`。
- Good：`/node_cli_initializer/index.html` 渲染首页，nav/hero 与 `terminal.svg` 均带 `/node_cli_initializer/` base。
- Good：在 macOS arm64 提交 Rust 变更，hook 只更新并暂存 darwin-arm64 archive/checksum。
- Base：仅改文档仍会重新打包当前平台，产物内容相同则 Git index 无额外 diff。
- Bad：仅移动 index 而把 `guide/maintainer` 留在 dist 根，导致子路由直访或刷新失配。
- Bad：只移动页面而不改 VitePress asset URL，导致 webserver host 请求 `/static/**`，绕过固定 CDN。
- Bad：只改 HTML link/script，而不改 VitePress `pathToFile` 的动态 page chunk，导致 SSR 首屏正常、hydration 后转 404。
- Bad：CDN URL 写成 `.../node_cli_initializer/static/css/...`；`dist/static` 是 canonical source，不是公开 URL 层级。
- Bad：部署在 `/node_cli_initializer/`，却保留 VitePress 默认 `base: "/"`；HTTP 200 仍会得到客户端 404。
- Bad：`pnpm build` 现场运行 Cargo，或 assembler 从 `target/release` 复制 binary。
- Bad：把 GitLab access token 固化进 `DEFAULT_RELEASE_BASE_URL`；应由仓库可读权限或独立公开 release endpoint 解决。
- Bad：hook 使用 `git add -A`，把用户其他未暂存文件卷入提交。

## 6. Tests Required

- Node unit：Cargo version、installer、archive/checksum discovery、缺失/损坏 release。
- Node integration：TempDir 内从 docs output 与 committed release 生成完整 `dist`，断言 webserver index/route/hashmap、static canonical assets、root CDN mirror、三份相同 installer；dist 根无 index/route，static 无 HTML，archive 不入 dist。
- Build integration：真实 VitePress HTML 的 stylesheet/script/modulepreload 皆带无 `/static` 层的固定 CDN prefix；framework page-chunk runtime 同样指向 CDN `/js`。
- Base integration：真实首页含 `/node_cli_initializer/img/terminal.svg` 与带 base 的 nav；浏览器访问 `/node_cli_initializer/index.html` 标题不得为 404。
- Local server unit：`/node_cli_initializer/index.html`、clean route、terminal 与 installer 均映射到 `dist/webserver` 内对应文件。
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

Wrong：

```text
dist/index.html
dist/guide/install.html
<script src="/static/js/app.js">
```

Correct：

```text
dist/webserver/index.html
dist/webserver/guide/install.html
dist/webserver/install.sh
dist/css/style.css
dist/js/app.js
dist/install.sh
dist/static/js/app.js
dist/static/install.sh
release/2.0.2/nlab-node-env-init-darwin-arm64.tar.gz
```

```html
<script src="https://s1.zhuanstatic.com/u/node_cli_initializer/js/app.js"></script>
```

Wrong：

```js
export default defineConfig({ base: "/" })
```

Correct：

```js
export default defineConfig({ base: "/node_cli_initializer/" })
```
