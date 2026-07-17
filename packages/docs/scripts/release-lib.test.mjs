import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  assembleDist,
  discoverReleaseArtifacts,
  normalizeReleaseBaseUrl,
  parseCargoVersion,
  renderInstaller,
  verifyDist,
} from "./release-lib.mjs";

test("reads only the Cargo package version", () => {
  assert.equal(
    parseCargoVersion('[package]\nname = "nlab"\nversion = "2.0.2"\n\n[dependencies]\nfoo = "9"\n'),
    "2.0.2",
  );
});

test("renders an installer with exact version, base URL, and available platforms", () => {
  const rendered = renderInstaller(
    "__NLAB_VERSION__ __NLAB_RELEASE_BASE_URL__ __NLAB_AVAILABLE_PLATFORMS__",
    {
      baseUrl: "https://localhost:8443/nlab-node-env-init/releases/",
      version: "2.0.2",
      platforms: ["darwin-arm64", "linux-x86_64"],
    },
  );
  assert.equal(
    rendered,
    "2.0.2 https://localhost:8443/nlab-node-env-init/releases darwin-arm64 linux-x86_64",
  );
  assert.throws(() => normalizeReleaseBaseUrl("http://example.test/releases"), /must use https/);
  assert.throws(
    () => normalizeReleaseBaseUrl("https://user:pass@example.test/releases"),
    /credentials/,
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

test("assembles docs and committed CLI artifacts into company dist", async () => {
  const root = await mkdtemp(join(tmpdir(), "nlab-dist-test-"));
  const archive = "nlab-node-env-init-darwin-arm64.tar.gz";
  try {
    await mkdir(join(root, "packages/cli/artifacts/2.0.2"), { recursive: true });
    await mkdir(join(root, "packages/docs/docs/.vitepress/dist/static/js"), { recursive: true });
    await mkdir(join(root, "packages/docs/release"), { recursive: true });
    await writeFile(
      join(root, "packages/cli/Cargo.toml"),
      '[package]\nname = "nlab"\nversion = "2.0.2"\n',
    );
    await writeFile(
      join(root, "packages/docs/docs/.vitepress/dist/index.html"),
      '<link rel="stylesheet" href="/static/css/vp-icons.css"><script src="/static/js/app.js"></script><h1>Docs</h1>',
    );
    await writeFile(join(root, "packages/docs/docs/.vitepress/dist/vp-icons.css"), ".icon{}");
    await writeFile(join(root, "packages/docs/docs/.vitepress/dist/static/js/app.js"), "");
    await writeFile(
      join(root, "packages/docs/release/install.sh.in"),
      "VERSION='__NLAB_VERSION__'\nBASE='__NLAB_RELEASE_BASE_URL__'\nPLATFORMS='__NLAB_AVAILABLE_PLATFORMS__'\n",
    );
    const bytes = Buffer.from("archive fixture");
    const checksum = createHash("sha256").update(bytes).digest("hex");
    await writeFile(join(root, "packages/cli/artifacts/2.0.2", archive), bytes);
    await writeFile(
      join(root, "packages/cli/artifacts/2.0.2", `${archive}.sha256`),
      `${checksum}  ${archive}\n`,
    );

    await assembleDist({ root, baseUrl: "https://example.test/nlab-node-env-init/releases" });
    await verifyDist({ root });
    assert.ok((await stat(join(root, "dist/webserver"))).isDirectory());
    assert.ok((await stat(join(root, "dist/index.html"))).isFile());
    assert.ok((await stat(join(root, "dist/static/js/app.js"))).isFile());
    assert.ok((await stat(join(root, "dist/static/css/vp-icons.css"))).isFile());
    assert.ok((await stat(join(root, "dist/nlab-node-env-init/install.sh"))).isFile());
    await assert.rejects(stat(join(root, "dist/static/index.html")), { code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("hosted template keeps early unavailable-platform guard", async () => {
  const template = await readFile(new URL("../release/install.sh.in", import.meta.url), "utf8");
  const guard = template.indexOf('case " $AVAILABLE_PLATFORMS "');
  const download = template.indexOf('download "$WORK_DIR/$ARCHIVE"');
  assert.ok(guard >= 0 && download > guard);
});
