import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { findBrowser, waitForServer } from "./browser-utils.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number.parseInt(process.env.DESKWEB_VERIFY_PORT ?? "4173", 10);
const BASE_URL = `http://127.0.0.1:${PORT}/`;

async function passBoot(page) {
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
  await page.locator(".terminal-input").click();
  await page.keyboard.type("ver");
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () =>
      document
        .querySelector(".terminal-output")
        ?.textContent?.includes("DeskWeb 0.8.0 «Beige»") ?? false,
    undefined,
    { timeout: 5_000 },
  );
}

const browserPath = findBrowser();
if (!browserPath) {
  console.error(
    "No Chromium/Chrome/Edge browser found. Set CHROME_PATH to run offline verification.",
  );
  process.exit(1);
}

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
try {
  await waitForServer(BASE_URL);
  browser = await chromium.launch({
    executablePath: browserPath,
    headless: true,
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  await page.goto(BASE_URL, { waitUntil: "load" });
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(
      () => Boolean(navigator.serviceWorker.controller),
      undefined,
      { timeout: 10_000 },
    );
  }

  const manifest = await page.evaluate(async () => {
    const response = await fetch("/manifest.webmanifest");
    return response.json();
  });
  if (manifest.name !== "DeskWeb" || manifest.theme_color !== "#C3B091") {
    throw new Error("Unexpected web app manifest");
  }

  await passBoot(page);

  await context.setOffline(true);
  await page.reload({ waitUntil: "load" });
  await passBoot(page);

  const scriptCount = await page.evaluate(
    () => document.scripts.length,
  );
  if (scriptCount === 0) {
    throw new Error("Offline page did not load application scripts");
  }
  if (pageErrors.length > 0) {
    throw new Error(`Page errors: ${pageErrors.join("; ")}`);
  }

  console.log(
    `Offline verification passed: ${BASE_URL} reloaded with service-worker cache and started the shell.`,
  );
} catch (error) {
  console.error(
    `Offline verification failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
  preview.kill();
}
