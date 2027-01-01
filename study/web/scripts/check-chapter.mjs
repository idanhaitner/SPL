// Browser check for every chapter, every section, at phone and desktop width, in both themes. Run after `npm run build`.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { openCourse, startServer } from "./serve-out.mjs";

const slugs = fs.readdirSync(path.resolve("out/topics"));
const { server, base } = await startServer();
const browser = await chromium.launch();
const failures = [];

try {
  await Promise.all([[1440, "light"], [390, "dark"], [320, "light"]].map(async ([width, scheme]) => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, colorScheme: scheme });
    await openCourse(context);
    for (const slug of slugs) {
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
      await page.goto(`${base}/topics/${slug}/`, { waitUntil: "networkidle" });
      const buttons = page.locator("nav.parts button:not(.branch-head)");
      const sections = Math.max(await buttons.count(), 1);
      const cut = await page.locator("nav.parts button > span, .section-menu-list button > span").evaluateAll((labels) => labels.filter((label) => label.scrollWidth > label.clientWidth + 1 || label.getBoundingClientRect().right > label.parentElement.getBoundingClientRect().right + 1).map((label) => label.textContent));
      if (cut.length) failures.push(`${slug} at ${width}: the section list cuts off "${cut[0]}"`);
      for (let section = 0; section < sections; section += 1) {
        if (sections > 1) await buttons.nth(section).evaluate((button) => button.click());
        await page.waitForTimeout(40);
        const label = `${slug} section ${section + 1} at ${width}`;
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (overflow > 0) failures.push(`${label}: page overflows sideways by ${overflow}px`);
        const stuck = await page.evaluate(() => {
          const bad = [];
          for (const node of document.querySelectorAll(".reader-body pre, .reader-body table, .reader-body .math-display")) {
            if (node.getBoundingClientRect().right > innerWidth + 1 && !node.closest(".code-scroll, .table-wrap, .math-display, .blank-pre, .code-panel")) bad.push(node.tagName);
          }
          return bad;
        });
        if (stuck.length) failures.push(`${label}: ${stuck.join(", ")} runs off the screen`);
        if (sections > 1) {
          const current = await page.locator('nav.parts button[aria-current="location"]').count();
          if (current !== 1) failures.push(`${label}: the section stem marks ${current} sections as current`);
        }
      }
      if (errors.length) failures.push(`${slug} at ${width}: ${errors[0].slice(0, 120)}`);
      await page.close();
    }
    await context.close();
  }));
  // Going through a chapter to its end records it as read.
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => localStorage.setItem("study:systems-programming:player", '{"declined":true}'));
  const page = await context.newPage();
  await page.goto(`${base}/topics/run-time-environment/`, { waitUntil: "networkidle" });
  while (await page.getByRole("button", { name: "Continue", exact: true }).count()) await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Finish reading" }).click();
  await page.waitForTimeout(200);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("study:systems-programming")));
  if (!saved.read?.includes("run-time-environment")) failures.push("Finish reading did not record the chapter");
  // Every step of a chapter's session, found by skipping through it.
  const stepsOf = async (slug) => {
    await page.goto(`${base}/sessions/${slug}/`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Start step 1" }).click();
    const skip = page.getByRole("button", { name: "Skip for now" });
    while (await skip.count()) await skip.click();
    return page.evaluate((id) => JSON.parse(localStorage.getItem(`study:systems-programming:session:${id}`)).skipped, slug);
  };
  const finish = (slug, steps) => page.evaluate(([id, ids]) => {
    const value = JSON.parse(localStorage.getItem("study:systems-programming"));
    localStorage.setItem("study:systems-programming", JSON.stringify({ ...value, read: [...new Set([...value.read, id])], solved: [...value.solved, ...ids] }));
    window.dispatchEvent(new Event("study-progress"));
  }, [slug, steps]);
  // Chapter 2 opens once chapter 1 is read and its practice is solved, and nothing further opens.
  const firstSteps = await stepsOf("run-time-environment");
  await page.goto(`${base}/topics/memory-model/`, { waitUntil: "networkidle" });
  if (!(await page.locator(".locked-panel").count())) failures.push("Chapter 2 opened before chapter 1's practice was solved");
  await finish("run-time-environment", firstSteps);
  await page.waitForTimeout(50);
  if (await page.locator(".locked-panel").count()) failures.push("Chapter 2 stayed locked after chapter 1 was finished");
  const secondSteps = await stepsOf("memory-model");
  await page.goto(`${base}/topics/pointers/`, { waitUntil: "networkidle" });
  if (!(await page.locator(".locked-panel").count())) failures.push("Chapter 3 opened before chapter 2 was finished");
  else if (!(await page.getByRole("link", { name: "Go to chapter 2" }).count())) failures.push("The locked chapter does not point to chapter 2");
  await finish("memory-model", secondSteps);
  await page.waitForTimeout(50);
  if (await page.locator(".locked-panel").count()) failures.push("Chapter 3 stayed locked after chapter 2 was finished");
  await page.goto(`${base}/topics/pointers/#references`, { waitUntil: "networkidle" });
  const shown = await page.locator("#chapter-part h2").innerText();
  if (shown !== "References") failures.push(`a section link opened "${shown}"`);

  // A long section is read a subsection at a time, under its own name.
  await page.goto(`${base}/topics/memory-model/#the-heap`, { waitUntil: "networkidle" });
  if ((await page.locator("#chapter-part h2").innerText()) !== "The heap") failures.push("A subsection link did not open its page");
  if (!(await page.locator(".part-group").innerText()).startsWith("The memory of a C++ process")) failures.push("A subsection page does not name its section");
  const tallest = await page.evaluate(async () => {
    let most = 0;
    for (const button of document.querySelectorAll("nav.parts button:not(.branch-head)")) {
      button.click();
      await new Promise((done) => setTimeout(done, 30));
      most = Math.max(most, document.getElementById("chapter-part").offsetHeight);
    }
    return most;
  });
  if (tallest > 5000) failures.push(`The memory model has a ${tallest}px section`);

  // A title is several text runs. Directly inside a flex or grid box each run becomes its own item, and the title falls apart.
  const whole = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await openCourse(whole);
  const titles = await whole.newPage();
  for (const url of ["/topics/reactor/", "/glossary/", "/sessions/rule-of-three/"]) {
    await titles.goto(base + url, { waitUntil: "networkidle" });
    if (url.startsWith("/sessions/")) {
      await titles.getByRole("button", { name: "Start step 1" }).click();
      const skip = titles.getByRole("button", { name: "Skip for now" });
      while (await skip.count()) await skip.click();
    }
    const broken = await titles.evaluate(async () => {
      const found = new Set();
      const look = () => {
        for (const { parentElement: box } of document.querySelectorAll("bdi")) {
          const runs = [...box.childNodes].filter((node) => node.nodeName === "BDI" || (node.nodeType === 3 && node.textContent.trim()));
          if (runs.length > 1 && /flex|grid/.test(getComputedStyle(box).display)) found.add(box.textContent.slice(0, 60));
        }
      };
      look();
      for (const button of document.querySelectorAll("nav.parts button:not(.branch-head)")) {
        button.click();
        await new Promise((done) => setTimeout(done, 30));
        look();
      }
      return [...found];
    });
    for (const title of broken) failures.push(`${url}: the title "${title}" is split into pieces`);
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.error(failures.map((line) => `- ${line}`).join("\n"));
  process.exit(1);
}
console.log(`Chapter check passed: ${slugs.length} chapters.`);
