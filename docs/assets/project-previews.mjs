import { posix } from "node:path";
import { escapeHtml, sections } from "../navbar/render.mjs";

const projectPreviews = new Map([
  ["evolution-simulator", {
    description: "Watch a population of blobs evolve over many generations",
    details: [
      "Set the food supply and decide how much traits like size, speed, and sight can change.",
      "Follow a blob through a day, skip ahead with Quick Sim, or replay a past generation.",
      "Use charts to track changes and compare runs side by side.",
    ].join(" "),
  }],
  ["design-studio", {
    description: "Make mosaics, wallpapers, and layered art you can download",
    details: [
      "Lock your favorite mosaic tiles while the rest change, or describe a wallpaper in a few words.",
      "Drag 40 styles and 39 see-through patterns onto a canvas, and each one adjusts to show up on what is under it.",
      "Save images, looping videos, colors, or a full style pack.",
    ].join(" "),
  }],
  ["learned-media", {
    description: "Find quick facts and videos on topics you choose",
    details: "Pick topics to build a feed of facts based on Wikipedia. You can also browse a curated video library by topic or creator.",
  }],
  ["places-game", {
    description: "Name as many places as you can before the timer runs out",
    details: [
      "Play worldwide or pick a country, then set the timer and choose starting and ending letters.",
      "Earn a point for each new place you name, even if you make a small typo.",
      "Get random examples or search for places by country, letters, name length, and words to include or skip.",
    ].join(" "),
  }],
  ["ascii-art-generator", {
    description: "Turn an image into a picture made of text",
    details: "Upload a photo and adjust the width, contrast, or character set to bring out the details. Copy the finished text or download it as a PNG.",
  }],
  ["google-docs-style-editor", {
    description: "Style a sample document and copy the CSS",
    details: "Add a heading or paragraph, then click it to set its font, color, and spacing. The preview and CSS update as you work, and the editor saves your changes in this browser.",
  }],
  ["graphing-calculator", {
    description: "Plot equations on a graph you can move and zoom",
    details: "Enter a function like y=x^2 or a vertical line like x=5. Plot several equations at once, then select one to find its value at a given x.",
  }],
  ["interactive-electoral-map", {
    description: "See how different state outcomes change the electoral vote",
    details: "Click any state to cycle through its possible outcomes. The totals move with each pick, so you can see which combinations get a candidate to 270.",
  }],
  ["interactive-fractal-generator", {
    description: "Explore fractals up close and save an image of what you find",
    details: "Switch between Mandelbrot, Julia, and other fractals. Change the zoom, center, and colors, then download the view as a PNG.",
  }],
  ["minesweeper", {
    description: "Clear a minefield using the clues on each tile",
    details: "Pick a difficulty and use each number to work out where the nearby mines are. Flag spots you suspect and try to beat your best time.",
  }],
  ["significance-tests-and-confidence-intervals", {
    description: "Run common tests and confidence intervals from sample statistics",
    details: "Pick a test or interval for means or proportions, then enter the sample numbers. Choose a significance or confidence level and read the result alongside the calculation.",
  }],
  ["snake", {
    description: "Steer a growing snake and try to beat your best score",
    details: "Use the arrow keys or WASD to grab food and avoid collisions. You can change the board size, speed, theme, and how much food appears.",
  }],
  ["task-tracker", {
    description: "Keep tasks and scheduled events together in one calendar",
    details: "Tag tasks, set due dates, and add events that repeat. Your list saves in this browser, and you can download or import it as a JSON file.",
  }],
  ["poker", {
    description: "Play Texas Hold’em against computer opponents",
    details: "Pick how many opponents to face, then choose when to check, call, raise, or fold. The game saves the current table so you can come back to it.",
  }],
  ["text-editor-with-terminal", {
    description: "Edit files, run simple file commands, and preview HTML",
    details: "Create folders or upload files, switch between tabs, and use the built-in terminal to move around. Run HTML beside the editor or in a new tab, then download your work.",
  }],
  ["ui-color-builder", {
    description: "Build a color palette and try it on sample interface controls",
    details: "Change the hue and saturation to see buttons, text, and backgrounds update. Switch between light and dark, then copy or download the color values as CSS.",
  }],
]);

const projects = new Map(sections.flatMap(([section, , entries = []]) =>
  entries.map(([slug, title, url]) => [slug, { title, path: `${section}/${slug}`, url }])
));
const previewCard = /^([ \t]*)<article\b[^>]*\sdata-project-preview="([^"]+)"[^>]*>[\s\S]*?<\/article>/gm;

export function renderProjectPreviews(html, pageFile) {
  return html.replace(previewCard, (_, indent, slug) => {
    const project = projects.get(slug);
    const preview = projectPreviews.get(slug);
    if (!project || !preview) {
      throw new Error(`Missing project title, route, or description for "${slug}" in ${pageFile}`);
    }

    const title = escapeHtml(project.title);
    const href = escapeHtml(project.url ?? `${posix.relative(posix.dirname(pageFile), project.path)}/`);
    const card = `<article class="tile project-tile project-preview" data-project-preview="${escapeHtml(slug)}">
  <a class="project-preview-link" href="${href}">
    <span class="project-preview-heading">
      <span class="tile-title">${title}</span>
      <span class="tile-arrow" aria-hidden="true">→</span>
    </span>
    <span class="tile-description">${escapeHtml(preview.description)}</span>
  </a>
  <details class="project-preview-details">
    <summary aria-label="More details about ${title}">More details</summary>
    <p>${escapeHtml(preview.details)}</p>
  </details>
</article>`;

    return card.split("\n").map((line) => indent + line).join("\n");
  });
}
