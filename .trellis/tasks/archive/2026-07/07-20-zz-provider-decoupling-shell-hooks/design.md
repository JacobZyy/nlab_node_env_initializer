# Design：zz provider 解耦与 manager shell hook

## 1. 边界

保留两个独立入口：

```text
root initializer
  conservative -> exact pairs -> manager shell hook -> pnpm-provider cleanup
  aggressive   -> Vite+ install/config/migrate/cleanup

zz
  project snapshot -> choose exact pair -> discover capable executor
  -> immutable preview -> declarations -> provider-specific pnpm flow
```

`zz` 不读取上次 mode。声明层不依赖执行器；执行层只持有本轮 fresh 验证后的 executor。

## 2. `zz` executor

新增内部 enum：

```text
ProjectExecutor
  VitePlus { executable }
  Manager { fact }
```

候选发现发生于版本选择后、确认前：

1. 在 `TempDir` 中验证每个 nvm/fnm fact 的 `node --version` 与 `pnpm --version`，避免项目旧 `packageManager` 干扰。
2. 验证 canonical `$VP_HOME/bin/vp`（默认 `~/.vite-plus/bin/vp`）可执行且 `--version` 成功。
3. 无候选失败；一项直取；多项由 cliclack 选择。

manager 命令复用 `command.rs` 的 `fnm_exec_spec` / `nvm_exec_spec`，只在 quick migrate 层补 cwd、inherit output、proxy/registry overlay。Vite+ argv 保持原状；manager 将外层 `vp` 子命令映成 direct pnpm argv。

项目 snapshot 移除 `vite_plus` 字段。preview 显示 executor 名称；CI 通用命令为 `pnpm install --frozen-lockfile`。

## 3. shell managed block

在 `shell.rs` 增加一组纯变换：

```text
manager_block(manager, shell, detected root/executable)
upsert_manager_block_last(content, ...)
remove_manager_block(content)
manager_shell_config_plan(home, env)
source_command(home, shell, path)
```

唯一 marker：

```text
# >>> nlab-node-env-init node-auto-switch >>>
...
# <<< nlab-node-env-init node-auto-switch <<<
```

同 marker 使 fnm/nvm 重跑互换，而非叠加。transform 同时移除旧 CLI `fnm` / `nvm-auto-switch` marker；aggressive cleanup 调 `remove_manager_block`。

目标：

- zsh：安全 `ZDOTDIR` 下 `.zshrc`。
- Fish：`~/.config/fish/conf.d/nlab-node-env-init.fish`。
- bash：优先现存 `.bashrc`、`.bash_profile`、`.profile`；仅当前 bash 且皆无时建 `.bashrc`。

若 zsh/Fish 可执行，即使当前 shell 不同亦配置，契合本仓多 shell 场景。

## 4. hook 语义

### fnm

以检测到的 executable 生成：

```text
eval "$(<fnm> env --use-on-cd --shell zsh|bash)"
<fnm> env --use-on-cd --shell fish | source
```

### nvm zsh/bash

设置实际 `NVM_DIR`，source `nvm.sh`；定义 `__nlab_nvm_auto_switch`。zsh 用 `add-zsh-hook chpwd`，bash 去重后加入 `PROMPT_COMMAND`；两者加载时先执行一次。

### nvm Fish

Fish 无 nvm 官方 shell function 保证。hook 向上查 `.nvmrc`：

- `type -q nvm` 时调用 `nvm use --silent`；
- 否则读取 exact version，清理 PATH 中同一 NVM root 的旧 runtime bin，再置入已安装目标 bin；缺失则提示，不下载。

路径经 shell quote 纯函数编码，禁止由 root/executable 注入 shell 片段。

## 5. mutation 与提示

保守流程先生成全部 shell plan 与原 bytes，再安装 pairs；成功后逐文件 `atomic_write(expected, next)`。并发变化或 symlink 触发既有安全错误；已安装 pair 不回滚。

apply 返回实际变化的 `(shell, path)`。app 将对应 `source` 命令加入最终 `StageOutcome`；用户拒绝 provider cleanup 时仍能看到。子进程不执行 `source`。

## 6. 测试

- quick migrate fake runner 分别覆盖 Vite+、nvm、fnm、多个/无 executor、custom missing pair、pnpm 7/9/10+、failure stop。
- shell 纯函数覆盖三 shell、两 manager、quote、幂等、manager replacement、旧 marker 收敛、aggressive removal。
- TempDir HOME 覆盖真实原子写、mode preserve、source hint 仅 changed。
- app 测试覆盖 conservative preview 与最终 hint。

不运行真实 Vite+/nvm/fnm/pnpm 或 manual E2E。
