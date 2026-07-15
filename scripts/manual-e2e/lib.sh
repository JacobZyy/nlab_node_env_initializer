#!/usr/bin/env bash

set -euo pipefail

MANUAL_E2E_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE_ROOT="${NLAB_E2E_STATE_ROOT:-$HOME/.local/state/nlab-node-env-init-manual-e2e}"

FNM_VERSION="1.39.0"
NVM_VERSION="0.40.3"
BUN_VERSION="1.3.14"
NODE_OLD="20.11.0"
NODE_DEFAULT="24.15.0"
NODE_14="14.21.3"
NODE_16="16.19.0"
NODE_20="20.11.0"
NODE_22="22.21.0"
NODE_24="24.15.0"
PNPM_14="7.4.1"
PNPM_16="7.4.1"
PNPM_20="9.7.0"
PNPM_22="10.12.4"
PNPM_24="10.12.4"
PACKAGE_REGISTRY="https://rcnpm.zhuanspirit.com/"
NODE_MIRROR="https://npmmirror.com/mirrors/node/"

log() {
  printf '[manual-e2e] %s\n' "$*"
}

die() {
  printf '[manual-e2e] ERROR: %s\n' "$*" >&2
  exit 1
}

configure_network_env() {
  local proxy="${NLAB_E2E_PROXY:-}"
  [ -n "$proxy" ] || return 0
  export HTTP_PROXY="$proxy"
  export HTTPS_PROXY="$proxy"
  export ALL_PROXY="$proxy"
  export http_proxy="$proxy"
  export https_proxy="$proxy"
  export all_proxy="$proxy"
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
  copy_snapshot_file "$HOME/.proto/.prototools" "$snapshot/legacy-prototools"
  copy_snapshot_file "$HOME/.vite-plus/config.json" "$snapshot/vite-plus-config.json"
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
    command -v vp 2>/dev/null || true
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

  safe_remove "$HOME/.vite-plus"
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

require_rosetta_for_aggressive_scenario() {
  local scenario="$1"
  case "$scenario" in
    bun-fnm-bun-globals | fnm-node-globals) ;;
    *) return 0 ;;
  esac
  [ "$(uname -s)-$(uname -m)" = 'Darwin-arm64' ] || return 0
  [ -x /usr/bin/arch ] || die 'macOS arm64 aggressive 场景缺少 /usr/bin/arch'
  /usr/bin/arch -x86_64 /usr/bin/true >/dev/null 2>&1 \
    || die 'macOS arm64 aggressive 场景需要 Rosetta 2；请先执行 softwareupdate --install-rosetta'
}

check_scenario_prerequisites() {
  local shell_name="$1"
  local scenario="$2"
  configure_network_env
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
  require_rosetta_for_aggressive_scenario "$scenario"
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
  if ! nrm_command use "$current"; then
    log "nrm current 未切换到 $current；source 已补齐，继续"
  fi
}

create_legacy_proto_fixture() {
  local shell_name="$1"
  local rcfile
  mkdir -p "$HOME/.proto/tools/node/$NODE_20"
  printf 'keep\n' > "$HOME/.proto/sentinel"
  printf '[versions]\nnode = "%s"\n' "$NODE_20" > "$HOME/.proto/.prototools"

  case "$shell_name" in
    fish)
      rcfile="$HOME/.config/fish/config.fish"
      mkdir -p "$(dirname "$rcfile")"
      touch "$rcfile"
      {
        printf '\n# >>> nlab-node-env-init proto >>>\n'
        printf 'set -q PROTO_HOME; or set -gx PROTO_HOME "$HOME/.proto"\n'
        printf 'fish_add_path --path --prepend "$PROTO_HOME/shims" "$PROTO_HOME/bin"\n'
        printf '# <<< nlab-node-env-init <<<\n'
      } >> "$rcfile"
      ;;
    zsh)
      rcfile="$HOME/.zshrc"
      touch "$rcfile"
      {
        printf '\n# >>> nlab-node-env-init proto >>>\n'
        printf 'export PROTO_HOME="$HOME/.proto"\n'
        printf 'export PATH="$PROTO_HOME/shims:$PROTO_HOME/bin:$PATH"\n'
        printf '# <<< nlab-node-env-init <<<\n'
      } >> "$rcfile"
      ;;
    *) die "不支持 shell：$shell_name" ;;
  esac
}

