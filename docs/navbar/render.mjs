import { readFileSync } from "node:fs";
import { createAssetVersions } from "../assets/versions.mjs";

export const sections = [
  ["experiments", "Experiments", [
    ["evolution-simulator", "Evolution Lab"],
    ["design-studio", "Design Studio"],
  ]],
  ["learning", "Learning", [
    ["learned-media", "Learned Media", "https://stiwarilbj.github.io/Learned_Media/Shantanu_Tiwari/learning"],
    ["places-game", "Name the Place"],
  ]],
  ["games", "Games", [
    ["minesweeper", "Minesweeper"],
    ["snake", "Snake Game"],
    ["poker", "Hold’em Poker"],
  ]],
  ["old-projects", "Old Projects", [
    ["ascii-art-generator", "ASCII Art Tool"],
    ["google-docs-style-editor", "Docs Style Tool"],
    ["graphing-calculator", "Graphing Tool"],
    ["interactive-electoral-map", "Electoral Map"],
    ["interactive-fractal-generator", "Fractal Explorer"],
    ["significance-tests-and-confidence-intervals", "Stats Calculator"],
    ["task-tracker", "Task Tracker"],
    ["text-editor-with-terminal", "Terminal Editor"],
    ["ui-color-builder", "Color Builder"],
  ]],
];

const navbarHeader = /^([ \t]*)<header data-site-navbar>[\s\S]*?<\/header>/m;
const navbarAssets = /^[ \t]*<!-- Shared navbar assets -->\r?\n[\s\S]*?^[ \t]*<!-- End shared navbar assets -->\r?\n/m;
const endOfHead = /^([ \t]*)<\/head>/m;
const navbarScript = readFileSync(new URL("./navbar.js", import.meta.url), "utf8").trimEnd();
const navbarStyles = ["navbar", "dropdown", "search"].map((name) => `navbar/${name}.css`);
const projectLabUrl = "https://stiwarilbj.github.io/Shantanu_Tiwari/";

export function escapeHtml(value) {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function renderNavigation(root, pagePath) {
  const href = (path, url) => `href="${escapeHtml(url ?? root + path)}"${!url && path === pagePath ? ' aria-current="page"' : ""}`;

  const sectionLinks = sections.map(([slug, name, projects = []]) => {
    const projectLinks = projects.map(([path, title, url]) => `
              <li><a ${href(`${slug}/${path}/`, url)} data-nav-search>${escapeHtml(title)}</a></li>`).join("");
    return `
        <li class="nav-item">
          <a class="category-link" ${href(`${slug}/`)} aria-controls="${slug}-panel" aria-expanded="false" data-nav-search>
            <span class="category-label">${escapeHtml(name)} <span class="chevron" aria-hidden="true"></span></span>
          </a>
          <div class="nav-panel" id="${slug}-panel" hidden>
            <ul class="nav-panel-links">${projectLinks}
            </ul>
          </div>
        </li>`;
  }).join("");

  return `  <nav class="site-nav" aria-label="Main navigation">
    <a class="wordmark" ${href("")}>Project Lab</a>
    <div class="nav-search" role="search" aria-label="Project Lab">
      <span class="nav-search-field">
        <input type="search" role="combobox" aria-label="Search projects and sections"
          aria-autocomplete="list" aria-expanded="false" aria-controls="nav-search-options"
          placeholder="Search" autocomplete="off" spellcheck="false">
      </span>
      <div class="nav-search-results" hidden>
        <ul id="nav-search-options" role="listbox" aria-label="Search results"></ul>
        <p class="nav-search-empty" role="status">No matching pages</p>
      </div>
    </div>
    <div class="nav-menu">
      <button class="menu-toggle" type="button" aria-controls="nav-links" aria-expanded="false">
        Menu <span class="chevron" aria-hidden="true"></span>
      </button>
      <ul class="nav-links" id="nav-links">${sectionLinks}
      </ul>
    </div>
  </nav>`;
}

export function renderNavbar(html, pageFile, versions = createAssetVersions()) {
  if (!navbarHeader.test(html) || !endOfHead.test(html)) {
    throw new Error(`Add a head and a <header data-site-navbar></header> to ${pageFile}`);
  }

  const root = "../".repeat(pageFile.split("/").length - 1) || "./";
  const pagePath = pageFile.replace(/(^|\/)index\.html$/, "$1");
  const isSectionLanding = sections.some(([slug]) => pagePath === `${slug}/`);
  const markup = `<header data-site-navbar>
  <script>
(${navbarScript})(document.currentScript.parentElement, document.getElementById("navbar-search-module").href);
  </script>
${renderNavigation(root, pagePath)}
  <script>document.currentScript.parentElement.dispatchEvent(new Event("navbar-parsed"));</script>
</header>`;

  const assets = [
    "<!-- Shared navbar assets -->",
    ...navbarStyles.map((path) => `<link rel="stylesheet" href="${root}${path}">`),
    `<link id="navbar-search-module" rel="modulepreload" href="${root}navbar/search.js">`,
    ...(isSectionLanding ? [
      `<link rel="preload" as="font" type="font/woff2" crossorigin fetchpriority="low" href="${root}assets/inter-latin.woff2">`,
    ] : []),
    "<!-- End shared navbar assets -->",
  ];

  const rendered = html
    .replace(navbarHeader, (_, indent) => markup.split("\n").map((line) => line && indent + line).join("\n"))
    .replace(navbarAssets, "")
    .replace(endOfHead, (tag, indent) => [
      ...assets.map((line) => `${indent}  ${line}`),
      tag,
    ].join("\n"));

  return versions.versionPage(rendered, pageFile);
}

export function renderNavbarEmbed(versions) {
  const versioned = (asset) => `../${asset}?v=${versions.assetVersion(asset)}`;

  return `// Generated by docs/navbar/generate.mjs.
${navbarScript}

const header = document.querySelector("[data-project-lab-embed]");
if (header) {
  const stylesheets = await Promise.all(${JSON.stringify(navbarStyles.map(versioned))}.map((path) =>
    new Promise((resolve) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = new URL(path, import.meta.url).href;
      link.addEventListener("load", () => resolve(true), { once: true });
      link.addEventListener("error", () => resolve(false), { once: true });
      document.head.append(link);
    })
  ));

  if (stylesheets.every(Boolean)) {
    header.innerHTML = \`
${renderNavigation(projectLabUrl)}
    \`;
    const currentPage = location.origin + location.pathname.replace(/\\/$/, "");
    for (const link of header.querySelectorAll("[data-nav-search]")) {
      if (link.href.replace(/\\/$/, "") === currentPage) link.setAttribute("aria-current", "page");
    }
    setupNavbar(header, new URL(${JSON.stringify(versioned("navbar/search.js"))}, import.meta.url).href);
    header.dispatchEvent(new Event("navbar-parsed"));
  }
}
`;
}
