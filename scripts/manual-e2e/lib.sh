#!/usr/bin/env bash
set -euo pipefail

MANUAL_E2E_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE_ROOT="${NLAB_E2E_STATE_ROOT:-$HOME/.local/state/nlab-node-env-init-manual-e2e}"
FIXTURE_ROOT="$STATE_ROOT/fixture"
PACKAGE_REGISTRY="https://registry.npmmirror.com/"
NODE_MIRROR="https://npmmirror.com/mirrors/node"
ZZ_REGISTRY="https://rcnpm.zhuanspirit.com/"
FNM_DIR="$HOME/Library/Application Support/fnm"
PNPM_HOME="$FIXTURE_ROOT/pnpm-home"

NODE_16="16.19.0"
NODE_20="20.11.0"
NODE_22="22.21.0"
NODE_24="24.15.0"
NVM_NODE_14="14.21.3"
NVM_NODE="18.20.4"

log() {
  printf '[manual-e2e] %s\n' "$*"
}

die() {
  printf '[manual-e2e] ERROR: %s\n' "$*" >&2
  exit 1
}

assert_safe_home() {
  [ -n "${HOME:-}" ] || die 'HOME 为空'
  [ "$HOME" != '/' ] || die '拒绝操作 HOME=/'
  case "$HOME" in
    /*) ;;
    *) die "HOME 必须是绝对路径：$HOME" ;;
  esac
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || die "缺少命令：$1"
}

configure_network() {
  export NPM_CONFIG_REGISTRY="$PACKAGE_REGISTRY"
  export npm_config_registry="$PACKAGE_REGISTRY"
  export FNM_NODE_DIST_MIRROR="$NODE_MIRROR"
  export NVM_NODEJS_ORG_MIRROR="$NODE_MIRROR"
  if [ -n "${NLAB_E2E_PROXY:-}" ]; then
    export HTTP_PROXY="$NLAB_E2E_PROXY"
    export HTTPS_PROXY="$NLAB_E2E_PROXY"
    export ALL_PROXY="$NLAB_E2E_PROXY"
    export http_proxy="$NLAB_E2E_PROXY"
    export https_proxy="$NLAB_E2E_PROXY"
    export all_proxy="$NLAB_E2E_PROXY"
  fi
}

confirm_destructive() {
  [ "${NLAB_E2E_CONFIRM:-}" = '1' ] && return 0
  [ -t 0 ] || die '非交互执行须设置 NLAB_E2E_CONFIRM=1'
  printf '%s\n' '即将快照后重建本机 Node fixture：'
  printf '  - 删除 %s\n' "$HOME/.vite-plus"
  printf '  - 重建 fnm/nvm 数据与 fixture globals\n'
  printf '  - 修改真实 Fish/zsh 配置\n'
  printf '输入 RESET 继续: '
  read -r answer
  [ "$answer" = 'RESET' ] || die '已取消'
}

safe_remove() {
  local path="$1"
  case "$path" in
    "$HOME"/*) rm -rf -- "$path" ;;
    *) die "拒绝删除 HOME 外路径：$path" ;;
  esac
}

copy_snapshot_file() {
  local source="$1"
  local destination="$2"
  if [ -f "$source" ] || [ -L "$source" ]; then
    cp -p "$source" "$destination"
  fi
}

snapshot_environment() {
  local timestamp snapshot
  timestamp="$(date '+%Y-%m-%dT%H-%M-%S')-$$"
  snapshot="$STATE_ROOT/snapshots/$timestamp"
  mkdir -p "$snapshot"
  chmod 700 "$STATE_ROOT" "$STATE_ROOT/snapshots" "$snapshot"

  copy_snapshot_file "$HOME/.zshenv" "$snapshot/zshenv"
  copy_snapshot_file "$HOME/.zshrc" "$snapshot/zshrc"
  copy_snapshot_file "$HOME/.zprofile" "$snapshot/zprofile"
  copy_snapshot_file "$HOME/.config/fish/config.fish" "$snapshot/fish-config.fish"
  copy_snapshot_file "$HOME/.config/fish/conf.d/fnm.fish" "$snapshot/fish-fnm.fish"
  copy_snapshot_file "$HOME/.config/fish/conf.d/vite-plus.fish" "$snapshot/fish-vite-plus.fish"
  copy_snapshot_file "$HOME/.nrmrc" "$snapshot/nrmrc"
  copy_snapshot_file "$HOME/.bun/install/global/package.json" "$snapshot/bun-global-package.json"
  copy_snapshot_file "$HOME/.bun/install/global/bun.lock" "$snapshot/bun-global.lock"

  {
    printf 'createdAt=%s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
    printf 'home=%s\n' "$HOME"
    printf 'path=%s\n' "$PATH"
    command -v vp || true
    command -v fnm || true
    command -v nvm || true
    command -v node || true
    command -v pnpm || true
    command -v bun || true
    [ -x "$HOME/.vite-plus/bin/vp" ] && "$HOME/.vite-plus/bin/vp" list -g --json || true
    command -v fnm >/dev/null 2>&1 && fnm list || true
    [ -x "$HOME/.bun/bin/bun" ] && "$HOME/.bun/bin/bun" pm ls -g || true
  } > "$snapshot/inventory.txt" 2>&1
  chmod 600 "$snapshot/inventory.txt"
  LATEST_SNAPSHOT="$snapshot"
  export LATEST_SNAPSHOT
  log "快照：$snapshot"
}

rewrite_shell_file() {
  local file="$1"
  local repair source temp
  [ -f "$file" ] || return 0
  [ ! -L "$file" ] || die "拒绝改写 shell symlink：$file"
  source="$file"
  repair=''
  case "$file" in
    *.fish)
      require_command fish
      if ! fish -n "$file" >/dev/null 2>&1; then
        repair="$file.nlab-e2e-repair.$$"
        awk '
          { lines[NR] = $0 }
          END {
            for (line_number = 1; line_number <= NR; line_number += 1) {
              if (lines[line_number] == "# pnpm" && lines[line_number + 1] == "end" && lines[line_number + 2] == "# pnpm end") {
                line_number += 2
                continue
              }
              print lines[line_number]
            }
          }
        ' "$file" > "$repair"
        if cmp -s "$file" "$repair" || ! fish -n "$repair" >/dev/null 2>&1; then
          rm -f -- "$repair"
          die "Fish 配置原本已有未知语法错误，未覆盖：${file}（快照：${LATEST_SNAPSHOT:-未创建}）"
        fi
        source="$repair"
        log "已修复旧版 CLI 遗留的孤立 pnpm end：$file"
      fi
      ;;
  esac
  temp="$file.nlab-e2e.$$"
  awk '
    /^# >>> nlab-cli-fixture .* >>>$/ { fixture = 1; next }
    fixture && /^# <<< nlab-cli-fixture <<<$/{ fixture = 0; next }
    /^# >>> nlab-node-env-init vite-plus >>>$/ { vite = 1; next }
    vite && /^# <<< nlab-node-env-init vite-plus <<<$/{ vite = 0; next }
    /^# >>> nlab-node-env-init (bun|fnm|nvm-auto-switch) >>>$/ { old = 1; next }
    old && /^# <<< nlab-node-env-init <<<$/{ old = 0; next }
    fixture || vite || old { next }
    /^# Vite\+ bin \(https:\/\/viteplus\.dev\)$/ { next }
    /\.vite-plus\/env(\.fish)?/ { next }
    { print }
  ' "$source" > "$temp"
  rm -f -- "$repair"
  case "$file" in
    *.fish)
      if ! fish -n "$temp" >/dev/null 2>&1; then
        rm -f -- "$temp"
        die "重写结果未通过 fish -n，原文件保持不变：$file"
      fi
      ;;
  esac
  chmod "$(file_mode "$file")" "$temp"
  mv "$temp" "$file"
}

file_mode() {
  if stat -f '%Lp' "$1" >/dev/null 2>&1; then
    stat -f '%Lp' "$1"
  else
    stat -c '%a' "$1"
  fi
}

reset_vite_plus() {
  local vp="$HOME/.vite-plus/bin/vp"
  if [ -x "$vp" ] && ! "$vp" implode --yes; then
    log 'vp implode 失败；继续按固定 HOME allowlist 清理'
  fi
  safe_remove "$HOME/.vite-plus"
  rm -f -- "$HOME/.nrmrc"
  rewrite_shell_file "$HOME/.zshenv"
  rewrite_shell_file "$HOME/.zshrc"
  rewrite_shell_file "$HOME/.zprofile"
  rewrite_shell_file "$HOME/.bashrc"
  rewrite_shell_file "$HOME/.bash_profile"
  rewrite_shell_file "$HOME/.profile"
  rewrite_shell_file "$HOME/.config/fish/config.fish"
  rewrite_shell_file "$HOME/.config/fish/conf.d/fnm.fish"
  safe_remove "$HOME/.config/fish/conf.d/vite-plus.fish"
  log 'Vite+ binary、runtime、globals、shell loader 已清空'
}

reset_manager_state() {
  if command -v brew >/dev/null 2>&1 && brew list --versions fnm >/dev/null 2>&1; then
    brew uninstall fnm
  fi
  if command -v brew >/dev/null 2>&1 && brew list --versions nvm >/dev/null 2>&1; then
    brew uninstall nvm
  fi
  if command -v cargo >/dev/null 2>&1 && cargo install --list 2>/dev/null | grep -q '^fnm v'; then
    cargo uninstall fnm
  fi
  safe_remove "$HOME/.fnm"
  safe_remove "$HOME/.local/share/fnm"
  safe_remove "$HOME/Library/Application Support/fnm"
  safe_remove "$HOME/.local/state/fnm_multishells"
  safe_remove "$HOME/Library/Caches/fnm_multishells"
  rm -f -- "$HOME/.local/bin/fnm" "$HOME/.cargo/bin/fnm"
  safe_remove "$HOME/.nvm"
  safe_remove "$FIXTURE_ROOT"
  safe_remove "$HOME/.config/nlab-node-env-init-fixture"
  mkdir -p "$FIXTURE_ROOT"
  safe_remove "$HOME/.bun/install/global"
  rewrite_shell_file "$HOME/.zshrc"
  rewrite_shell_file "$HOME/.config/fish/config.fish"
  rewrite_shell_file "$HOME/.config/fish/conf.d/fnm.fish"
}

begin_case() {
  local name="$1"
  assert_safe_home
  configure_network
  require_command curl
  require_command awk
  require_command git
  confirm_destructive
  snapshot_environment
  reset_vite_plus
  reset_manager_state
  printf '%s\n' "$name" > "$FIXTURE_ROOT/case"
}

install_bun() {
  local installer
  if [ ! -x "$HOME/.bun/bin/bun" ]; then
    installer="$(mktemp "${TMPDIR:-/tmp}/nlab-bun-install.XXXXXX")"
    curl --fail --silent --show-error --location https://bun.com/install --output "$installer"
    BUN_INSTALL="$HOME/.bun" bash "$installer"
    rm -f "$installer"
  fi
  "$HOME/.bun/bin/bun" --version >/dev/null
  export BUN_INSTALL="$HOME/.bun"
}

install_fnm() {
  require_command brew
  brew install fnm
  FNM_BIN="$(brew --prefix fnm)/bin/fnm"
  [ -x "$FNM_BIN" ] || die "fnm 不可执行：$FNM_BIN"
  export FNM_BIN FNM_DIR
}

install_fnm_nodes() {
  local version
  for version in "$NODE_16" "$NODE_20" "$NODE_22" "$NODE_24"; do
    "$FNM_BIN" install --progress always "$version"
  done
  "$FNM_BIN" default "$NODE_24"
}

fnm_exec() {
  local version="$1"
  shift
  "$FNM_BIN" exec --using "$version" -- "$@"
}

npm_global_fnm() {
  local version="$1"
  shift
  fnm_exec "$version" npm install --global "$@" \
    --registry="$PACKAGE_REGISTRY" --no-audit --no-fund --loglevel=error
}

install_fnm_globals() {
  npm_global_fnm "$NODE_16" eslint@8.57.1 cowsay@1.6.0 pnpm@7.4.1
  npm_global_fnm "$NODE_20" typescript@5.7.3 prettier@3.4.2
  npm_global_fnm "$NODE_22" eslint@9.10.0 is-docker@3.0.0 nrm@1.3.1
  npm_global_fnm "$NODE_24" typescript@5.9.3 cowsay@1.6.0

  fnm_exec "$NODE_20" corepack enable pnpm
  fnm_exec "$NODE_20" corepack prepare pnpm@9.7.0 --activate
}

install_local_file_global() {
  local package="$FIXTURE_ROOT/local-global-package"
  mkdir -p "$package/bin"
  printf '%s\n' '{"name":"nlab-local-only","version":"1.0.0","bin":{"nlab-local-only":"bin/cli.js"}}' > "$package/package.json"
  printf '%s\n' '#!/usr/bin/env node' 'console.log("local-only")' > "$package/bin/cli.js"
  chmod 755 "$package/bin/cli.js"
  npm_global_fnm "$NODE_22" "$package"
}

install_bun_globals() {
  "$HOME/.bun/bin/bun" add --global --exact \
    eslint@9.9.0 typescript@5.6.3 cowsay@1.6.0 is-docker@3.0.0 nrm@1.3.1 \
    --registry="$PACKAGE_REGISTRY" --no-progress
}

install_pnpm_home() {
  local node_bin pnpm_fixture pnpm_version source_pnpm source_pnpx
  node_bin="$(fnm_exec "$NODE_20" node -p 'require("path").dirname(process.execPath)')"
  source_pnpm="$node_bin/pnpm"
  source_pnpx="$node_bin/pnpx"
  [ -e "$source_pnpm" ] || die "缺少 Corepack pnpm shim：$source_pnpm"
  pnpm_fixture="$FIXTURE_ROOT/pnpm-9.7.0-project"
  mkdir -p "$pnpm_fixture"
  printf '%s\n' '{"private":true,"packageManager":"pnpm@9.7.0"}' \
    > "$pnpm_fixture/package.json"
  mkdir -p "$PNPM_HOME"
  ln -sfn "$source_pnpm" "$PNPM_HOME/pnpm"
  [ -e "$source_pnpx" ] && ln -sfn "$source_pnpx" "$PNPM_HOME/pnpx"
  pnpm_version="$(
    cd "$pnpm_fixture"
    env PNPM_HOME="$PNPM_HOME" PATH="$node_bin:$PNPM_HOME:$PATH" \
      "$source_pnpm" --version
  )"
  [ "$pnpm_version" = '9.7.0' ] \
    || die "Corepack fixture 期望 pnpm 9.7.0，实际为 $pnpm_version"
  (
    cd "$pnpm_fixture"
    env PNPM_HOME="$PNPM_HOME" PATH="$node_bin:$PNPM_HOME:$PATH" \
      "$source_pnpm" add --global zx@8.3.0 --registry="$PACKAGE_REGISTRY"
  )
}

configure_nrm_fixture() {
  local listed
  listed="$(fnm_exec "$NODE_22" nrm ls)"
  if ! printf '%s\n' "$listed" | grep -Eq '(^|[[:space:]])zz[[:space:]]+-+'; then
    fnm_exec "$NODE_22" nrm add zz "$ZZ_REGISTRY"
  fi
  fnm_exec "$NODE_22" nrm use zz
}

create_reference_fixture() {
  local node
  node="$(fnm_exec "$NODE_20" node -p 'process.execPath')"
  mkdir -p "$HOME/.config/nlab-node-env-init-fixture"
  printf 'legacy_node=%s\nlegacy_command=fnm exec --using %s node\n' "$node" "$NODE_20" \
    > "$HOME/.config/nlab-node-env-init-fixture/runtime.conf"
}

create_multishell_fixture() {
  local root="$HOME/.local/state/fnm_multishells"
  mkdir -p "$root/fixture/bin"
  ln -sfn "$(fnm_exec "$NODE_24" node -p 'process.execPath')" "$root/fixture/bin/node"
}

install_nvm() {
  git clone --depth 1 --branch v0.40.3 https://github.com/nvm-sh/nvm.git "$HOME/.nvm"
  export NVM_DIR="$HOME/.nvm"
  # shellcheck disable=SC1091
  source "$NVM_DIR/nvm.sh" --no-use
  if [ "$(uname -s)-$(uname -m)" = 'Darwin-arm64' ]; then
    /usr/bin/arch -x86_64 /usr/bin/true >/dev/null 2>&1 \
      || die 'Node 14 x64 fixture 需要 Rosetta 2'
    /usr/bin/arch -x86_64 /bin/zsh -c '
      export NVM_DIR="$1"
      export NVM_NODEJS_ORG_MIRROR="$2"
      source "$NVM_DIR/nvm.sh" --no-use
      nvm install "$3"
    ' _ "$NVM_DIR" "$NODE_MIRROR" "$NVM_NODE_14"
  else
    nvm install "$NVM_NODE_14"
  fi
  nvm install "$NVM_NODE"
  nvm alias default "$NVM_NODE"
}

install_nvm_globals() {
  nvm exec "$NVM_NODE_14" npm install --global typescript@4.9.5 cowsay@1.5.0 \
    --registry="$PACKAGE_REGISTRY" --no-audit --no-fund --loglevel=error
  nvm exec "$NVM_NODE" npm install --global prettier@3.3.3 typescript@5.5.4 \
    --registry="$PACKAGE_REGISTRY" --no-audit --no-fund --loglevel=error
}

write_fish_fixture() {
  local mode="$1"
  local file="$HOME/.config/fish/config.fish"
  local temp
  mkdir -p "$(dirname "$file")"
  touch "$file"
  rewrite_shell_file "$file"
  temp="$file.nlab-e2e.$$"
  {
    cat "$file"
    printf '\n# >>> nlab-cli-fixture %s >>>\n' "$mode"
    printf 'set -gx BUN_INSTALL "$HOME/.bun"\n'
    printf 'fish_add_path --path --prepend "$BUN_INSTALL/bin"\n'
    printf 'set -gx FNM_DIR "$HOME/Library/Application Support/fnm"\n'
    printf 'fnm env --use-on-cd --shell fish | source\n'
    printf 'set -gx PNPM_HOME "%s"\n' "$PNPM_HOME"
    printf 'fish_add_path --path --prepend "$PNPM_HOME"\n'
    printf 'set -gx PROTO_HOME "$HOME/.proto"\n'
    printf 'fish_add_path --path --prepend "$PROTO_HOME/bin"\n'
    printf '# <<< nlab-cli-fixture <<<\n'
  } > "$temp"
  if ! fish -n "$temp" >/dev/null 2>&1; then
    rm -f -- "$temp"
    die "fixture 未通过 fish -n，原文件保持不变：$file"
  fi
  chmod "$(file_mode "$file")" "$temp"
  mv "$temp" "$file"
  mkdir -p "$HOME/.proto"
}

write_zsh_fixture() {
  local mode="$1"
  local file="$HOME/.zshrc"
  touch "$file"
  {
    printf '\n# >>> nlab-cli-fixture %s >>>\n' "$mode"
    printf 'export BUN_INSTALL="$HOME/.bun"\n'
    printf 'export PATH="$BUN_INSTALL/bin:$PATH"\n'
    case "$mode" in
      fnm | dual | partial)
        printf 'export FNM_DIR="$HOME/Library/Application Support/fnm"\n'
        printf 'eval "$(fnm env --use-on-cd --shell zsh)"\n'
        ;;
    esac
    case "$mode" in
      nvm | dual)
        printf 'export NVM_DIR="$HOME/.nvm"\n'
        printf '[ -s "$NVM_DIR/nvm.sh" ] && source "$NVM_DIR/nvm.sh"\n'
        ;;
    esac
    case "$mode" in
      fnm | dual | partial)
        printf 'export PNPM_HOME="%s"\n' "$PNPM_HOME"
        printf 'export PATH="$PNPM_HOME:$PATH"\n'
        ;;
    esac
    if [ "$mode" = 'partial' ]; then
      printf 'export PATH="%s/unknown-bin:$PATH"\n' "$FIXTURE_ROOT"
    fi
    printf 'export PROTO_HOME="$HOME/.proto"\n'
    printf 'export PATH="$PROTO_HOME/bin:$PATH"\n'
    printf '# <<< nlab-cli-fixture <<<\n'
  } >> "$file"
  mkdir -p "$HOME/.proto"
}

prepare_fnm_maximal() {
  local shell_name="$1"
  install_bun
  install_fnm
  install_fnm_nodes
  install_fnm_globals
  install_local_file_global
  install_bun_globals
  install_pnpm_home
  configure_nrm_fixture
  create_reference_fixture
  create_multishell_fixture
  if [ "$shell_name" = 'fish' ]; then
    write_fish_fixture fnm
  else
    write_zsh_fixture fnm
  fi
}

prepare_nvm_only() {
  install_bun
  install_nvm
  install_nvm_globals
  write_zsh_fixture nvm
}

prepare_dual_manager() {
  prepare_fnm_maximal zsh
  install_nvm
  install_nvm_globals
  rewrite_shell_file "$HOME/.zshrc"
  write_zsh_fixture dual
}

prepare_no_manager() {
  install_bun
  write_zsh_fixture none
}

add_partial_cleanup_fixtures() {
  local unknown="$FIXTURE_ROOT/unknown-bin"
  printf '%s\n' '保留此文件，用于验证 PNPM_HOME unknown-content partial。' > "$PNPM_HOME/keep-me.txt"
  mkdir -p "$unknown"
  printf '%s\n' '#!/bin/sh' 'echo 6.35.1' > "$unknown/pnpm"
  printf '%s\n' '#!/bin/sh' 'echo 6.35.1' > "$unknown/pnpx"
  chmod 755 "$unknown/pnpm" "$unknown/pnpx"
  rewrite_shell_file "$HOME/.zshrc"
  write_zsh_fixture partial
}

add_custom_taobao_conflict() {
  printf '%s\n' \
    '[taobao]' \
    'registry=https://wrong.example.test/' \
    '[zz]' \
    "registry=$ZZ_REGISTRY" \
    > "$HOME/.nrmrc"
  fnm_exec "$NODE_22" nrm use zz
}

print_inventory() {
  local case_name
  case_name="$(cat "$FIXTURE_ROOT/case")"
  log "场景：$case_name"
  if [ -n "${FNM_BIN:-}" ] && [ -x "$FNM_BIN" ]; then
    "$FNM_BIN" list
    for version in "$NODE_16" "$NODE_20" "$NODE_22" "$NODE_24"; do
      fnm_exec "$version" npm ls --global --depth=0 || true
    done
  fi
  if [ -s "$HOME/.nvm/nvm.sh" ]; then
    export NVM_DIR="$HOME/.nvm"
    # shellcheck disable=SC1091
    source "$NVM_DIR/nvm.sh" --no-use
    nvm ls
  fi
  [ -x "$HOME/.bun/bin/bun" ] && "$HOME/.bun/bin/bun" pm ls -g || true
  find "$PNPM_HOME" -maxdepth 4 -type f -o -type l 2>/dev/null | sort || true
  log "快照：$LATEST_SNAPSHOT"
}

enter_shell() {
  local shell_name="$1"
  local shell_path
  shell_path="$(command -v "$shell_name")"
  log "进入 $shell_name login shell；随后运行 Rust CLI"
  exec env SHELL="$shell_path" "$shell_path" -l
}
