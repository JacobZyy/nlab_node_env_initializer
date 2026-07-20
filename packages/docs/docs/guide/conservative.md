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

## 失败边界

任一 pair 安装或回读失败，即止后续 pair，且绝不进 provider cleanup。已成者保留并报告。

## pnpm 清理

五组皆成后 fresh 探测 PATH、manager roots、Homebrew、PNPM_HOME、`@pnpm/exe`：留实际 provider；删有正式卸载法且归属明确之冲突；未知或不安全者只报，终态为 partial。
