# Design

## 1. 设计原则

新流程按副作用强度分三层：

1. 可逆增量：安装 Vite+ 和新工具链，但不修改当前 shell 权威入口。
2. 权威切换：原子写 shell 配置并停用旧 Node manager 初始化；不修改旧 Corepack。
3. 不可逆清理：删除旧目录与已迁移 Bun globals。

后一层只能在前一层完成产品运行时验证后执行。

## 2. 状态模型调整

- UserChoices 删除 globalProvider。
- AggressivePlanPreview 删除计划输入性质的 vitePlusVersion、currentNode、defaultNode 与 preserveDefault。
- Preview 新增 defaultPolicy: upstream、bunGlobalCleanup；.proto 提示直接由现有 snapshot 的存在性结果生成，不新增 assessment contract。
- observedVersions 不进入 Preview；bootstrap 完成后只写入 journal/report，不能驱动计划重建。
- ExecutionPlan 的 target matrix 继续保存五组业务精确版本。

## 3. 默认 Vite+ bootstrap

### 3.1 安装

- 先通过绝对路径执行 vp --version 和基础命令探测；有效安装直接复用。
- 仅 Vite+ 缺失或损坏时调用上游默认 installer，不主动升级有效安装。
- 只传 session proxy、VP_HOME 与 Node mirror 等环境参数；NPM_CONFIG_REGISTRY/npm_config_registry 显式设置为 taobao（https://registry.npmmirror.com/）。installer 完成后，Vite+ package consumer 继续使用同一 taobao registry。
- 不传 VP_VERSION，不传版本位置参数，不读取 dist-tag 后再锁定。
- installer 只负责缺失/损坏场景；成功后仍以绝对路径和实际命令结果为准。
- `install-vite-plus` 在 TTY 使用初始化器自己的计时 spinner。installer 子进程必须异步、捕获 stdout/stderr；否则 `spawnSync` 会阻塞事件循环，使 spinner 停在首帧。捕获内容仅在失败时提取并脱敏关键错误。

### 3.2 中性 bootstrap 目录

创建无 .node-version、packageManager、devEngines 或 engines.node 的隔离目录，避免当前仓库声明影响 Vite+ default resolution。

在该目录执行：

    $VP_HOME/bin/vp env setup --env-only
    $VP_HOME/bin/node --version
    $VP_HOME/bin/vp install -g pnpm nrm
    $VP_HOME/bin/pnpm --version
    $VP_HOME/bin/nrm --version

命令不得添加版本 suffix 或 --node。

读取到的实际版本写入 journal 的 observed 字段并用于最终报告，不写回 Preview、constants、default config 或 target matrix。

### 3.3 nrm

- 使用 Vite+ 安装出的 nrm 绝对路径操作。
- 读取 nrm ls，补齐 zz、taobao。
- 已有 current 时保留；没有 current 时 best-effort nrm use zz。
- 保存 .nrmrc backup，并防止并发覆盖。

## 4. Asset 与网络门禁调整

默认版本不可在计划阶段完整枚举，因此移除依赖锁定 Vite+、Current Node、bootstrap pnpm 的静态 asset plan：

- 移除 VITE_PLUS_VERSION、VITE_PLUS_BOOTSTRAP_PNPM_VERSION、VITE_PLUS_ASSETS 对 aggressive bootstrap 的控制。
- aggressive 不再调用 fetchCurrentNode。
- startup network probe 仍检查 installer、registry、Node mirror 可达性。
- registry 探针与所有 package consumer 下载统一指向 taobao（https://registry.npmmirror.com/）；该约束同时覆盖 conservative adapter、npm/Bun/Corepack staging、恢复脚本和 fixtures，但不改变 nrm source 配置。
- 实际 Vite+/default Node/default pnpm/nrm consumer 由 additive bootstrap 阶段执行并验证。
- 官方 installer 与后续 Vite+ package consumer 统一使用 taobao，避免 rcnpm metadata redirect 行为差异，也消除初始化对内网源的依赖。
- additive bootstrap 失败时，旧 PATH 未切换，恢复 Vite+ backup 后退出。
- 五组 target matrix 仍由 Vite+ fixture 触发实际下载和版本校验。

这改变“首个文件写入前所有资产完整预取”的旧约束，保留更关键的边界：首个权威切换或删除前，新环境必须完整可用。

## 5. Proto 边界

