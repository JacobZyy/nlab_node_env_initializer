import { defineConfig } from "vitepress";
import { SITE_BASE_PATH, STATIC_ASSET_BASE_URL } from "../../scripts/release-lib.mjs";

const imageExtensions = new Set(["avif", "gif", "ico", "jpeg", "jpg", "png", "svg", "webp"]);
const fontExtensions = new Set(["eot", "otf", "ttf", "woff", "woff2"]);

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
    description: "交互式初始化 Node 与 pnpm 工具链",
    cleanUrls: true,
    assetsDir: "static/js",
    lastUpdated: true,
    head: [["meta", { name: "theme-color", content: "#1b6ef3" }]],
    transformHtml,
    vite: {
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
        { text: "指南", link: "/guide/install" },
        { text: "维护", link: "/maintainer/development" },
      ],
      sidebar: {
        "/guide/": [
          {
            text: "使用指南",
            items: [
              { text: "安装与启动", link: "/guide/install" },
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
