#!/usr/bin/env bash

set -euo pipefail

MANUAL_E2E_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE_ROOT="${NLAB_E2E_STATE_ROOT:-$HOME/.local/state/nlab-node-env-init-manual-e2e}"
CURRENT_STATE="$STATE_ROOT/current.env"

FNM_VERSION="1.39.0"
NVM_VERSION="0.40.3"
BUN_VERSION="1.3.14"
NODE_OLD="20.11.0"
NODE_DEFAULT="24.15.0"
PACKAGE_REGISTRY="https://rcnpm.zhuanspirit.com/"
NODE_MIRROR="https://npmmirror.com/mirrors/node/"

log() {
  printf '[manual-e2e] %s\n' "$*"
}

die() {
  printf '[manual-e2e] ERROR: %s\n' "$*" >&2
  exit 1
}

list_scenarios() {
  printf '%s\n' \
    'bun-fnm-bun-globals  Bun + fnm；nrm/TypeScript/cowsay 由 Bun 全局管理' \
    'fnm-node-globals     Bun + fnm；全局包分散在两个 Node，Node 24 启用 Corepack' \
    'nvm-baseline         nvm；只在默认 Node 安装 nrm，不安装 Bun（仅 Zsh）' \
    'empty                仅保留 Bun；无 Node manager、nrm、Node 全局包'
}

validate_scenario() {
  case "$1" in
    bun-fnm-bun-globals | fnm-node-globals | nvm-baseline | empty) ;;
    *)
      list_scenarios >&2
      die "未知场景：$1"
      ;;
  esac
}

