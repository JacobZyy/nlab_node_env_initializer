import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const contentTypes = new Map([
  [".avif", "image/avif"],
  [".css", "text/css; charset=utf-8"],
  [".gif", "image/gif"],
  [".gz", "application/gzip"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".mp3", "audio/mpeg"],
  [".mp4", "video/mp4"],
  [".png", "image/png"],
  [".sha256", "text/plain; charset=utf-8"],
  [".sh", "text/x-shellscript; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".txt", "text/plain; charset=utf-8"],
  [".webm", "video/webm"],
  [".webp", "image/webp"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
]);

export function resolveRequestPath(root, requestUrl) {
  const absoluteRoot = resolve(root);
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(requestUrl, "http://localhost").pathname);
  } catch {
    throw new Error("invalid request URL");
  }
  if (pathname.includes("\0")) throw new Error("invalid request path");
  const candidate = resolve(absoluteRoot, `.${pathname}`);
  const child = relative(absoluteRoot, candidate);
  if (child === ".." || child.startsWith(`..${sep}`) || isAbsolute(child)) {
    throw new Error("request path escapes static root");
  }
  return candidate;
}

async function existingFile(path) {
  const details = await stat(path).catch(() => null);
  return details?.isFile() ? path : null;
}

export async function resolveStaticFile(root, requestUrl) {
  const requested = resolveRequestPath(root, requestUrl);
  return (
    (await existingFile(requested)) ??
    (await existingFile(`${requested}.html`)) ??
    (await existingFile(join(requested, "index.html")))
  );
}

function cacheControl(path) {
  if (path.endsWith(".html") || path.endsWith("install.sh")) return "no-cache";
  if (/[/\\](?:css|js|font)[/\\].+[.-][A-Za-z0-9_-]{8,}\./.test(path)) {
    return "public, max-age=31536000, immutable";
  }
  if (path.includes(`${sep}releases${sep}`)) return "public, max-age=31536000, immutable";
  return "public, max-age=3600";
}

export function createStaticServer(staticRoot) {
  return createServer(async (request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    try {
      const file = await resolveStaticFile(staticRoot, request.url ?? "/");
      if (!file) {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not Found\n");
        return;
      }
      const details = await stat(file);
      response.writeHead(200, {
        "Content-Type": contentTypes.get(extname(file).toLowerCase()) ?? "application/octet-stream",
        "Content-Length": details.size,
        "Cache-Control": cacheControl(file),
        "X-Content-Type-Options": "nosniff",
      });
      if (request.method === "HEAD") response.end();
      else createReadStream(file).pipe(response);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Bad Request";
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end(`${message}\n`);
    }
  });
}

export function startServer({
  host = process.env.HOST ?? "0.0.0.0",
  port = Number(process.env.PORT ?? 3000),
  staticRoot = resolve(fileURLToPath(new URL("../static", import.meta.url))),
} = {}) {
  const server = createStaticServer(staticRoot);
  server.listen(port, host, () => console.log(`nlab docs listening on http://${host}:${port}`));
  return server;
}

const entry = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === entry) startServer();
