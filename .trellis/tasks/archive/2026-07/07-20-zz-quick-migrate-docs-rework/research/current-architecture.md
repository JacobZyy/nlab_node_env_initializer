# Current Architecture Research

## CLI

- 参数由 `packages/cli/src/cli.rs::parse_args` 手写匹配，不使用 clap；增加 exact `["zz"]` 足够。
- `packages/cli/src/lib.rs` 是 TTY 与 production adapter boundary；空 argv 当前独占机器初始化。
- `Prompter` 已有 select/confirm/note/progress，可增加 text input 而不改变 mode 编排。
- `AppContext` 已显式持有 runner、prompt、HOME/cwd/environment；`zz` 应复用。
- 外部命令必须走 `Runner`，其 `CommandSpec` 可精确表达 cwd、argv、env、Capture/Inherit。
- `model.rs::TOOLCHAINS` 已唯一持有五组版本。排除 Node 14 后恰为所需四组 Node 16/20/22/24。

## Project declaration

- Vite+ 流程文档已确认 Node 优先读取 `.node-version`，package manager 优先读取 `package.json#packageManager`。
- 历史迁移代码曾覆盖 create/keep/replace regular/wrong/broken link；本次按用户要求以 Rust 重建，并使用 `.node-version -> .nvmrc` 相对链接。
- 现有 HOME atomic writer 的内容并发、symlink 与 permission guard 可借鉴，但项目 cwd 可能在 HOME 外，必须建立 project-root 边界，不能谎称 HOME containment。

## Docs

- 当前首页和导航先讲 conservative/aggressive，缺少 Why 与项目 migration。
- `/guide/install` 已被首页、404 页和 README 引用，宜继续作为 Quickstart canonical URL。
- 根 `toolchain-intro.html` 未跟踪且不在 VitePress source tree；仅抽取四类漂移与团队版本痛点，不纳入 build。
