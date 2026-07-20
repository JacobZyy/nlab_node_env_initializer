import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { chmod, cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const RELEASE_PLATFORMS = ["darwin-arm64", "darwin-x86_64", "linux-arm64", "linux-x86_64"];
export const SITE_BASE_PATH = "/node_cli_initializer/";
export const STATIC_ASSET_BASE_URL = "https://s1.zhuanstatic.com/u/node_cli_initializer";

const archivePattern =
  /^nlab-node-env-init-(darwin-arm64|darwin-x86_64|linux-arm64|linux-x86_64)\.tar\.gz$/;
const moduleRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export function parseCargoVersion(source) {
  const marker = "[package]";
  const start = source.indexOf(marker);
  if (start < 0) throw new Error("Cargo.toml has no [package] section");

  const remainder = source.slice(start + marker.length);
  const nextSection = remainder.search(/^\[/m);
  const packageSection = nextSection < 0 ? remainder : remainder.slice(0, nextSection);
  const match = packageSection.match(/^version\s*=\s*"([^"]+)"\s*$/m);
  if (!match) throw new Error("Cargo.toml [package] has no version");
  return match[1];
}

export async function readCargoVersion(cargoPath) {
  return parseCargoVersion(await readFile(cargoPath, "utf8"));
}

export async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function parseChecksum(source, expectedArchive) {
  const match = source.trim().match(/^([a-f\d]{64})(?:\s+\*?(.+))?$/i);
  if (!match) throw new Error(`invalid checksum file for ${expectedArchive}`);
  if (match[2] && basename(match[2].trim()) !== expectedArchive) {
    throw new Error(`checksum names ${match[2].trim()}, expected ${expectedArchive}`);
  }
  return match[1].toLowerCase();
}

export async function discoverReleaseArtifacts(versionDirectory) {
  let entries;
  try {
    entries = await readdir(versionDirectory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`release artifacts missing: ${versionDirectory}`);
    }
    throw error;
  }

  const fileNames = new Set(entries.filter((entry) => entry.isFile()).map((entry) => entry.name));
  const archives = [...fileNames].filter((name) => name.endsWith(".tar.gz")).sort();
  const orphanChecksums = [...fileNames].filter(
    (name) => name.endsWith(".tar.gz.sha256") && !fileNames.has(name.slice(0, -".sha256".length)),
  );
  if (orphanChecksums.length) {
    throw new Error(`orphan release checksum: ${orphanChecksums.join(", ")}`);
  }
  if (!archives.length) throw new Error(`no release archives in ${versionDirectory}`);

  const artifacts = [];
  const platforms = new Set();
  for (const archiveName of archives) {
    const match = archiveName.match(archivePattern);
    if (!match) throw new Error(`invalid release archive name: ${archiveName}`);
    const platform = match[1];
    if (platforms.has(platform)) throw new Error(`duplicate release platform: ${platform}`);
    platforms.add(platform);

    const checksumName = `${archiveName}.sha256`;
    if (!fileNames.has(checksumName)) throw new Error(`checksum missing for ${archiveName}`);
    const expected = parseChecksum(
      await readFile(join(versionDirectory, checksumName), "utf8"),
      archiveName,
    );
    const actual = await sha256File(join(versionDirectory, archiveName));
    if (expected !== actual) throw new Error(`checksum mismatch for ${archiveName}`);
    artifacts.push({ platform, archiveName, checksumName, checksum: actual });
  }

  return artifacts.sort(
    (left, right) =>
      RELEASE_PLATFORMS.indexOf(left.platform) - RELEASE_PLATFORMS.indexOf(right.platform),
  );
}

export function renderInstaller(template, { version, platforms }) {
  if (!platforms.length) throw new Error("cannot render installer without a platform");
  const rendered = template
    .replaceAll("__NLAB_VERSION__", version)
    .replaceAll("__NLAB_AVAILABLE_PLATFORMS__", platforms.join(" "));
  if (/__NLAB_[A-Z_]+__/.test(rendered))
    throw new Error("installer template has unresolved placeholders");
  return rendered;
}

async function requireFile(path) {
  const details = await stat(path).catch(() => null);
  if (!details?.isFile()) throw new Error(`required file missing: ${path}`);
}

async function requireDirectory(path) {
  const details = await stat(path).catch(() => null);
  if (!details?.isDirectory()) throw new Error(`required directory missing: ${path}`);
}

async function htmlFiles(directory) {
  const results = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) results.push(...(await htmlFiles(path)));
    else if (entry.isFile() && entry.name.endsWith(".html")) results.push(path);
  }
  return results;
}

