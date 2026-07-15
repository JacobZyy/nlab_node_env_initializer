# Implementation Plan：激进模式迁移与输出收敛

## Phase 1 — Contracts 与 candidate builder

- [x] 更新 `src/types.ts`：package origin/candidate/result、typed cleanup target、project declaration action、journal 结果。
- [x] 精简 `src/lib/migration/inventory.ts`，删除 engine range/native compatibility 计算及相关字段。
- [x] 重写 `src/lib/migration/dedupe.ts`：普通包只按可重建精确规格与同名版本约束生成候选；nrm 不再 excluded。
- [x] 增加 candidate 测试：cowsay、无 bin、native、bin conflict、同名同版本、同名不同版本、非法规格。

## Phase 2 — Vite+ 逐包迁移与 nrm

- [x] 拆分 Vite+ default bootstrap：default Node/pnpm 与 global package 安装分离。
- [x] 新增单包 `vp install -g <spec>` helper 和错误摘要。
- [x] aggressive runtime 先执行 required nrm，再稳定顺序逐项尝试普通 globals。
- [x] nrm 有旧版本时精确安装；没有时安装上游默认，并验证版本、zz/taobao 与 current source 保持策略。
- [x] 普通 package 仅以安装命令结果记录成功/失败，不再执行 engine/native/bin/fresh-shell 阻断性验证。
- [x] 增加 Vite+ manager/runtime 测试：单项失败继续、nrm 失败阻断、结果顺序与错误隔离。

## Phase 3 — Journal、cleanup 与最终去留

- [x] 为 `ExecutionContext` 增加逐包结果事件；`RunJournal.globalPackageResults` 每项完成后立即落盘。
- [x] runtime 用成功结果生成 Bun cleanup 集合，禁止删除失败或未尝试的 Bun package。
- [x] 最终报告结合 package result 与 cleanup result，区分 Bun 保留/删除、npm 原包随 FNM 删除、cleanup 未完成。
- [x] 更新 journal、transaction event、aggressive execution/runtime/output 单测。

## Phase 4 — `.node-version` 相对软链

- [x] 用原子 symlink helper 替换 copy-only `migrateNvmrcToNodeVersion()`。
- [x] plan/Preview 展示 keep/create/replace/no-source 动作。
- [x] 覆盖普通文件、正确 symlink、错误 symlink、broken symlink、缺少 `.nvmrc` 和 rollback 恢复 mode/target。

## Phase 5 — FNM 实际数据目录

- [x] aggressive plan 同时收集 `$HOME/.fnm` launcher 与 snapshot `FNM_DIR` data target，并去重。
- [x] cleanup 增加 HOME 边界、realpath、symlink、basename 和 FNM data 结构验证。
- [x] fresh-shell verify 成功后逐项删除；结果保留 target kind 与具体失败。
- [x] 增加 `$HOME/.local/share/fnm` 正常路径及危险路径回归测试。

## Phase 6 — 人类可读输出

- [x] 替换 conservative/aggressive 的“资产门禁/consumer”文案。
- [x] Preview 分别说明 npm/Corepack、pnpm、nrm；加入 PNPM_HOME 保留和 FNM launcher/data 影响。
- [x] snapshot 修正 proto、baseline Corepack、版本前缀与 packageManager integrity/verbose。
- [x] package 计划和结果映射为中文动作，不暴露内部 reason code。
- [x] legacy reference 按 `file + line + action` 去重并显示“将自动移除/仅提示”。
- [x] 更新 output/app/snapshot/references 测试与 logging/network transaction specs。

## Phase 7 — 验证

- [x] ESLint `src test --fix`（通过；工作区 `pnpm` 因既有 lockfile/packageManager resolution 不一致而未作为脚本入口）。
- [x] TypeScript `tsc --noEmit`（通过）。
- [x] Vitest 全量单测（45 files / 306 tests 通过）。
- [x] tsdown build（通过，生成单 bundle `dist/index.mjs`）。
- [x] built CLI `--help` / `--version`（通过，version `2.0.2`）。
- [x] `git diff --check`（通过）。
- [x] `rg` 审计：无 `资产门禁`、`consumer: none`、`engine-incompatible` 用户输出或 nrm excluded 逻辑残留。
- [x] 未运行 Docker E2E 与真实 HOME aggressive；按用户要求交由手工验证。

## Rollback / Safety Checkpoints

- [x] 确认 backup 在 `.node-version`、shell、Vite+ shim 与 `.nrmrc` mutation 前完成。
- [x] 确认 nrm critical failure 发生在 PATH cutover 和旧环境 cleanup 前。
- [x] 确认普通 package failure 不改变 plan `ok`，但 journal 与 final report 都能看到。
- [x] 确认 destructive cleanup 仍只发生在 fresh-shell verify 之后，且不触碰 `.proto`、Bun runtime、PNPM_HOME。

## Verification Notes

- 质量检查使用恢复后的 FNM Node `24.15.0` 直接调用项目内 ESLint、TypeScript、Vitest 与 tsdown；未修改用户已有 `package.json` / `pnpm-workspace.yaml` 元数据。
- `trellis-check` 额外发现并修复：首次安装 nrm 时的 zz 选择、相对 `FNM_DIR` 解析、回滚后的 provider 误报，以及 journal cleanup-result 解码遗漏。
- 真实安装、PATH 切换和删除仅由用户后续手工 E2E 触发。
