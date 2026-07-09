#!/usr/bin/env bash
set -euo pipefail

#==============================================================
# nlab-node-env-init Docker 测试套件
# 用法: ./test/docker-e2e.sh [scenario]
#   scenario: fresh | nvm-migrate | idempotent | all (默认 all)
#==============================================================

DIST_DIR="$(cd "$(dirname "$0")/.." && pwd)/dist"
IMAGE="node:22"

header() {
  echo ""
  echo "============================================"
  echo "  $1"
  echo "============================================"
}

#==============================================================
# 场景 1: 全新环境安装（无 nvm）
#==============================================================
test_fresh() {
  header "场景 1: 全新环境安装（无 nvm）"
  docker run -it --rm \
    -v "$DIST_DIR:/cli:ro" \
    $IMAGE bash -c '
      set -e
      echo "--- 1/4 bun ---"
      node /cli/index.mjs bun --yes --verbose
      source ~/.bashrc 2>/dev/null || true
      export PATH="$HOME/.bun/bin:$PATH"
      bun --version

      echo "--- 2/4 fnm（无 nvm） ---"
      node /cli/index.mjs fnm --yes --verbose
      export PATH="$HOME/.fnm/bin:$PATH"
      eval "$(fnm env --shell bash)"
      fnm list
      node --version

      echo "--- 3/4 corepack ---"
      node /cli/index.mjs corepack --yes --verbose
      corepack --version
      pnpm --version

      echo "--- 4/4 nrm ---"
      node /cli/index.mjs nrm --yes --verbose
      nrm ls

      echo ""
      echo "===== 全新安装验证结果 ====="
      echo "bun:       $(which bun)"
      echo "fnm:       $(which fnm)"
      echo "node:      $(which node) → $(node --version)"
      echo "corepack:  $(which corepack) → $(corepack --version)"
      echo "pnpm:      $(pnpm --version)"
      echo "nrm:       $(which nrm)"
      echo "nrm current: $(nrm current 2>/dev/null || echo N/A)"
    '
}

