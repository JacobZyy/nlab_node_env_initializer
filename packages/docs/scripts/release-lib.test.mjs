import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import docsConfig from "../docs/.vitepress/config.mjs";

import {
  assembleDist,
  discoverReleaseArtifacts,
  parseCargoVersion,
  renderInstaller,
  SITE_BASE_PATH,
  STATIC_ASSET_BASE_URL,
  verifyDist,
} from "./release-lib.mjs";

test("reads only the Cargo package version", () => {
  assert.equal(
    parseCargoVersion('[package]\nname = "nlab"\nversion = "2.0.2"\n\n[dependencies]\nfoo = "9"\n'),
    "2.0.2",
  );
});

test("renders an installer with exact version and available platforms", () => {
  const rendered = renderInstaller("__NLAB_VERSION__ __NLAB_AVAILABLE_PLATFORMS__", {
    version: "2.0.2",
    platforms: ["darwin-arm64", "linux-x86_64"],
  });
  assert.equal(rendered, "2.0.2 darwin-arm64 linux-x86_64");
});

test("uses the deployment base and keeps terminal outside the CDN", () => {
  const config = docsConfig();
  assert.equal(config.base, SITE_BASE_PATH);
  assert.equal(STATIC_ASSET_BASE_URL, "https://s1.zhuanstatic.com/u/node_cli_initializer");
  assert.equal(config.themeConfig.logo, "/img/terminal.svg");

  const html = [
    `<link rel="preload stylesheet" href="${SITE_BASE_PATH}static/css/app.css">`,
    `<link rel="preload stylesheet" href="${SITE_BASE_PATH}vp-icons.css">`,
    `<script type="module" src="${SITE_BASE_PATH}static/js/app.js"></script>`,
    `<img src="${SITE_BASE_PATH}img/terminal.svg">`,
  ].join("");
  assert.equal(
    config.transformHtml(html),
    [
      `<link rel="preload stylesheet" href="${STATIC_ASSET_BASE_URL}/css/app.css">`,
      `<link rel="preload stylesheet" href="${STATIC_ASSET_BASE_URL}/css/vp-icons.css">`,
      `<script type="module" src="${STATIC_ASSET_BASE_URL}/js/app.js"></script>`,
      `<img src="${SITE_BASE_PATH}img/terminal.svg">`,
    ].join(""),
  );

  const pageChunkPlugin = config.vite.plugins.find(
    (plugin) => plugin.name === "vitepress-cdn-page-chunks",
  );
  assert.ok(pageChunkPlugin);
  assert.equal(
    pageChunkPlugin.transform(
      "pagePath = `${base}${__ASSETS_DIR__}/${pagePath}.${pageHash}.js`;",
      "/workspace/node_modules/vitepress/dist/client/app/utils.js",
    ),
    `pagePath = \`${STATIC_ASSET_BASE_URL}/js/\${pagePath}.\${pageHash}.js\`;`,
  );
});

