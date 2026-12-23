import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { findBrowser, waitForServer } from "./browser-utils.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SW_PATH = join(ROOT, "dist", "sw.js");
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
        ?.textContent?.includes("DeskWeb 0.13.0 «Beige»") ?? false,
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
let originalServiceWorker;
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
  if (
    !(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
  ) {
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

  // A new service worker revision must offer an explicit update instead of
  // silently swapping the running application.
  originalServiceWorker = readFileSync(SW_PATH, "utf8");
  writeFileSync(
    SW_PATH,
    `${originalServiceWorker}\n// verify-offline: simulated new release\n`,
  );
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration?.update();
  });
  await page.waitForSelector(".pwa-update-banner:not([hidden])", {
    timeout: 15_000,
  });
  await page.locator(".pwa-update-later").click();
  if (await page.locator(".pwa-update-banner").isVisible()) {
    throw new Error("PWA update banner did not close after Later");
  }
  await page.reload({ waitUntil: "load" });
  await passBoot(page);
  await page.waitForSelector(".pwa-update-banner:not([hidden])", {
    timeout: 15_000,
  });
  const reloadNavigation = page.waitForNavigation({ waitUntil: "load" });
  await page.locator(".pwa-update-reload").click();
  await reloadNavigation;
  await passBoot(page);

  await context.setOffline(true);
  await page.reload({ waitUntil: "load" });
  await passBoot(page);

  const scriptCount = await page.evaluate(() => document.scripts.length);
  if (scriptCount === 0) {
    throw new Error("Offline page did not load application scripts");
  }
  if (pageErrors.length > 0) {
    throw new Error(`Page errors: ${pageErrors.join("; ")}`);
  }

  // A failed service worker registration must not block startup: the user
  // gets a visible notice and the shell still boots.
  const failingContext = await browser.newContext();
  try {
    await failingContext.addInitScript(() => {
      try {
        Object.defineProperty(ServiceWorkerContainer.prototype, "register", {
          configurable: true,
          value: () =>
            Promise.reject(new Error("simulated registration failure")),
        });
      } catch {
        // The test fails below if the override did not apply.
      }
    });
    const failingPage = await failingContext.newPage();
    await failingPage.goto(BASE_URL, { waitUntil: "load" });
    await passBoot(failingPage);
    await failingPage.waitForSelector(".system-notice-banner:not([hidden])", {
      timeout: 10_000,
    });
    const notice = await failingPage
      .locator(".system-notice-banner")
      .textContent();
    if (!notice?.includes("Offline mode is unavailable")) {
      throw new Error(
        `Service worker failure notice is missing or unclear: ${notice ?? ""}`,
      );
    }
    console.log(
      "Offline verification: failed service worker registration shows a notice without blocking boot.",
    );
  } finally {
    await failingContext.close();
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
  if (originalServiceWorker !== undefined) {
    writeFileSync(SW_PATH, originalServiceWorker);
  }
  preview.kill();
}