attach_legacy_proto_runtime_from_fnm() {
  local source_root="$FNM_DIR/node-versions/v$NODE_20/installation"
  local legacy_root="$HOME/.proto/tools/node/$NODE_20"
  [ -x "$source_root/bin/node" ] || die "fnm Node $NODE_20 runtime 不完整：$source_root"
  [ -f "$source_root/lib/node_modules/npm/bin/npm-cli.js" ] \
    || die "fnm Node $NODE_20 缺少 npm CLI：$source_root"
  mkdir -p "$legacy_root"

  if [ ! -e "$legacy_root/bin" ] && [ ! -L "$legacy_root/bin" ]; then
    ln -s "$source_root/bin" "$legacy_root/bin"
  fi
  if [ ! -e "$legacy_root/lib" ] && [ ! -L "$legacy_root/lib" ]; then
    ln -s "$source_root/lib" "$legacy_root/lib"
  fi
  [ -x "$legacy_root/bin/node" ] || die "legacy proto Node $NODE_20 runtime 不完整：$legacy_root"
  [ -f "$legacy_root/lib/node_modules/npm/bin/npm-cli.js" ] \
    || die "legacy proto Node $NODE_20 缺少 npm CLI：$legacy_root"
  "$legacy_root/bin/node" "$legacy_root/lib/node_modules/npm/bin/npm-cli.js" \
    ls -g --depth=0 --json >/dev/null \
    || die "legacy proto Node $NODE_20 global inventory 不可执行"
  printf 'fnm-runtime-link\n' > "$legacy_root/.nlab-manual-e2e-fixture"
}

write_project_fixture() {
  local name="$1"
  local node_version="$2"
  local pnpm_version="${3:-}"
  local declaration="${4:-packageManager}"
  local path="$STATE_ROOT/fixtures/$name"
  mkdir -p "$path"
  printf '%s\n' "$node_version" > "$path/.node-version"
  if [ -z "$pnpm_version" ]; then
    printf '{"name":"nlab-%s","private":true}\n' "$name" > "$path/package.json"
  elif [ "$declaration" = 'devEngines' ]; then
    printf '{"name":"nlab-%s","private":true,"devEngines":{"packageManager":{"name":"pnpm","version":"%s"}}}\n' \
      "$name" "$pnpm_version" > "$path/package.json"
  else
    printf '{"name":"nlab-%s","private":true,"packageManager":"pnpm@%s"}\n' \
      "$name" "$pnpm_version" > "$path/package.json"
  fi
}

write_viteplus_project_fixtures() {
  local fixtures="$STATE_ROOT/fixtures"
  case "$fixtures" in
    /*/fixtures) ;;
    *) die "fixture 路径不安全：$fixtures" ;;
  esac
  rm -rf "$fixtures"
  mkdir -p "$fixtures"
  write_project_fixture node14 "$NODE_14" "$PNPM_14"
  write_project_fixture node16 "$NODE_16" "$PNPM_16"
  write_project_fixture node20 "$NODE_20" "$PNPM_20" devEngines
  write_project_fixture node22 "$NODE_22" "$PNPM_22"
  write_project_fixture node24 "$NODE_24" "$PNPM_24"
  write_project_fixture node24-latest "$NODE_24"
  mkdir -p "$fixtures/nvmrc-migration"
  printf 'v%s\n' "$NODE_14" > "$fixtures/nvmrc-migration/.nvmrc"
  printf '{"name":"nlab-nvmrc-migration","private":true,"packageManager":"pnpm@%s"}\n' \
    "$PNPM_14" > "$fixtures/nvmrc-migration/package.json"
  log "Vite+ 项目 fixtures：$fixtures"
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
  check_scenario_prerequisites "$shell_name" "$scenario"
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

  case "$scenario" in
    bun-fnm-bun-globals | fnm-node-globals)
      create_legacy_proto_fixture "$shell_name"
      attach_legacy_proto_runtime_from_fnm
      write_viteplus_project_fixtures
      ;;
  esac

  write_shell_config "$shell_name" "$manager" "$has_bun"
  print_inventory "$scenario" "$manager" "$has_bun"
  log "切换到 ${shell_name}：$MANUAL_E2E_DIR/switch-$shell_name.sh"
}

switch_shell() {
  local shell_name="$1"
  local shell_path
  shell_path="$(command -v "$shell_name" || true)"
  [ -n "$shell_path" ] || die "找不到 $shell_name"
  log "切换到 ${shell_path}；SHELL 环境变量同步更新"
  exec env SHELL="$shell_path" "$shell_path" -l
}