#==============================================================
# 场景 2: nvm 迁移（核心风险场景）
#==============================================================
test_nvm_migrate() {
  header "场景 2: nvm → fnm 全量迁移"
  docker run -it --rm \
    -v "$DIST_DIR:/cli:ro" \
    $IMAGE bash -c '
      set -e

      echo "--- 准备 nvm 环境 ---"
      curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
      export NVM_DIR="$HOME/.nvm"
      [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

      echo "--- 装 2 个 node 版本 + 全局包 ---"
      nvm install 20
      nvm install 22
      nvm alias default 20
      npm i -g ts-node nodemon          # v20 的全局包
      nvm use 22
      npm i -g pm2 serve                # v22 的全局包
      nvm use 20

      echo ""
      echo "===== 迁移前 nvm 状态 ====="
      echo "版本列表: $(nvm ls --no-colors | grep -o "v[0-9.]*" | tr "\n" " ")"
      echo "默认版本: $(nvm alias default)"
      echo "v20 全局包: $(npm ls -g --depth=0 2>/dev/null | tail -n +2 | tr "\n" " ")"
      nvm use 22 >/dev/null
      echo "v22 全局包: $(npm ls -g --depth=0 2>/dev/null | tail -n +2 | tr "\n" " ")"
      nvm use 20 >/dev/null

      echo ""
      echo "--- 先装 bun（fnm 迁移的前置） ---"
      node /cli/index.mjs bun --yes --verbose
      export PATH="$HOME/.bun/bin:$PATH"

      echo ""
      echo "--- 跑 fnm 子命令（含 nvm 迁移） ---"
      node /cli/index.mjs fnm --yes --verbose
      export PATH="$HOME/.fnm/bin:$PATH"
      eval "$(fnm env --shell bash)"

      echo ""
      echo "===== 迁移后验证 ====="
      echo "fnm 版本列表:"
      fnm list

      echo ""
      echo "v20 全局包（fnm 管理下）:"
      fnm exec --using=20 npm ls -g --depth=0 2>/dev/null | tail -n +2

      echo ""
      echo "v22 全局包（fnm 管理下）:"
      fnm exec --using=22 npm ls -g --depth=0 2>/dev/null | tail -n +2

      echo ""
      echo "默认版本: $(fnm default)"

      echo ""
      echo "nvm 目录是否已删:"
      if [ -d "$NVM_DIR" ]; then
        echo "  ❌ $NVM_DIR 仍存在"
      else
        echo "  ✓ $NVM_DIR 已删除"
      fi

      echo ""
      echo ".bashrc 中 nvm 行是否已清:"
      if grep -q "NVM_DIR" ~/.bashrc 2>/dev/null; then
        echo "  ❌ 仍有 nvm 行"
        grep "NVM" ~/.bashrc
      else
        echo "  ✓ nvm 行已清除"
      fi
    '
}

#==============================================================
# 场景 3: 幂等性（重复运行不报错）
#==============================================================
test_idempotent() {
  header "场景 3: 幂等性验证"
  docker run -it --rm \
    -v "$DIST_DIR:/cli:ro" \
    $IMAGE bash -c '
      set -e
      export PATH="$HOME/.bun/bin:$PATH"

      echo "--- 第一次 all ---"
      node /cli/index.mjs all --yes --verbose
      echo "exit code: $?"

      echo ""
      echo "--- 第二次 all（应全部跳过） ---"
      node /cli/index.mjs all --yes --verbose
      echo "exit code: $?"

      echo ""
      echo "--- 第三次单独 bun（应跳过） ---"
      node /cli/index.mjs bun --yes
      echo "exit code: $?"
    '
}

#==============================================================
# 场景 4: 全流程（fresh + idempotent 一体）
#==============================================================
test_all() {
  header "全流程: fresh 安装 → 幂等验证"
  docker run -it --rm \
    -v "$DIST_DIR:/cli:ro" \
    $IMAGE bash -c '
      set -e
      export PATH="$HOME/.bun/bin:$HOME/.fnm/bin:$PATH"

      echo "========== 第一轮: 全新安装 =========="
      node /cli/index.mjs all --yes --verbose

      source ~/.bashrc 2>/dev/null || true
      eval "$(fnm env --shell bash)" 2>/dev/null || true

      echo ""
      echo "===== 安装结果 ====="
      echo "bun:      $(bun --version)"
      echo "node:     $(node --version)"
      echo "fnm:      $(fnm --version)"
      echo "corepack: $(corepack --version)"
      echo "pnpm:     $(pnpm --version)"
      echo "nrm:      $(nrm --version)"

      echo ""
      echo "========== 第二轮: 幂等验证 =========="
      node /cli/index.mjs all --yes --verbose

      echo ""
      echo "===== rcfile 检查 ====="
      echo "--- .bashrc marker blocks ---"
      grep "nlab-node-env-init" ~/.bashrc || echo "(none)"

      echo ""
      echo "===== 最终体检 ====="
      echo "which bun:      $(which bun)"
      echo "which fnm:      $(which fnm)"
      echo "which node:     $(which node)"
      echo "which corepack: $(which corepack)"
      echo "which nrm:      $(which nrm)"
    '
}

#==============================================================
# Main
#==============================================================
SCENARIO="${1:-all}"

case "$SCENARIO" in
  fresh)        test_fresh ;;
  nvm-migrate)  test_nvm_migrate ;;
  idempotent)   test_idempotent ;;
  all)          test_fresh; test_nvm_migrate; test_idempotent ;;
  *)
    echo "Usage: $0 [fresh|nvm-migrate|idempotent|all]"
    echo ""
    echo "  fresh        全新环境安装（无 nvm）"
    echo "  nvm-migrate  nvm → fnm 全量迁移"
    echo "  idempotent   幂等性验证（需先跑过 fresh）"
    echo "  all          全部三个场景（默认）"
    exit 1
    ;;
esac

echo ""
echo "============================================"
echo "  测试完成: $SCENARIO"
echo "============================================"
