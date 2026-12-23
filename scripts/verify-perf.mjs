import { spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright-core";
import { findBrowser, waitForServer } from "./browser-utils.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const PORT = Number.parseInt(process.env.DESKWEB_PERF_PORT ?? "4174", 10);
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const VIEWPORT = { width: 1280, height: 800 };
const RUNS = 3;

// Budgets are intentionally generous enough for shared CI runners while still
// catching regressions. The measured 1.0 values are recorded in
// docs/PERFORMANCE.md; tighten them only with fresh measurements.
const BUDGETS = {
  mainJsGzip: 120 * 1024,
  totalJsGzip: 150 * 1024,
  cssGzip: 16 * 1024,
  bootToShellMs: 2500,
  openWindowMs: 500,
};
const PASSED = [];

function pass(label) {
  PASSED.push(label);
  console.log(`PASS ${label}`);
}

function check(condition, label, details = "") {
  if (!condition) {
    throw new Error(`FAIL ${label}${details ? `: ${details}` : ""}`);
  }
  pass(label);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function gzipSize(buffer) {
  return gzipSync(buffer, { level: 9 }).length;
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(2)} kB`;
}

function measureBundle() {
  const html = readFileSync(join(DIST, "index.html"), "utf8");
  const entryMatch = html.match(/<script[^>]+src="([^"]+\.js)"/);
  if (!entryMatch) {
    throw new Error("Could not find the entry script in dist/index.html");
  }
  const entryName = entryMatch[1].replace(/^\/+/, "");
  const entryPath = join(DIST, entryName);
  const assets = readdirSync(join(DIST, "assets"));
  const jsFiles = assets.filter((name) => name.endsWith(".js"));
  const cssFiles = assets.filter((name) => name.endsWith(".css"));
  const totalJs = jsFiles.reduce(
    (sum, name) => sum + gzipSize(readFileSync(join(DIST, "assets", name))),
    0,
  );
  const totalCss = cssFiles.reduce(
    (sum, name) => sum + gzipSize(readFileSync(join(DIST, "assets", name))),
    0,
  );
  const mainBuffer = readFileSync(entryPath);
  return {
    entry: entryName,
    mainJsRaw: mainBuffer.length,
    mainJsGzip: gzipSize(mainBuffer),
    totalJsRaw: jsFiles.reduce(
      (sum, name) => sum + statSync(join(DIST, "assets", name)).size,
      0,
    ),
    totalJsGzip: totalJs,
    totalCssGzip: totalCss,
    jsFiles: jsFiles.length,
    cssFiles: cssFiles.length,
  };
}

function runBuild() {
  const result = spawnSync(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "build"],
    { cwd: ROOT, encoding: "utf8" },
  );
  if (result.status !== 0) {
    throw new Error(`vite build failed:\n${result.stdout}\n${result.stderr}`);
  }
}

const browserPath = findBrowser();
if (!browserPath) {
  console.error(
    "No Chromium/Chrome/Edge browser found. Set CHROME_PATH to run performance verification.",
  );
  process.exit(1);
}

console.log("Building production bundle for measurements...");
runBuild();
const bundle = measureBundle();
console.log(
  `Bundle: entry ${bundle.entry}, main JS ${formatKb(bundle.mainJsRaw)} raw / ${formatKb(bundle.mainJsGzip)} gzip; ` +
    `all JS ${formatKb(bundle.totalJsRaw)} raw / ${formatKb(bundle.totalJsGzip)} gzip; CSS ${formatKb(bundle.totalCssGzip)} gzip.`,
);

check(
  bundle.mainJsGzip <= BUDGETS.mainJsGzip,
  `main JS gzip ${formatKb(bundle.mainJsGzip)} <= ${formatKb(BUDGETS.mainJsGzip)}`,
);
check(
  bundle.totalJsGzip <= BUDGETS.totalJsGzip,
  `total JS gzip ${formatKb(bundle.totalJsGzip)} <= ${formatKb(BUDGETS.totalJsGzip)}`,
);
check(
  bundle.totalCssGzip <= BUDGETS.cssGzip,
  `total CSS gzip ${formatKb(bundle.totalCssGzip)} <= ${formatKb(BUDGETS.cssGzip)}`,
);

const preview = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "preview",
    "--host",
    "127.0.0.1",
    "--port",
    String(PORT),
    "--strictPort",
  ],
  { cwd: ROOT, stdio: "ignore" },
);

let browser;
let page;
try {
  await waitForServer(BASE_URL);
  browser = await chromium.launch({
    executablePath: browserPath,
    headless: true,
    args: ["--no-sandbox"],
  });

  const bootTimes = [];
  for (let run = 0; run < RUNS; run += 1) {
    const context = await browser.newContext({ viewport: VIEWPORT });
    const pageRun = await context.newPage();
    await pageRun.goto(BASE_URL, { waitUntil: "load" });
    await pageRun.waitForFunction(
      () =>
        document.querySelector("#boot-screen")?.textContent?.includes("BIOS") ??
        false,
      undefined,
      { timeout: 10_000 },
    );
    await pageRun.keyboard.press("x");
    await pageRun.waitForFunction(
      () =>
        document
          .querySelector("#boot-screen")
          ?.textContent?.includes("Press ENTER to continue...") ?? false,
      undefined,
      { timeout: 10_000 },
    );
    await pageRun.keyboard.press("Enter");
    await pageRun.waitForFunction(
      () => {
        const host = document.querySelector("#shell-host");
        return host instanceof HTMLElement && !host.hidden;
      },
      undefined,
      { timeout: 10_000 },
    );
    const elapsed = await pageRun.evaluate(() => performance.now());
    bootTimes.push(elapsed);
    await context.close();
  }
  const bootMs = median(bootTimes);
  console.log(
    `Boot → shell: ${bootMs.toFixed(0)} ms (median of runs: ${bootTimes.map((value) => value.toFixed(0)).join(", ")}).`,
  );
  check(
    bootMs <= BUDGETS.bootToShellMs,
    `boot → shell ${bootMs.toFixed(0)} ms <= ${BUDGETS.bootToShellMs} ms`,
  );

  const context = await browser.newContext({ viewport: VIEWPORT });
  page = await context.newPage();
  await page.goto(BASE_URL, { waitUntil: "load" });
  await page.waitForFunction(
    () =>
      document.querySelector("#boot-screen")?.textContent?.includes("BIOS") ??
      false,
    undefined,
    { timeout: 10_000 },
  );
  await page.keyboard.press("x");
  await page.waitForFunction(
    () =>
      document
        .querySelector("#boot-screen")
        ?.textContent?.includes("Press ENTER to continue...") ?? false,
    undefined,
    { timeout: 10_000 },
  );
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () => {
      const host = document.querySelector("#shell-host");
      return host instanceof HTMLElement && !host.hidden;
    },
    undefined,
    { timeout: 10_000 },
  );
  await page.keyboard.type("win");
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () => {
      const wm = document.querySelector("#wm");
      return wm instanceof HTMLElement && !wm.hidden;
    },
    undefined,
    { timeout: 10_000 },
  );

  const apps = [
    { id: "notepad", selector: ".app-notepad" },
    { id: "paint", selector: ".app-paint" },
    { id: "settings", selector: ".app-settings" },
  ];
  const openTimes = {};
  for (const app of apps) {
    const samples = [];
    for (let run = 0; run < RUNS; run += 1) {
      await page.keyboard.press("F1");
      await page.waitForFunction(
        () =>
          document.querySelector("#start-menu")?.hasAttribute("hidden") ===
          false,
        undefined,
        { timeout: 5_000 },
      );
      const elapsed = await page.evaluate(
        async ({ appId, selector }) => {
          const menuItem = document.querySelector(
            `.start-menu-item[data-app-id="${appId}"]`,
          );
          if (!(menuItem instanceof HTMLElement)) {
            throw new Error(`Start menu item for ${appId} is missing`);
          }
          return await new Promise((resolve, reject) => {
            const started = performance.now();
            const timer = setTimeout(() => {
              observer.disconnect();
              reject(new Error(`Opening ${appId} timed out`));
            }, 3_000);
            const observer = new MutationObserver(() => {
              if (document.querySelector(`.wm-window ${selector}`)) {
                clearTimeout(timer);
                observer.disconnect();
                resolve(performance.now() - started);
              }
            });
            observer.observe(document.body, { childList: true, subtree: true });
            menuItem.dispatchEvent(
              new MouseEvent("click", { bubbles: true, cancelable: true }),
            );
          });
        },
        { appId: app.id, selector: app.selector },
      );
      samples.push(elapsed);
      await page.locator(".wm-window-active .wm-btn-close").click();
      await page.waitForFunction(
        (selector) => document.querySelector(`.wm-window ${selector}`) === null,
        app.selector,
        { timeout: 5_000 },
      );
    }
    openTimes[app.id] = median(samples);
    console.log(
      `Open ${app.id}: ${openTimes[app.id].toFixed(0)} ms (median of runs: ${samples.map((value) => value.toFixed(0)).join(", ")}).`,
    );
    check(
      openTimes[app.id] <= BUDGETS.openWindowMs,
      `open ${app.id} ${openTimes[app.id].toFixed(0)} ms <= ${BUDGETS.openWindowMs} ms`,
    );
  }

  console.log(
    `Performance verification passed: ${PASSED.length} checks; budgets ${JSON.stringify(BUDGETS)}.`,
  );
} catch (error) {
  console.error(
    `Performance verification failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  if (page) {
    try {
      const shot = join(tmpdir(), "deskweb-perf-failure.png");
      await page.screenshot({ path: shot });
      console.error(`Failure screenshot: ${shot}`);
    } catch {
      // Best-effort diagnostics.
    }
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  preview.kill();
}
