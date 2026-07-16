# 模式选择

启动后先选初始化模式，再查看计划并确认。首次确认前不会修改环境。

## 保守模式适合

- 已用 nvm 或 fnm 管理 Node。
- 希望保留现有 manager，只补齐团队固定版本。
- 希望精确清理重复 pnpm provider，而非替换全部工具链。

若 nvm 与 fnm 同时存在，CLI 会要求选择其一；两者皆无时，可明确改投激进模式。

## 激进模式适合

- 希望由 Vite+ 统一 Node、pnpm 与 global package。
- 能接受迁移成功后删除旧 nvm/fnm/Homebrew Node/PNPM_HOME 内容。
- 愿意在 fresh cleanup preview 中逐项复核不可回滚动作。

## 两次授权

1. 首次计划确认：安装与配置尚未开始；拒绝后 exit `0`，无 mutation。
2. fresh cleanup 确认：核心安装完成后重新盘点旧环境；拒绝时保留新旧两套环境，exit `1`，不回滚已完成安装。
