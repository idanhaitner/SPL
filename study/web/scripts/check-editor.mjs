// Browser check for the help while coding: the function finder and the autocomplete, in every language. Run after `npm run build`.
// Pass a folder to also save a screenshot of each: node scripts/check-editor.mjs shots
import path from "node:path";
import { chromium } from "playwright";
import { openCourse, startServer } from "./serve-out.mjs";

const { server, base } = await startServer();
const browser = await chromium.launch();
const failures = [];
const fail = (message) => failures.push(message);
const shots = process.argv[2];

const CASES = [
  { step: "pointers/?step=ex-swap-values", label: "C++", query: "length of a string", finds: "std::string::size", code: "void f(std::string text) { text.", owner: "string" },
  { step: "networking/?step=ex-java-host-port", label: "Java", query: "split a string", finds: "String.split", code: "void f(String text) { text.", owner: "String" },
  { step: "persistence/?step=ex-py-courses-dao", label: "Python", query: "read one row", finds: "cursor.fetchone", code: "conn.", owner: "conn" },
  { step: "persistence/?step=ex-sql-left-join", label: "Python", query: "join two tables", finds: "JOIN", code: 'conn.execute("LEF', option: "LEFT JOIN" },
  { step: "networking/?step=ex-java-host-port", label: "Java", query: "parseInt", finds: "Integer.parseInt", code: "void f(String text) { text.", owner: "String", width: 390 },
];

try {
  for (const [i, { step, label, query, finds, code, owner, option, width = 1280 }] of CASES.entries()) {
    const where = `${step} at ${width}`;
    const context = await browser.newContext({ viewport: { width, height: 800 } });
    await openCourse(context);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${base}/sessions/${step}`, { waitUntil: "networkidle" });
    if (width < 700) await page.getByRole("tab", { name: "Code" }).click();

    await page.getByRole("button", { name: `Find a ${label} function` }).click();
    await page.getByRole("searchbox", { name: "What do you need to do?" }).fill(query);
    const names = await page.locator(".finder-name").allInnerTexts();
    if (names[0] !== finds) fail(`${where}: the finder puts ${names[0]} first, not ${finds}`);
    if (shots) await page.screenshot({ path: path.join(shots, `finder-${i}.png`) });
    await page.keyboard.press("Escape");
    if (await page.locator(".finder-panel").count()) fail(`${where}: Esc did not close the finder`);

    await page.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(code);
    await page.locator(".cm-tooltip-autocomplete li").first().waitFor({ timeout: 3000 }).catch(() => fail(`${where}: no autocomplete`));
    if (width >= 700) await page.locator(".cm-completionInfo code").waitFor({ timeout: 3000 }).catch(() => fail(`${where}: the autocomplete does not explain its suggestion`));
    const first = page.locator(".cm-tooltip-autocomplete li").first();
    const seen = await first.locator(owner ? ".cm-completionDetail" : ".cm-completionLabel").innerText({ timeout: 1000 }).catch(() => "nothing");
    if (seen !== (owner ?? option)) fail(`${where}: the first suggestion shows ${seen}, not ${owner ?? option}`);
    if ((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) > 0) fail(`${where}: the page overflows`);
    if (shots) await page.screenshot({ path: path.join(shots, `complete-${i}.png`) });
    if (errors.length) fail(`${where}: ${errors[0].slice(0, 160)}`);
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.error(failures.map((line) => `- ${line}`).join("\n"));
  process.exit(1);
}
console.log("Editor check passed.");
