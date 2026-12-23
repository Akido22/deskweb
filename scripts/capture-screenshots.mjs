import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { findBrowser, sleep, waitForServer } from "./browser-utils.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "docs", "screenshots");
const PORT = Number.parseInt(process.env.DESKWEB_SCREENSHOT_PORT ?? "5188", 10);
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const browserPath = findBrowser();

if (!browserPath) {
  console.error(
    "No Chromium/Chrome/Edge browser found. Set CHROME_PATH to capture screenshots.",
  );
  process.exit(1);
}

await mkdir(OUT, { recursive: true });
const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "--host",
    "127.0.0.1",
    "--port",
    String(PORT),
    "--strictPort",
  ],
  { cwd: ROOT, stdio: "ignore" },
);

let browser;
try {
  await waitForServer(BASE_URL);
  browser = await chromium.launch({
    executablePath: browserPath,
    headless: true,
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const shellInput = page.locator("#shell-host .terminal-input");
  const shellOutput = page.locator("#shell-host .terminal-output");

  await page.goto(BASE_URL, { waitUntil: "load" });
  await page.waitForFunction(
    () =>
      document
        .querySelector("#boot-screen")
        ?.textContent?.includes("Press ENTER to continue...") ?? false,
    undefined,
    { timeout: 15_000 },
  );
  await page.screenshot({ path: join(OUT, "boot.png") });

  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () => {
      const host = document.querySelector("#shell-host");
      return host instanceof HTMLElement && !host.hidden;
    },
    undefined,
    { timeout: 10_000 },
  );
  await shellInput.click();
  await shellInput.fill("ver");
  await page.keyboard.press("Enter");
  await shellOutput.getByText("DeskWeb 0.13.0").waitFor();
  await shellInput.fill("dir");
  await page.keyboard.press("Enter");
  await shellOutput.getByText("AUTOEXEC.BAT").waitFor();
  await sleep(150);
  await page.screenshot({ path: join(OUT, "shell.png") });

  await shellInput.fill("win");
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () => {
      const wm = document.querySelector("#wm");
      return wm instanceof HTMLElement && !wm.hidden;
    },
    undefined,
    { timeout: 10_000 },
  );
  await page.locator(".taskbar-start").click();
  await page.locator(".start-menu").waitFor();
  await sleep(200);
  await page.screenshot({ path: join(OUT, "desktop.png") });

  console.log(`Screenshots saved to ${OUT}`);
} finally {
  await browser?.close();
  server.kill();
}
