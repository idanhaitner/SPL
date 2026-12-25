// Browser check for home's plant: no chapter's or review's name plate may touch the text beside the plant. Run while the site is served.
// Usage: node scripts/check-home.mjs [base url]. Without a url it serves `out`, so run it after `npm run build`.
import { chromium } from "playwright";
import { openCourse, startServer } from "./serve-out.mjs";

const { server, base } = process.argv[2] ? { base: process.argv[2] } : await startServer();
const browser = await chromium.launch();
const failures = [];
// The plant shows as one wide stem from 901px up.
const SIZES = [[910, 800], [1000, 640], [1024, 768], [1100, 900], [1240, 800], [1280, 720], [1440, 900], [1728, 1000], [1920, 1080]];

// Every leaf shut, then every leaf open: open leaves are bigger, which moves their plates.
async function check([width, height], open) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  // Already said no to the leaderboard, so its dialog never opens over the plant.
  await context.addInitScript(() => localStorage.setItem("study:systems-programming:player", '{"declined":true}'));
  if (open) await openCourse(context);
  const page = await context.newPage();
  await page.goto(base + "/", { waitUntil: "load" });
  await page.locator(".gh-stem-wide[data-ready]").waitFor();
  await page.evaluate(() => document.fonts.ready);
  const links = page.locator(".gh-stem-wide .gh-leaf-link");
  const count = await links.count();
  if (!count) failures.push(`${width}x${height}: no leaves found`);
  for (let i = 0; i < count; i++) {
    await links.nth(i).focus();
    const problem = await page.evaluate(() => {
      const plate = document.querySelector(".gh-stem-wide .gh-leaf-title rect")?.getBoundingClientRect();
      if (!plate) return "no name plate";
      const own = document.activeElement.querySelector("g, path").getBoundingClientRect();
      const boxes = [...document.querySelectorAll(".gh-word, .gh-lede, .gh-facts, .gh-hero-action a, .gh-topbar a, .gh-topbar button, .gh-topbar input")];
      const hit = boxes.filter((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = el.matches(".gh-lede, .gh-facts") ? [...range.getClientRects()] : [el.getBoundingClientRect()];
        return rects.some((b) => b.width > 0 && plate.left < b.right && b.left < plate.right && plate.top < b.bottom && b.top < plate.bottom);
      });
      if (hit.length) return `covers "${hit.map((el) => el.textContent.trim() || el.tagName).join(" ")}"`;
      const hero = document.querySelector(".gh-hero").getBoundingClientRect();
      if (plate.left < 0 || plate.right > innerWidth || plate.top < hero.top || plate.bottom > hero.bottom) return "runs off the hero";
      const [w, h] = [Math.min(plate.right, own.right) - Math.max(plate.left, own.left), Math.min(plate.bottom, own.bottom) - Math.max(plate.top, own.top)];
      return w > 0 && h > 0 && w * h > 0.25 * own.width * own.height ? "covers its own leaf" : null;
    });
    if (problem) failures.push(`${width}x${height}: ${await links.nth(i).getAttribute("aria-label")}: ${problem}`);
  }
  await context.close();
}

await Promise.all(SIZES.flatMap((size) => [check(size, false), check(size, true)]));
await browser.close();
server?.close();
if (failures.length) {
  console.error(`${failures.length} home check(s) failed:\n- ${failures.sort().join("\n- ")}`);
  process.exit(1);
}
console.log("Home checks passed.");
process.exit(0);