assert_safe_home() {
  [ -n "${HOME:-}" ] || die 'HOME 为空'
  [ "$HOME" != '/' ] || die '拒绝操作 HOME=/'
  case "$HOME" in
    /*) ;;
    *) die "HOME 必须是绝对路径：$HOME" ;;
  esac
}

safe_remove() {
  local path="$1"
  case "$path" in
    "$HOME"/*) rm -rf "$path" ;;
    *) die "拒绝删除 HOME 外路径：$path" ;;
  esac
}

copy_snapshot_file() {
  local source="$1"
  local destination="$2"
  if [ -f "$source" ]; then
    cp -p "$source" "$destination"
    chmod 600 "$destination"
  fi
}

snapshot_environment() {
  local timestamp snapshot
  timestamp="$(date '+%Y-%m-%dT%H-%M-%S')-$$"
  snapshot="$STATE_ROOT/snapshots/$timestamp"
  mkdir -p "$snapshot"
  chmod 700 "$STATE_ROOT" "$STATE_ROOT/snapshots" "$snapshot"

  copy_snapshot_file "$HOME/.config/fish/config.fish" "$snapshot/fish-config.fish"
  copy_snapshot_file "$HOME/.zshrc" "$snapshot/zshrc"
  copy_snapshot_file "$HOME/.bashrc" "$snapshot/bashrc"
  copy_snapshot_file "$HOME/.nrmrc" "$snapshot/nrmrc"
  copy_snapshot_file "$HOME/.proto/.prototools" "$snapshot/prototools"
  copy_snapshot_file "$HOME/.bun/install/global/package.json" "$snapshot/bun-global-package.json"
  copy_snapshot_file "$HOME/.bun/install/global/bun.lock" "$snapshot/bun-global.lock"

  {
    printf 'createdAt=%s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
    printf 'home=%s\n' "$HOME"
    printf 'path=%s\n' "$PATH"
    command -v bun 2>/dev/null || true
    command -v fnm 2>/dev/null || true
    command -v nvm 2>/dev/null || true
    command -v proto 2>/dev/null || true
    if command -v fnm >/dev/null 2>&1; then
      fnm list 2>&1 || true
    fi
    if [ -s "$HOME/.nvm/nvm.sh" ]; then
      NVM_DIR="$HOME/.nvm"
      export NVM_DIR
      # shellcheck disable=SC1091
      source "$NVM_DIR/nvm.sh" --no-use
      nvm ls 2>&1 || true
    fi
    if [ -x "$HOME/.bun/bin/bun" ]; then
      "$HOME/.bun/bin/bun" pm ls -g 2>&1 || true
    fi
  } > "$snapshot/inventory.txt"
  chmod 600 "$snapshot/inventory.txt"
  printf '%s\n' "$snapshot"
}

remove_managed_blocks() {
  local rcfile="$1"
  local temp
  [ -f "$rcfile" ] || return 0
  temp="$rcfile.nlab-manual-e2e.$$"
  awk '
    /^# >>> nlab-node-env-init .* >>>$/ { skipping = 1; next }
    skipping && /^# <<< nlab-node-env-init <<<$/{ skipping = 0; next }
    !skipping { print }
  ' "$rcfile" | awk '
    !/^[[:space:]]*export[[:space:]]+NVM_DIR=/ &&
    !/BUN_INSTALL/ &&
    !/\.bun\/(bin|_bun)/ &&
    !/nvm\.sh/ &&
    !(/bash_completion/ && /NVM_DIR/) &&
    !/fnm env --use-on-cd/ &&
    !/\.fnm\/bin/ &&
    !/\.local\/share\/fnm/
  ' > "$temp"
  mv "$temp" "$rcfile"
}

reset_environment() {
  local snapshot="$1"
  log "快照：$snapshot"

  if command -v brew >/dev/null 2>&1; then
    if brew list --versions fnm >/dev/null 2>&1; then
      brew uninstall fnm
    fi
    if brew list --versions nvm >/dev/null 2>&1; then
      brew uninstall nvm
    fi
  fi

  if [ -d "$HOME/.local/state/nlab-node-env-init" ]; then
    mv "$HOME/.local/state/nlab-node-env-init" "$snapshot/nlab-state"
  fi

  safe_remove "$HOME/.proto"
  safe_remove "$HOME/.fnm"
  safe_remove "$HOME/.nvm"
  safe_remove "$HOME/.local/share/fnm"
  safe_remove "$HOME/.local/state/fnm_multishells"
  safe_remove "$HOME/.local/share/nlab-node-env-init"
  safe_remove "$HOME/.cache/nlab-node-env-init"
  safe_remove "$HOME/.nrmrc"
  safe_remove "$HOME/.bun"

  remove_managed_blocks "$HOME/.config/fish/config.fish"
  remove_managed_blocks "$HOME/.zshrc"
  remove_managed_blocks "$HOME/.bashrc"
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || die "缺少命令：$1"
}

require_checksum_command() {
  if ! command -v shasum >/dev/null 2>&1 && ! command -v sha256sum >/dev/null 2>&1; then
    die '缺少 shasum 或 sha256sum'
  fi
}

sha256_file() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{ print $1 }'
  elif command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{ print $1 }'
  else
    die '缺少 shasum 或 sha256sum'
  fi
}

download_checked() {
  local url="$1"
  local destination="$2"
  local expected="$3"
  local actual
  curl --fail --location --show-error --progress-bar "$url" --output "$destination"
  actual="$(sha256_file "$destination")"
  [ "$actual" = "$expected" ] || die "SHA-256 校验失败：$(basename "$destination")"
}

resolve_bun_asset() {
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64)
      BUN_ASSET='bun-darwin-aarch64.zip'
      BUN_SHA256='d8b96221828ad6f97ac7ac0ab7e95872341af763001e8803e8267652c2652620'
      ;;
    Darwin-x86_64)
      BUN_ASSET='bun-darwin-x64.zip'
      BUN_SHA256='4183df3374623e5bab315c547cfa0974533cd457d86b73b639f7a87974cd6633'
      ;;
    Linux-aarch64)
      BUN_ASSET='bun-linux-aarch64.zip'
      BUN_SHA256='a27ffb63a8310375836e0d6f668ae17fa8d8d18b88c37c821c65331973a19a3b'
      ;;
    Linux-x86_64)
      BUN_ASSET='bun-linux-x64.zip'
      BUN_SHA256='951ee2aee855f08595aeec6225226a298d3fea83a3dcd6465c09cbccdf7e848f'
      ;;
    *) die "Bun 不支持当前平台：$(uname -s)-$(uname -m)" ;;
  esac
}

resolve_fnm_asset() {
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64 | Darwin-x86_64)
      FNM_ASSET='fnm-macos.zip'
      FNM_SHA256='f046483e85c53b3278efe49a3620c8680f22efa58a8dabfd03eafc6b59b31a25'
      ;;
    Linux-aarch64)
      FNM_ASSET='fnm-arm64.zip'
      FNM_SHA256='4eaff58b2c5bf30d0934027572dd0b5bbb60d2a1af309230b53662d4b1d45599'
      ;;
    Linux-x86_64)
      FNM_ASSET='fnm-linux.zip'
      FNM_SHA256='7807664f39d39fc518da1c35ba0181e4b3267603c4b1dedeb4b5fc6ae440a224'
      ;;
    *) die "fnm 不支持当前平台：$(uname -s)-$(uname -m)" ;;
  esac
}

install_bun() {
  local temp archive binary
  resolve_bun_asset
  temp="$(mktemp -d /tmp/nlab-bun.XXXXXX)"
  archive="$temp/$BUN_ASSET"
  download_checked "https://github.com/oven-sh/bun/releases/download/bun-v$BUN_VERSION/$BUN_ASSET" "$archive" "$BUN_SHA256"
  unzip -q "$archive" -d "$temp/unpacked"
  binary="$temp/unpacked/${BUN_ASSET%.zip}/bun"
  [ -f "$binary" ] || die "Bun 归档缺少二进制：$BUN_ASSET"
  mkdir -p "$HOME/.bun/bin"
  install -m 755 "$binary" "$HOME/.bun/bin/bun"
  ln -sfn bun "$HOME/.bun/bin/bunx"
  rm -rf "$temp"
  [ "$("$HOME/.bun/bin/bun" --version)" = "$BUN_VERSION" ] || die "Bun 版本不是 $BUN_VERSION"
}

install_fnm() {
  local temp archive
  resolve_fnm_asset
  temp="$(mktemp -d /tmp/nlab-fnm.XXXXXX)"
  archive="$temp/$FNM_ASSET"
  download_checked "https://github.com/Schniz/fnm/releases/download/v$FNM_VERSION/$FNM_ASSET" "$archive" "$FNM_SHA256"
  unzip -q "$archive" -d "$temp/unpacked"
  [ -f "$temp/unpacked/fnm" ] || die "fnm 归档缺少二进制：$FNM_ASSET"
  mkdir -p "$HOME/.fnm/bin"
  install -m 755 "$temp/unpacked/fnm" "$HOME/.fnm/bin/fnm"
  rm -rf "$temp"
  FNM_BIN="$HOME/.fnm/bin/fnm"
  FNM_DIR="$HOME/.local/share/fnm"
  [ "$($FNM_BIN --version)" = "fnm $FNM_VERSION" ] || die "fnm 版本不是 $FNM_VERSION"
  export FNM_BIN FNM_DIR
  FNM_NODE_DIST_MIRROR="$NODE_MIRROR" "$FNM_BIN" install --progress always "$NODE_OLD"
  FNM_NODE_DIST_MIRROR="$NODE_MIRROR" "$FNM_BIN" install --progress always "$NODE_DEFAULT"
  "$FNM_BIN" default "$NODE_DEFAULT"
}

install_nvm() {
  command -v curl >/dev/null 2>&1 || die '缺少 curl'
  export NVM_DIR="$HOME/.nvm"
  curl --fail --location --silent --show-error \
    "https://raw.githubusercontent.com/nvm-sh/nvm/v$NVM_VERSION/install.sh" \
    | PROFILE=/dev/null NVM_DIR="$NVM_DIR" bash
  [ -s "$NVM_DIR/nvm.sh" ] || die 'nvm 安装失败'
  # shellcheck disable=SC1091
  source "$NVM_DIR/nvm.sh" --no-use
  export NVM_NODEJS_ORG_MIRROR="${NODE_MIRROR%/}"
  nvm install "$NODE_OLD"
  nvm install "$NODE_DEFAULT"
  nvm alias default "$NODE_DEFAULT"
}

install_fnm_globals() {
  "$FNM_BIN" exec --using "$NODE_OLD" npm install --global \
    nrm@1.3.1 typescript@5.9.3 \
    --registry="$PACKAGE_REGISTRY" --no-audit --no-fund --loglevel=error
  "$FNM_BIN" exec --using "$NODE_DEFAULT" npm install --global \
    nrm@1.3.1 cowsay@1.6.0 \
    --registry="$PACKAGE_REGISTRY" --no-audit --no-fund --loglevel=error

  "$FNM_BIN" exec --using "$NODE_DEFAULT" corepack enable pnpm pnpx
  if "$FNM_BIN" exec --using "$NODE_DEFAULT" corepack install --help >/dev/null 2>&1; then
    COREPACK_NPM_REGISTRY="${PACKAGE_REGISTRY%/}" "$FNM_BIN" exec --using "$NODE_DEFAULT" corepack install -g pnpm@10.12.4
  else
    COREPACK_NPM_REGISTRY="${PACKAGE_REGISTRY%/}" "$FNM_BIN" exec --using "$NODE_DEFAULT" corepack prepare pnpm@10.12.4 --activate
  fi

  NRM_KIND='fnm'
  NRM_NODE="$NODE_DEFAULT"
  configure_nrm taobao
}

install_bun_globals() {
  "$HOME/.bun/bin/bun" add --global --exact \
    nrm@1.3.1 typescript@5.9.3 cowsay@1.6.0 \
    --registry="$PACKAGE_REGISTRY" --no-progress
  NRM_KIND='bun'
  NRM_NODE=''
  configure_nrm zz
}

install_nvm_globals() {
  nvm exec "$NODE_DEFAULT" npm install --global nrm@1.3.1 \
    --registry="$PACKAGE_REGISTRY" --no-audit --no-fund --loglevel=error
  NRM_KIND='nvm'
  NRM_NODE="$NODE_DEFAULT"
  configure_nrm zz
}

nrm_command() {
  case "$NRM_KIND" in
    bun) "$HOME/.bun/bin/nrm" "$@" ;;
    fnm) "$FNM_BIN" exec --using "$NRM_NODE" nrm "$@" ;;
    nvm) nvm exec "$NRM_NODE" nrm "$@" ;;
    *) die "未知 nrm provider：$NRM_KIND" ;;
  esac
}

configure_nrm() {
  local current="$1"
  local listed
  listed="$(nrm_command ls)"
  if ! printf '%s\n' "$listed" | grep -Eq '(^|[[:space:]])zz[[:space:]]+-+'; then
    nrm_command add zz "$PACKAGE_REGISTRY"
  fi
  listed="$(nrm_command ls)"
  if ! printf '%s\n' "$listed" | grep -Eq '(^|[[:space:]])taobao[[:space:]]+-+'; then
    nrm_command add taobao https://registry.npmmirror.com/
  fi
  nrm_command use "$current"
}

append_fish_config() {
  local manager="$1"
  local has_bun="$2"
  local rcfile="$HOME/.config/fish/config.fish"
  local fnm_bin_dir
  mkdir -p "$(dirname "$rcfile")"
  touch "$rcfile"
  {
    if [ "$has_bun" = '1' ]; then
      printf '\n# >>> nlab-node-env-init bun >>>\n'
      printf 'fish_add_path --path --prepend "$HOME/.bun/bin"\n'
      printf '# <<< nlab-node-env-init <<<\n'
    fi
    if [ "$manager" = 'fnm' ]; then
      fnm_bin_dir="$(dirname "$FNM_BIN")"
      printf '\n# >>> nlab-node-env-init fnm >>>\n'
      printf 'fish_add_path --path --prepend "%s"\n' "$fnm_bin_dir"
      printf 'set -gx FNM_DIR "$HOME/.local/share/fnm"\n'
      printf 'fnm env --use-on-cd --shell fish | source\n'
      printf '# <<< nlab-node-env-init <<<\n'
    fi
  } >> "$rcfile"
}

append_zsh_config() {
  local manager="$1"
  local has_bun="$2"
  local rcfile="$HOME/.zshrc"
  local fnm_bin_dir
  touch "$rcfile"
  {
    if [ "$has_bun" = '1' ]; then
      printf '\n# >>> nlab-node-env-init bun >>>\n'
      printf 'export PATH="$HOME/.bun/bin:$PATH"\n'
      printf '# <<< nlab-node-env-init <<<\n'
    fi
    if [ "$manager" = 'fnm' ]; then
      fnm_bin_dir="$(dirname "$FNM_BIN")"
      printf '\n# >>> nlab-node-env-init fnm >>>\n'
      printf 'export PATH="%s:$PATH"\n' "$fnm_bin_dir"
      printf 'export FNM_DIR="$HOME/.local/share/fnm"\n'
      printf 'eval "$(fnm env --use-on-cd --shell zsh)"\n'
      printf '# <<< nlab-node-env-init <<<\n'
    elif [ "$manager" = 'nvm' ]; then
      printf '\n# >>> nlab-node-env-init nvm-auto-switch >>>\n'
      printf 'export NVM_DIR="$HOME/.nvm"\n'
      printf '[ -s "$NVM_DIR/nvm.sh" ] && source "$NVM_DIR/nvm.sh" --no-use\n'
      printf '__nlab_nvm_auto_switch() {\n'
      printf '  if [ -f .nvmrc ] && command -v nvm >/dev/null 2>&1; then\n'
      printf '    nvm use --silent >/dev/null\n'
      printf '  fi\n'
      printf '}\n'
      printf 'autoload -U add-zsh-hook && add-zsh-hook chpwd __nlab_nvm_auto_switch\n'
      printf '__nlab_nvm_auto_switch\n'
      printf '# <<< nlab-node-env-init <<<\n'
    fi
  } >> "$rcfile"
}

write_shell_config() {
  local shell_name="$1"
  local manager="$2"
  local has_bun="$3"
  case "$shell_name" in
    fish) append_fish_config "$manager" "$has_bun" ;;
    zsh) append_zsh_config "$manager" "$has_bun" ;;
    *) die "不支持 shell：$shell_name" ;;
  esac
}

record_current_state() {
  local scenario="$1"
  local shell_name="$2"
  local manager="$3"
  local has_bun="$4"
  local snapshot="$5"
  mkdir -p "$STATE_ROOT"
  {
    printf 'SCENARIO=%q\n' "$scenario"
    printf 'SHELL_NAME=%q\n' "$shell_name"
    printf 'MANAGER=%q\n' "$manager"
    printf 'HAS_BUN=%q\n' "$has_bun"
    printf 'NODE_OLD=%q\n' "$NODE_OLD"
    printf 'NODE_DEFAULT=%q\n' "$NODE_DEFAULT"
    printf 'SNAPSHOT=%q\n' "$snapshot"
  } > "$CURRENT_STATE"
  chmod 600 "$CURRENT_STATE"
}

print_inventory() {
  local scenario="$1"
  local manager="$2"
  local has_bun="$3"
  log "场景完成：$scenario"
  if [ "$has_bun" = '1' ]; then
    "$HOME/.bun/bin/bun" --version
  else
    log 'Bun：无'
  fi
  case "$manager" in
    fnm)
      "$FNM_BIN" list
      "$FNM_BIN" exec --using "$NODE_OLD" npm ls -g --depth=0
      "$FNM_BIN" exec --using "$NODE_DEFAULT" npm ls -g --depth=0
      ;;
    nvm)
      nvm ls
      nvm exec "$NODE_DEFAULT" npm ls -g --depth=0
      ;;
    none) log 'Node manager：无' ;;
  esac
  if [ "$has_bun" = '1' ]; then
    "$HOME/.bun/bin/bun" pm ls -g 2>/dev/null || true
  fi
}

prepare_scenario() {
  local shell_name="$1"
  local scenario="$2"
  local snapshot manager='none' has_bun='0'
  validate_scenario "$scenario"
  if [ "$shell_name" = 'fish' ] && [ "$scenario" = 'nvm-baseline' ]; then
    die '官方 nvm 是 Bash/Zsh 函数，不能在纯 Fish 中可靠切换；请用 setup-zsh.sh nvm-baseline'
  fi
  assert_safe_home
  require_command curl
  require_command awk
  require_command "$shell_name"
  case "$scenario" in
    bun-fnm-bun-globals | fnm-node-globals)
      require_command unzip
      require_command install
      require_checksum_command
      resolve_bun_asset
      resolve_fnm_asset
      ;;
    nvm-baseline)
      require_command git
      ;;
    empty)
      require_command unzip
      require_command install
      require_checksum_command
      resolve_bun_asset
      ;;
  esac
  snapshot="$(snapshot_environment)"
  reset_environment "$snapshot"

  case "$scenario" in
    bun-fnm-bun-globals)
      install_bun
      install_fnm
      install_bun_globals
      manager='fnm'
      has_bun='1'
      ;;
    fnm-node-globals)
      install_bun
      install_fnm
      install_fnm_globals
      manager='fnm'
      has_bun='1'
      ;;
    nvm-baseline)
      install_nvm
      install_nvm_globals
      manager='nvm'
      ;;
    empty)
      install_bun
      manager='none'
      has_bun='1'
      ;;
  esac

  write_shell_config "$shell_name" "$manager" "$has_bun"
  record_current_state "$scenario" "$shell_name" "$manager" "$has_bun" "$snapshot"
  print_inventory "$scenario" "$manager" "$has_bun"
  log "自动 shell 验证：$MANUAL_E2E_DIR/verify-$shell_name.sh"
}

switch_shell() {
  local shell_name="$1"
  local shell_path
  shell_path="$(command -v "$shell_name" || true)"
  [ -n "$shell_path" ] || die "找不到 $shell_name"
  log "切换到 $shell_path；SHELL 环境变量同步更新"
  exec env SHELL="$shell_path" "$shell_path" -l
}

verify_shell() {
  local shell_name="$1"
  local temp root20 root24 base_path shell_path
  [ -f "$CURRENT_STATE" ] || die "缺少场景状态：$CURRENT_STATE"
  # shellcheck disable=SC1090
  source "$CURRENT_STATE"
  [ "$SHELL_NAME" = "$shell_name" ] || die "当前场景属于 $SHELL_NAME，不是 $shell_name"
  shell_path="$(command -v "$shell_name" || true)"
  [ -n "$shell_path" ] || die "找不到 $shell_name"
  temp="$(mktemp -d "/tmp/nlab-$shell_name-auto.XXXXXX")"
  trap 'rm -rf "$temp"' EXIT
  root20="$temp/node20"
  root24="$temp/node24"
  mkdir -p "$root20" "$root24"
  printf '%s\n' "$NODE_OLD" > "$root20/.nvmrc"
  printf '%s\n' "$NODE_DEFAULT" > "$root24/.nvmrc"
  base_path="$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

  if [ "$MANAGER" = 'none' ]; then
    if [ "$shell_name" = 'fish' ]; then
      env PATH="$base_path" SHELL="$shell_path" NLAB_HAS_BUN="$HAS_BUN" "$shell_path" --login --command '
        test "$NLAB_HAS_BUN" = 1; and type -q bun; or exit 1
        not type -q fnm; and not type -q nvm; and not type -q proto
      '
    else
      env PATH="$base_path" SHELL="$shell_path" ZDOTDIR="$HOME" NLAB_HAS_BUN="$HAS_BUN" "$shell_path" -lic \
        '[ "$NLAB_HAS_BUN" = 1 ] && command -v bun >/dev/null && ! command -v fnm >/dev/null && ! command -v nvm >/dev/null && ! command -v proto >/dev/null'
    fi
    log "$shell_name 自动初始化通过：Bun 可用，Node manager 为空"
    return
  fi

  if [ "$shell_name" = 'fish' ]; then
    env PATH="$base_path" SHELL="$shell_path" NLAB_HAS_BUN="$HAS_BUN" NLAB_NODE20_DIR="$root20" NLAB_NODE24_DIR="$root24" \
      NLAB_NODE20="$NODE_OLD" NLAB_NODE24="$NODE_DEFAULT" \
      "$shell_path" --login --command '
        if test "$NLAB_HAS_BUN" = 1
          type -q bun; or exit 1
        else
          not type -q bun; or exit 1
        end
        type -q node; or exit 1
        cd "$NLAB_NODE20_DIR"; or exit 1
        test (node --version) = "v$NLAB_NODE20"; or exit 1
        cd "$NLAB_NODE24_DIR"; or exit 1
        test (node --version) = "v$NLAB_NODE24"; or exit 1
      '
  else
    env PATH="$base_path" SHELL="$shell_path" ZDOTDIR="$HOME" NLAB_HAS_BUN="$HAS_BUN" NLAB_NODE20_DIR="$root20" NLAB_NODE24_DIR="$root24" \
      NLAB_NODE20="$NODE_OLD" NLAB_NODE24="$NODE_DEFAULT" \
      "$shell_path" -lic '
        if [ "$NLAB_HAS_BUN" = 1 ]; then
          command -v bun >/dev/null || exit 1
        else
          ! command -v bun >/dev/null || exit 1
        fi
        command -v node >/dev/null || exit 1
        cd "$NLAB_NODE20_DIR" || exit 1
        [ "$(node --version)" = "v$NLAB_NODE20" ] || exit 1
        cd "$NLAB_NODE24_DIR" || exit 1
        [ "$(node --version)" = "v$NLAB_NODE24" ] || exit 1
      '
  fi
  log "$shell_name 自动初始化与目录切换通过：$NODE_OLD -> $NODE_DEFAULT"
}
