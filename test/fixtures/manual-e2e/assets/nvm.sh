#!/bin/bash

nvm() {
  printf '%s\n' "$*" >> "$HOME/nvm-calls.log"

  case "$1" in
    install)
      version="$2"
      node_bin="$NVM_DIR/versions/node/v$version/bin"
      mkdir -p "$node_bin"
      cp "$NLAB_E2E_FAKE_ASSETS/node" "$node_bin/node"
      cp "$NLAB_E2E_FAKE_ASSETS/npm" "$node_bin/npm"
      cp "$NLAB_E2E_FAKE_ASSETS/corepack" "$node_bin/corepack"
      chmod 755 "$node_bin/node" "$node_bin/npm" "$node_bin/corepack"
      ;;
    alias)
      mkdir -p "$NVM_DIR/alias"
      printf '%s\n' "$3" > "$NVM_DIR/alias/$2"
      ;;
    exec)
      version="$2"
      shift 2
      export NLAB_E2E_FAKE_NODE_VERSION="$version"
      PATH="$NVM_DIR/versions/node/v$version/bin:$PATH" "$@"
      ;;
    ls)
      printf '%s\n' '       v20.11.0'
      printf '%s\n' '->     v24.15.0'
      ;;
    use)
      version="$2"
      if [ "$version" = default ]; then
        read -r version < "$NVM_DIR/alias/default"
      fi
      export PATH="$NVM_DIR/versions/node/v$version/bin:$PATH"
      ;;
    *) return 2 ;;
  esac
}

if [ "$1" != --no-use ]; then
  nvm use default
fi
