import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: () => "vp run precommit-cli",
  run: {
    cache: true,
    tasks: {
      release: {
        command: [
          "rm -rf ./dist",
          "turbo run build --filter=@nlab/docs",
          "node packages/docs/scripts/assemble-dist.mjs",
        ],
        cache: false,
      },
      "precommit-cli": {
        command: "sh packages/cli/scripts/precommit.sh",
        cache: false,
      },
    },
  },
});
