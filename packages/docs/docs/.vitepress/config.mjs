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
    head: [
      ["meta", { name: "theme-color", content: "#eff1f5", media: "(prefers-color-scheme: light)" }],
      ["meta", { name: "theme-color", content: "#24273a", media: "(prefers-color-scheme: dark)" }],
    ],
    markdown: {
      codeCopyButtonTitle: "复制代码",
      theme: {
        light: "catppuccin-latte",
        dark: "catppuccin-macchiato",
      },
    },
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
      search: {
        provider: "local",
        options: {
          translations: {
            button: { buttonText: "搜索", buttonAriaLabel: "搜索文档" },
            modal: {
              displayDetails: "显示详情",
              resetButtonTitle: "清空搜索",
              backButtonTitle: "关闭搜索",
              noResultsText: "未找到结果",
              footer: {
                selectText: "选择",
                selectKeyAriaLabel: "Enter",
                navigateText: "切换",
                navigateUpKeyAriaLabel: "向上",
                navigateDownKeyAriaLabel: "向下",
                closeText: "关闭",
                closeKeyAriaLabel: "Escape",
              },
            },
          },
        },
      },
      nav: [
        { text: "快速开始", link: "/guide/install" },
        { text: "项目契约", link: "/guide/configuration" },
        {
          text: "环境初始化",
          items: [
            { text: "模式选择", link: "/guide/modes" },
            { text: "保守模式", link: "/guide/conservative" },
            { text: "激进模式", link: "/guide/aggressive" },
            { text: "安全边界", link: "/guide/safety" },
          ],
        },
        {
          text: "维护",
          items: [
            { text: "本地开发", link: "/maintainer/development" },
            { text: "构建发布", link: "/maintainer/release" },
          ],
        },
      ],
      sidebar: {
        "/guide/": [
          {
            text: "开始使用",
            items: [
              { text: "为什么需要它", link: "/guide/why" },
              { text: "快速开始", link: "/guide/install" },
              { text: "项目契约", link: "/guide/configuration" },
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
      darkModeSwitchLabel: "外观",
      lightModeSwitchTitle: "切至浅色",
      darkModeSwitchTitle: "切至深色",
      sidebarMenuLabel: "目录",
      returnToTopLabel: "返回顶部",
      skipToContentLabel: "跳至正文",
    },
  });
};
