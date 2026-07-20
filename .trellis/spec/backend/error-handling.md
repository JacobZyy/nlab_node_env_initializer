# Error Handling

| 条件 | exit | mutation |
| --- | --- | --- |
| `--help` / `--version` | 0 | 无 |
| 未知参数、除 exact `zz` 外的位置参数、额外参数、业务 flags | 2 | 无 |
| 非 TTY 根命令或 `zz` | 1 | 无 |
| 首次 preview 被拒绝 | 0 | 无 |
| `zz` 非法 JSON/semver、不安全项目目标 | 1 | 预检完成前无 mutation |
| `zz` 无可提供所选 exact pair 的 Vite+/nvm/fnm executor | 1 | executor probe 后、项目 mutation 前失败 |
| `zz` install/approval/frozen verify 失败 | 1 | 停止后续步骤；保留并报告已完成 declarations/package-manager mutation |
| 核心安装、配置、payload decode 失败 | 1 | 停止后续阶段 |
| 第二次 cleanup 被拒绝 | 1 | 保留已完成 additive mutation |
| cleanup item/unknown/residual/global partial | 1 | 继续其他已授权 target |
| 完整成功 | 0 | 按报告完成 |

- `AppError::Usage` 是唯一 exit `2` 来源；普通错误只打印一次。
- `zz` 的预期 file/command error 在项目 workflow 边界转为普通业务结果；不得 panic，也不得把 package manager 写入的 policy、lockfile 或依赖目录宣称为已回滚。
- 保守 shell hook 在全部 pairs 成功后才写；多文件中途失败时保留并如实报告已安装 pairs 与已完成的原子文件，禁止宣称全局回滚。
- `CommandResult::require_success` 仅保留 exit code 与脱敏末行摘要。URL userinfo、query、fragment 与 proxy 值不得进入普通日志。
- 不承诺 provider uninstall 或 recursive delete 可回滚。shell 文件只在仍匹配本次写入内容时以原子替换恢复；nrm 外部状态不做字节级回滚。
- 不吞掉 core failure；但 cleanup 与 Vite+ global item failure 必须收集、继续、最终报告 partial。
- install/configure/global 的预期 command/IO/decode error 在阶段边界转为结构化终报：列出已完成、失败、未执行与保留 mutation；不得只由顶层打印孤立错误。
- configure 失败只条件恢复仍等于本次写入内容的 shell 文件，并如实报告 nrm 外部状态未回滚；panic 不作业务 catch 后续行。