export async function assembleDist({ root = moduleRoot } = {}) {
  const cargoPath = join(root, "packages/cli/Cargo.toml");
  const version = await readCargoVersion(cargoPath);
  const docsOutput = join(root, "packages/docs/docs/.vitepress/dist");
  const artifactSource = join(root, "release", version);
  const templatePath = join(root, "packages/docs/release/install.sh.in");

  await requireFile(join(docsOutput, "index.html"));
  await requireFile(join(docsOutput, "vp-icons.css"));
  await requireFile(templatePath);
  const artifacts = await discoverReleaseArtifacts(artifactSource);
  const template = await readFile(templatePath, "utf8");
  const installer = renderInstaller(template, {
    version,
    platforms: artifacts.map((artifact) => artifact.platform),
  });

  const dist = join(root, "dist");
  const staticRoot = join(dist, "static");
  const webserverRoot = join(dist, "webserver");
  await rm(dist, { recursive: true, force: true });
  await cp(docsOutput, webserverRoot, { recursive: true });
  await rename(join(webserverRoot, "static"), staticRoot);
  await Promise.all(
    ["css", "js", "font", "img", "media"].map((name) =>
      mkdir(join(staticRoot, name), { recursive: true }),
    ),
  );
  await rename(join(webserverRoot, "vp-icons.css"), join(staticRoot, "css/vp-icons.css"));
  const installerPaths = [
    join(dist, "install.sh"),
    join(staticRoot, "install.sh"),
    join(webserverRoot, "install.sh"),
  ];
  await Promise.all(
    installerPaths.map(async (path) => {
      await writeFile(path, installer, { mode: 0o755 });
      await chmod(path, 0o755);
    }),
  );
  await Promise.all(
    ["css", "js", "font", "img", "media"].map((name) =>
      cp(join(staticRoot, name), join(dist, name), { recursive: true }),
    ),
  );

  return { dist, staticRoot, webserverRoot, version, artifacts };
}

export async function verifyDist({ root = moduleRoot } = {}) {
  const version = await readCargoVersion(join(root, "packages/cli/Cargo.toml"));
  const dist = join(root, "dist");
  const staticRoot = join(root, "dist/static");
  const webserverRoot = join(root, "dist/webserver");
  for (const directory of ["css", "js", "font", "img", "media"]) {
    await requireDirectory(join(staticRoot, directory));
    await requireDirectory(join(dist, directory));
  }
  await requireFile(join(webserverRoot, "index.html"));
  await requireFile(join(webserverRoot, "404.html"));
  await requireFile(join(webserverRoot, "hashmap.json"));
  await requireFile(join(webserverRoot, "img/terminal.svg"));
  await requireFile(join(staticRoot, "css/vp-icons.css"));
  for (const legacyTerminal of [
    join(dist, "images/terminal.svg"),
    join(staticRoot, "terminal.svg"),
    join(staticRoot, "img/terminal.svg"),
    join(staticRoot, "media/terminal.svg"),
  ]) {
    if (await stat(legacyTerminal).catch(() => null)) {
      throw new Error(`terminal.svg emitted at legacy path: ${legacyTerminal}`);
    }
  }
  if ((await htmlFiles(staticRoot)).length) {
    throw new Error("dist/static must not contain HTML");
  }
  if (await stat(join(dist, "index.html")).catch(() => null)) {
    throw new Error("dist root must not contain index.html");
  }

  const releaseDirectory = join(root, "release", version);
  const artifacts = await discoverReleaseArtifacts(releaseDirectory);
  const installer = await readFile(join(staticRoot, "install.sh"), "utf8");
  const rootInstaller = await readFile(join(dist, "install.sh"), "utf8");
  const webserverInstaller = await readFile(join(webserverRoot, "install.sh"), "utf8");
  if (rootInstaller !== installer) throw new Error("root and static installers differ");
  if (webserverInstaller !== installer) throw new Error("dist installers differ");
  if (/__NLAB_[A-Z_]+__/.test(installer))
    throw new Error("dist installer has unresolved placeholders");
  if (!installer.includes(`VERSION='${version}'`))
    throw new Error("dist installer version differs from Cargo");
  for (const artifact of artifacts) {
    if (!installer.includes(artifact.platform)) {
      throw new Error(`dist installer omits platform ${artifact.platform}`);
    }
  }
  if (await stat(join(dist, "nlab-node-env-init")).catch(() => null)) {
    throw new Error("dist must not contain release archives");
  }

  for (const legacyAssets of [join(dist, "assets"), join(staticRoot, "assets")]) {
    if (await stat(legacyAssets).catch(() => null)) {
      throw new Error(`VitePress emitted unexpected assets directory: ${legacyAssets}`);
    }
  }
  const chunkRoot = join(staticRoot, "js/chunks");
  await requireDirectory(chunkRoot);
  const frameworkFiles = (await readdir(chunkRoot, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && /^framework\..+\.js$/.test(entry.name))
    .map((entry) => entry.name);
  if (frameworkFiles.length !== 1) {
    throw new Error(`expected one VitePress framework chunk, found ${frameworkFiles.length}`);
  }
  const framework = await readFile(join(chunkRoot, frameworkFiles[0]), "utf8");
  if (!framework.includes(`${STATIC_ASSET_BASE_URL}/js/`)) {
    throw new Error("VitePress page chunks do not use the CDN root");
  }
  for (const htmlPath of await htmlFiles(webserverRoot)) {
    const html = await readFile(htmlPath, "utf8");
    if (html.includes(`${STATIC_ASSET_BASE_URL}/static/`)) {
      throw new Error(`CDN asset retains the static directory in ${htmlPath}`);
    }
    if (
      /\b(?:href|src)=["']\/(?:node_cli_initializer\/)?(?:assets|static|css|font|js|media)(?:\/|["'])/.test(
        html,
      )
    ) {
      throw new Error(`asset reference outside CDN in ${htmlPath}`);
    }
    if (/\b(?:href|src)=["']\/(?:node_cli_initializer\/)?vp-icons\.css["']/.test(html)) {
      throw new Error(`VitePress icon CSS reference outside CDN in ${htmlPath}`);
    }
  }
  return { version, artifacts };
}
