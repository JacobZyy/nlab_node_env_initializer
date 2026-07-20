import { defineConfig } from "vitepress";
import { SITE_BASE_PATH, STATIC_ASSET_BASE_URL } from "../../scripts/release-lib.mjs";

const imageExtensions = new Set(["avif", "gif", "ico", "jpeg", "jpg", "png", "svg", "webp"]);
const fontExtensions = new Set(["eot", "otf", "ttf", "woff", "woff2"]);
const vitePressPageChunkPath = "pagePath = `${base}${__ASSETS_DIR__}/${pagePath}.${pageHash}.js`;";

function cdnPageChunkPlugin() {
  return {
    name: "vitepress-cdn-page-chunks",
    enforce: "pre",
    transform(code, id) {
      const modulePath = id.replaceAll("\\", "/").split("?", 1)[0];
      if (!modulePath.endsWith("/vitepress/dist/client/app/utils.js")) return null;
      if (!code.includes(vitePressPageChunkPath)) {
        throw new Error("VitePress page chunk path contract changed");
      }
      return code.replace(
        vitePressPageChunkPath,
        `pagePath = \`${STATIC_ASSET_BASE_URL}/js/\${pagePath}.\${pageHash}.js\`;`,
      );
    },
  };
}

function assetDirectory(name = "") {
  const extension = name.split(".").pop()?.toLowerCase();
  if (extension === "css") return "css";
  if (fontExtensions.has(extension)) return "font";
  if (imageExtensions.has(extension)) return "img";
  return "media";
}

export default () => {
  const staticAssetUrl = (path) => {
    const normalizedPath = path
      .replace(/^\//, "")
      .replace(/^node_cli_initializer\//, "")
      .replace(/^static\//, "");
    return `${STATIC_ASSET_BASE_URL}/${normalizedPath}`;
  };

  const transformHtml = (html) => {
    let transformed = html
      .replaceAll(
        `href="${SITE_BASE_PATH}vp-icons.css"`,
        `href="${staticAssetUrl("css/vp-icons.css")}"`,
      )
      .replaceAll('href="/vp-icons.css"', `href="${staticAssetUrl("css/vp-icons.css")}"`);

    for (const prefix of [`${SITE_BASE_PATH}static/`, "/static/"]) {
      transformed = transformed
        .replaceAll(`href="${prefix}`, `href="${STATIC_ASSET_BASE_URL}/`)
        .replaceAll(`src="${prefix}`, `src="${STATIC_ASSET_BASE_URL}/`);
    }
    return transformed;
  };

  return defineConfig({
    base: SITE_BASE_PATH,
    lang: "zh-CN",
    title: "nlab-node-env-init",
    description: "收敛开发机环境，并固化项目 Node 与 pnpm 工具链契约",
    cleanUrls: true,
    assetsDir: "static/js",
    lastUpdated: true,
    head: [["meta", { name: "theme-color", content: "#1b6ef3" }]],
    transformHtml,
    vite: {
      plugins: [cdnPageChunkPlugin()],
      experimental: {
        renderBuiltUrl: (filename) => staticAssetUrl(filename),
      },
      build: {
        rollupOptions: {
          output: {
            assetFileNames: (asset) =>
              `static/${assetDirectory(asset.name)}/[name]-[hash][extname]`,
          },
        },
      },
    },
    themeConfig: {
      logo: "/img/terminal.svg",
      siteTitle: "nlab-node-env-init",
      search: { provider: "local" },
      nav: [
        { text: "为什么", link: "/guide/why" },
        { text: "快速开始", link: "/guide/install" },
        { text: "详细配置", link: "/guide/configuration" },
        { text: "环境初始化", link: "/guide/modes" },
        { text: "维护", link: "/maintainer/development" },
      ],
      sidebar: {
        "/guide/": [
          {
            text: "开始使用",
            items: [
              { text: "为什么需要它", link: "/guide/why" },
              { text: "快速开始", link: "/guide/install" },
              { text: "详细配置", link: "/guide/configuration" },
            ],
          },
          {
            text: "环境初始化",
            items: [
              { text: "模式选择", link: "/guide/modes" },
              { text: "保守模式", link: "/guide/conservative" },
              { text: "激进模式", link: "/guide/aggressive" },
              { text: "安全边界", link: "/guide/safety" },
            ],
          },
        ],
        "/maintainer/": [
          {
            text: "维护指南",
            items: [
              { text: "本地开发", link: "/maintainer/development" },
              { text: "构建与发布", link: "/maintainer/release" },
            ],
          },
        ],
      },
      outline: { level: [2, 3], label: "本页目录" },
      lastUpdated: { text: "最后更新" },
      docFooter: { prev: "上一篇", next: "下一篇" },
      footer: {
        message: "Rust CLI；文档与发布站由 VitePress 构建。",
      },
    },
  });
};
