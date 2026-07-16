# 保守模式

保守模式只复用已检测到的 nvm 或 fnm，不安装新的 manager。

## 固定矩阵

| Node    | pnpm    | provider                                         |
| ------- | ------- | ------------------------------------------------ |
| 14.21.3 | 7.4.1   | npm-global                                       |
| 16.19.0 | 7.4.1   | npm-global                                       |
| 20.11.0 | 9.7.0   | Corepack（确属目标 runtime 时），否则 npm-global |
| 22.21.0 | 10.12.4 | Corepack（确属目标 runtime 时），否则 npm-global |
| 24.15.0 | 10.12.4 | Corepack（确属目标 runtime 时），否则 npm-global |

每组版本都经所选 manager 的精确 runtime 执行，不调用当前 PATH 上偶然命中的 npm、pnpm 或 Corepack。

## 失败边界

任一 pair 安装或回读失败，立即停止后续 pair，且绝不进入 provider cleanup。此前已完成的版本保留并如实报告。

## Provider cleanup

五组安装成功后重新探测 PATH、manager roots、Homebrew、PNPM_HOME 与 `@pnpm/exe`：

- 保留目标 pair 实际采用的 provider。
- 删除有正式卸载方式且归属明确的冲突 provider。
- 归属未知或安全校验失败者只报告，使最终结果为 partial。
