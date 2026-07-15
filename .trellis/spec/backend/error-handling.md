# Error Handling

| 条件 | exit | mutation |
| --- | --- | --- |
| `--help` / `--version` | 0 | 无 |
| 未知参数、位置参数、已移除业务参数 | 2 | 无 |
| 非 TTY 根命令 | 1 | 无 |
| 首次 preview 被拒绝 | 0 | 无 |
| 核心安装、配置、payload decode 失败 | 1 | 停止后续阶段 |
| 第二次 cleanup 被拒绝 | 1 | 保留已完成 additive mutation |
| cleanup item/unknown/residual/global partial | 1 | 继续其他已授权 target |
| 完整成功 | 0 | 按报告完成 |

- `AppError::Usage` 是唯一 exit `2` 来源；普通错误只打印一次。
- `CommandResult::require_success` 仅保留 exit code 与脱敏末行摘要。URL userinfo、query、fragment 与 proxy 值不得进入普通日志。
- 不承诺 provider uninstall 或 recursive delete 可回滚。shell 文件只在仍匹配本次写入内容时以原子替换恢复；nrm 外部状态不做字节级回滚。
- 不吞掉 core failure；但 cleanup 与 Vite+ global item failure 必须收集、继续、最终报告 partial。