test("accepts a complete release pair and rejects checksum drift", async () => {
  const directory = await mkdtemp(join(tmpdir(), "nlab-release-test-"));
  const archive = "nlab-node-env-init-darwin-arm64.tar.gz";
  try {
    await mkdir(directory, { recursive: true });
    const bytes = Buffer.from("archive fixture");
    const checksum = createHash("sha256").update(bytes).digest("hex");
    await writeFile(join(directory, archive), bytes);
    await writeFile(join(directory, `${archive}.sha256`), `${checksum}  ${archive}\n`);
    assert.deepEqual(
      (await discoverReleaseArtifacts(directory)).map((artifact) => artifact.platform),
      ["darwin-arm64"],
    );

    await writeFile(join(directory, archive), "changed");
    await assert.rejects(discoverReleaseArtifacts(directory), /checksum mismatch/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects a missing release artifact directory", async () => {
  const root = await mkdtemp(join(tmpdir(), "nlab-missing-release-test-"));
  try {
    await assert.rejects(
      discoverReleaseArtifacts(join(root, "missing")),
      /release artifacts missing/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("assembles docs and installer without copying committed CLI releases into dist", async () => {
  const root = await mkdtemp(join(tmpdir(), "nlab-dist-test-"));
  const archive = "nlab-node-env-init-darwin-arm64.tar.gz";
  try {
    await mkdir(join(root, "packages/cli"), { recursive: true });
    await mkdir(join(root, "release/2.0.2"), { recursive: true });
    await mkdir(join(root, "packages/docs/docs/.vitepress/dist/static/js/chunks"), {
      recursive: true,
    });
    await mkdir(join(root, "packages/docs/docs/.vitepress/dist/img"), { recursive: true });
    await mkdir(join(root, "packages/docs/docs/.vitepress/dist/guide"), { recursive: true });
    await mkdir(join(root, "packages/docs/docs/.vitepress/dist/maintainer"), { recursive: true });
    await mkdir(join(root, "packages/docs/release"), { recursive: true });
    await writeFile(
      join(root, "packages/cli/Cargo.toml"),
      '[package]\nname = "nlab"\nversion = "2.0.2"\n',
    );
    await writeFile(
      join(root, "packages/docs/docs/.vitepress/dist/index.html"),
      `<link rel="stylesheet" href="${STATIC_ASSET_BASE_URL}/css/vp-icons.css"><script src="${STATIC_ASSET_BASE_URL}/js/app.js"></script><img src="/img/terminal.svg"><h1>Docs</h1>`,
    );
    await writeFile(join(root, "packages/docs/docs/.vitepress/dist/404.html"), "<h1>404</h1>");
    await writeFile(
      join(root, "packages/docs/docs/.vitepress/dist/guide/install.html"),
      `<script src="${STATIC_ASSET_BASE_URL}/js/app.js"></script>`,
    );
    await writeFile(
      join(root, "packages/docs/docs/.vitepress/dist/maintainer/release.html"),
      `<link rel="stylesheet" href="${STATIC_ASSET_BASE_URL}/css/vp-icons.css">`,
    );
    await writeFile(join(root, "packages/docs/docs/.vitepress/dist/hashmap.json"), "{}");
    await writeFile(join(root, "packages/docs/docs/.vitepress/dist/vp-icons.css"), ".icon{}");
    await writeFile(join(root, "packages/docs/docs/.vitepress/dist/static/js/app.js"), "");
    await writeFile(
      join(root, "packages/docs/docs/.vitepress/dist/static/js/chunks/framework.fixture.js"),
      `const pageChunk = "${STATIC_ASSET_BASE_URL}/js/";`,
    );
    await writeFile(join(root, "packages/docs/docs/.vitepress/dist/img/terminal.svg"), "<svg/>");
    await writeFile(
      join(root, "packages/docs/release/install.sh.in"),
      "VERSION='__NLAB_VERSION__'\nPLATFORMS='__NLAB_AVAILABLE_PLATFORMS__'\n",
    );
    const bytes = Buffer.from("archive fixture");
    const checksum = createHash("sha256").update(bytes).digest("hex");
    await writeFile(join(root, "release/2.0.2", archive), bytes);
    await writeFile(join(root, "release/2.0.2", `${archive}.sha256`), `${checksum}  ${archive}\n`);

    await assembleDist({ root });
    await verifyDist({ root });
    assert.ok((await stat(join(root, "dist/webserver/index.html"))).isFile());
    assert.ok((await stat(join(root, "dist/webserver/guide/install.html"))).isFile());
    assert.ok((await stat(join(root, "dist/webserver/maintainer/release.html"))).isFile());
    assert.ok((await stat(join(root, "dist/static/js/app.js"))).isFile());
    assert.ok((await stat(join(root, "dist/static/css/vp-icons.css"))).isFile());
    assert.ok((await stat(join(root, "dist/js/app.js"))).isFile());
    assert.ok((await stat(join(root, "dist/css/vp-icons.css"))).isFile());
    assert.ok((await stat(join(root, "dist/webserver/img/terminal.svg"))).isFile());
    assert.ok((await stat(join(root, "dist/install.sh"))).isFile());
    assert.ok((await stat(join(root, "dist/static/install.sh"))).isFile());
    assert.equal(
      await readFile(join(root, "dist/webserver/install.sh"), "utf8"),
      await readFile(join(root, "dist/static/install.sh"), "utf8"),
    );
    assert.equal(
      await readFile(join(root, "dist/install.sh"), "utf8"),
      await readFile(join(root, "dist/static/install.sh"), "utf8"),
    );
    assert.ok((await stat(join(root, "release/2.0.2", archive))).isFile());
    await assert.rejects(stat(join(root, "dist/index.html")), { code: "ENOENT" });
    await assert.rejects(stat(join(root, "dist/guide")), { code: "ENOENT" });
    await assert.rejects(stat(join(root, "dist/nlab-node-env-init")), { code: "ENOENT" });
    await assert.rejects(stat(join(root, "dist/static/index.html")), { code: "ENOENT" });
    await assert.rejects(stat(join(root, "dist/images/terminal.svg")), { code: "ENOENT" });
    await assert.rejects(stat(join(root, "dist/static/terminal.svg")), { code: "ENOENT" });
    await assert.rejects(stat(join(root, "dist/static/img/terminal.svg")), { code: "ENOENT" });
    await assert.rejects(stat(join(root, "dist/static/media/terminal.svg")), { code: "ENOENT" });

    await writeFile(
      join(root, "dist/webserver/index.html"),
      `<link href="${SITE_BASE_PATH}static/css/app.css">`,
    );
    await assert.rejects(verifyDist({ root }), /asset reference outside CDN/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("hosted template keeps early unavailable-platform guard", async () => {
  const template = await readFile(new URL("../release/install.sh.in", import.meta.url), "utf8");
  assert.ok(
    template.includes(
      "DEFAULT_RELEASE_BASE_URL='https://gitlab.zhuanspirit.com/zz-n-lab/nlab_node_env_initializer/-/raw/master/release'",
    ),
  );
  const guard = template.indexOf('case " $AVAILABLE_PLATFORMS "');
  const download = template.indexOf('download "$WORK_DIR/$ARCHIVE"');
  assert.ok(guard >= 0 && download > guard);
});