- snapshot 只对 $HOME/.proto 做存在性判断，以决定是否展示提示。
- 禁止调用 proto status、uninstall、unpin、clean 等命令。
- 禁止遍历 .proto、读取 .prototools、统计大小、生成 fingerprint 或建立 cleanup plan。
- .proto 既不是 global inventory 的目录来源，也不是 cleanup 对象；当前活动 Node 若来自 proto，global CLI 仍通过活动 npm 接口盘点。
- 保留现有 proto 通用 shell 初始化，避免破坏其可能管理的其他工具。
- Vite+ shell block 放在 proto 初始化之后并重新 prepend PATH；fresh shell 必须证明 vp、node、pnpm、nrm 解析到 Vite+。
- 检测到 .proto 时只输出固定说明，保留该目录不影响成功状态。

## 6. Global CLI 迁移

- inventory 只覆盖当前活动 npm globals 与 PATH 中有效的 Bun globals；不遍历 nvm、fnm、proto 历史安装目录。
- manifest 保留本次观测到的精确版本；npm/Bun 同名同版本合并，同名不同版本作为冲突跳过。
- pnpm、npm、corepack、nrm 不进入通用 manifest。
- 在中性 bootstrap 目录执行：

    vp install -g package-a@x.y.z package-b@x.y.z

- 不传 --node；Vite+ 使用自己的 default 上下文并记录实际 install-time runtime。
- 验证 vp list -g、每个 bin 的 Vite+ path 和可启动性。
- Bun global package 只在对应 Vite+ package 验证成功后加入 cleanup 列表。

## 7. 五道事务门

具体产品顺序以 PRD R3 为唯一来源；设计层只保留五道门：

1. inspect/confirm：只读盘点、冻结迁移与删除清单、一次确认。
2. additive install：backup 后复用或安装 Vite+，完成 default、nrm、target matrix、global CLI 及各自验证；旧 PATH 保持权威。
3. cutover：只原子切换 rcfile/PATH，不修改旧 Corepack，不执行 cleanup。
4. fresh-shell verify：验证 vp、node、pnpm、nrm、target matrix 与 migrated bins 均归属 Vite+。
5. cleanup/report：仅删除已授权的 .nvm、.fnm 与已验证 Bun globals，然后报告。

现有 PlanPhase 仅作为内部排序实现，不再在设计中维护第二套步骤清单；校验不变量为 additive install 先于 cutover，fresh-shell verify 先于 cleanup。

## 8. Shell authority cutover

- bootstrap 与 target 安装期间只通过绝对 VP_HOME 路径调用新工具。
- fresh-shell 前一次性原子更新每个 rcfile：移除 nvm/fnm Node 初始化，保留 proto 通用初始化，并把唯一 Vite+ block 放到其后以取得 PATH 优先级。
- 不执行旧 Corepack disable/restore；nvm/fnm 初始化移除且 Vite+ PATH 置前后，旧 Corepack 不再参与命令解析。
- Vite+ PATH 必须位于保留的 Bun PATH 前，确保 global CLI 由 Vite+ 提供。
- 不再写 nlab-global Bun wrapper block。

## 9. Cleanup

cleanup 输入是 final confirmation 已展示的不可变清单：

- HOME 直属非 symlink .nvm。
- HOME 直属非 symlink .fnm。
- 已成功迁移并验证的 Bun global packages。

不删除：

- Bun runtime 与 .bun。
- Homebrew 或其他 package manager 自身目录。
- 整个 .proto 及其全部内容。

目录删除失败或 Bun remove 失败时继续尝试剩余对象，最终返回非零并输出逐项结果；cleanup 不回滚已经完成的其他 cleanup。

## 10. 交互

用户只经历：

1. 选择 conservative 或完整迁移到 Vite+。
2. 查看完整 preview 后确认一次。

Preview 展示：

- Vite+ / default Node / default pnpm：上游默认，不指定版本；installer npm registry 使用 taobao。
- 五组 target matrix。
- global package 迁移和跳过清单。
- Bun runtime 保留、待移除 Bun globals。
- .nvm、.fnm 的绝对路径与删除资格。
- 若 .proto 存在，展示“本工具不会修改或删除，请确认不再使用后自行清理”的固定提示。
- rollback 边界。

不存在 provider prompt、post-verify cleanup prompt 或 keep-old 正常分支。

## 11. 实现验证边界

产品代码仍必须执行运行时安全验证，否则不能进入权威切换与 cleanup。

按用户要求，本次 Codex 实现阶段不运行任何 repo 自动质量命令，不运行 Docker E2E，不在真实 HOME 执行迁移。交付只提供变更摘要、风险点和用户手动验证清单。
