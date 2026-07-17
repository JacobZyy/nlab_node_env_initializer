# Vite+ Fish/zsh 配置条件

核对对象：官方 `voidzero-dev/vite-plus` tag `v0.2.4`，commit `1ca9f0fcef42bbfb9a5a559f3cc4553c49c80f8c`。

- `vp env setup`：`env_only=false` 时在成功末尾恒调用 `print_path_instructions`，打印 POSIX/Fish/Nushell/PowerShell `Next Steps`；与当前 shell 无关。仅 `vp env setup --env-only` 不打印该段。
- installer `install.sh`：安装完成后恒调用 `configure_shell_path`，逐一以 `command -v` 探测 zsh/bash/fish/nu，不按 `$SHELL` 只配当前 shell。
- zsh：检测到 zsh 时总创建/更新 `${ZDOTDIR:-$HOME}/.zshenv`；`.zshrc` 已存在时亦追加 POSIX env source。
- restart note：任一 shell 文件实际更新时显示。
- manual setup block：没有任何 shell 配置成功，或任一已安装 shell 配置失败时显示。

本机验证：以清空环境执行 `/bin/zsh -lc`，`~/.zshenv` 可解析 Vite+ v0.2.4；当前缺口不是 zsh 完全未同步，而是上游 loader 与 CLI block 分散于 `.zshenv/.zshrc/.zprofile`，需在 CLI configure 阶段收敛。
