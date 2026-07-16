import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  discoverReleaseArtifacts,
  normalizeReleaseBaseUrl,
  parseCargoVersion,
  renderInstaller,
} from "./release-lib.mjs";
import { resolveRequestPath, resolveStaticFile } from "../webserver/server.mjs";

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

test("static request path remains inside web root", async () => {
  const root = "/tmp/nlab-static-root";
  assert.equal(resolveRequestPath(root, "/guide/install"), join(root, "guide/install"));
  assert.throws(() => resolveRequestPath(root, "/%2e%2e%2fsecret"), /escapes static root/);
});

test("static server resolves VitePress clean URLs", async () => {
  const root = await mkdtemp(join(tmpdir(), "nlab-static-test-"));
  try {
    await mkdir(join(root, "guide"), { recursive: true });
    await writeFile(join(root, "guide/install.html"), "<h1>Install</h1>");
    assert.equal(await resolveStaticFile(root, "/guide/install"), join(root, "guide/install.html"));
    assert.equal(await resolveStaticFile(root, "/missing"), null);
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
