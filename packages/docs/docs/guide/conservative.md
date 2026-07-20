# 保守模式

仅复用已检出的 nvm 或 fnm；不装新 manager。

## 固定矩阵

| Node    | pnpm    | provider                                      |
| ------- | ------- | --------------------------------------------- |
| 14.21.3 | 7.4.1   | npm-global                                    |
| 16.19.0 | 7.4.1   | npm-global                                    |
| 20.11.0 | 9.7.0   | Corepack（确属目标 runtime），否则 npm-global |
| 22.21.0 | 10.12.4 | Corepack（确属目标 runtime），否则 npm-global |
| 24.15.0 | 10.12.4 | Corepack（确属目标 runtime），否则 npm-global |

每组皆由所选 manager 的 exact runtime 执行；不用当前 PATH 偶中之 npm、pnpm、Corepack。

## 自动切换

五组皆成后，CLI 为可用 zsh、Fish、bash 写 managed hook：fnm 用 `--use-on-cd`；nvm 读取项目 `.nvmrc` 后切换 exact runtime。切换 manager 时替换同一 block，不重复追加。

仅本次确有文件变化时，终报显示对应 `source <file>`；CLI 不可能从子进程修改当前父 shell。

## 失败边界

任一 pair 安装或回读失败，即止后续 pair，且绝不进 provider cleanup。已成者保留并报告。

## pnpm 清理

五组皆成后 fresh 探测 PATH、manager roots、Homebrew、PNPM_HOME、`@pnpm/exe`：留实际 provider；删有正式卸载法且归属明确之冲突；未知或不安全者只报，终态为 partial。
