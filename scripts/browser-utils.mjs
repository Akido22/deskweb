import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, firefox } from "playwright-core";

/** Supported browser engines for the verification scripts. */
export const BROWSER_ENGINES = ["chromium", "firefox"];

export function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Engine selected with DESKWEB_BROWSER (`chromium` by default or `firefox`).
 * `chrome`/`edge` are accepted as aliases for chromium.
 */
export function getBrowserEngine() {
  const raw = (process.env.DESKWEB_BROWSER ?? "chromium").trim().toLowerCase();
  if (["chromium", "chrome", "edge", "msedge"].includes(raw)) {
    return "chromium";
  }
  if (["firefox", "ff"].includes(raw)) {
    return "firefox";
  }
  throw new Error(
    `Unsupported DESKWEB_BROWSER="${raw}". Use one of: ${BROWSER_ENGINES.join(", ")}.`,
  );
}

function playwrightCacheDir() {
  return (
    process.env.PLAYWRIGHT_BROWSERS_PATH ??
    join(
      homedir(),
      process.platform === "win32"
        ? "AppData/Local/ms-playwright"
        : process.platform === "darwin"
          ? "Library/Caches/ms-playwright"
          : ".cache/ms-playwright",
    )
  );
}

function findInPlaywrightCache(prefix, relativePaths) {
  const cacheDir = playwrightCacheDir();
  if (!existsSync(cacheDir)) {
    return null;
  }
  const dirs = readdirSync(cacheDir)
    .filter((name) => new RegExp(`^${prefix}-\\d+$`).test(name))
    .sort()
    .reverse();
  for (const dir of dirs) {
    for (const relativePath of relativePaths) {
      const candidate = join(cacheDir, dir, relativePath);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function findChromium() {
  const explicit =
    process.env.CHROME_PATH ?? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (explicit && existsSync(explicit)) {
    return explicit;
  }

  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
    "/snap/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  try {
    const bundled = chromium.executablePath();
    if (bundled && existsSync(bundled)) {
      return bundled;
    }
  } catch {
    // No bundled browser; continue to the cache scan.
  }

  const relativePaths =
    process.platform === "win32"
      ? ["chrome-win64/chrome.exe", "chrome-win/chrome.exe"]
      : process.platform === "darwin"
        ? [
            "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
            "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium",
          ]
        : ["chrome-linux64/chrome", "chrome-linux/chrome"];
  return findInPlaywrightCache("chromium", relativePaths);
}

function findFirefox() {
  const explicit =
    process.env.FIREFOX_PATH ?? process.env.PLAYWRIGHT_FIREFOX_EXECUTABLE_PATH;
  if (explicit && existsSync(explicit)) {
    return explicit;
  }

  const candidates = [
    "C:\\Program Files\\Mozilla Firefox\\firefox.exe",
    "C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe",
    "/usr/bin/firefox",
    "/usr/bin/firefox-esr",
    "/snap/bin/firefox",
    "/Applications/Firefox.app/Contents/MacOS/firefox",
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  try {
    const bundled = firefox.executablePath();
    if (bundled && existsSync(bundled)) {
      return bundled;
    }
  } catch {
    // No bundled browser; continue to the cache scan.
  }

  const relativePaths =
    process.platform === "win32"
      ? ["firefox/firefox.exe"]
      : process.platform === "darwin"
        ? [
            "firefox/Nightly.app/Contents/MacOS/firefox",
            "firefox/Firefox.app/Contents/MacOS/firefox",
          ]
        : ["firefox/firefox"];
  return findInPlaywrightCache("firefox", relativePaths);
}

/** Find an executable for the selected (or given) engine. */
export function findBrowser(engine = getBrowserEngine()) {
  if (engine === "firefox") {
    return findFirefox();
  }
  if (engine === "chromium") {
    return findChromium();
  }
  throw new Error(`Unsupported browser engine "${engine}".`);
}

/**
 * Launch headless Chromium or Firefox for a verification script.
 * Returns the Playwright Browser plus the engine and executable path so a
 * script can adapt engine-specific options (e.g. Chromium-only permissions).
 */
export async function launchBrowser(engine = getBrowserEngine()) {
  const executablePath = findBrowser(engine);
  if (!executablePath) {
    throw new Error(
      `No ${engine} browser found. Set ${
        engine === "firefox" ? "FIREFOX_PATH" : "CHROME_PATH"
      } or install Playwright browsers (DESKWEB_BROWSER=${engine}).`,
    );
  }
  const launcher = engine === "firefox" ? firefox : chromium;
  const args = engine === "chromium" ? ["--no-sandbox"] : [];
  const browser = await launcher.launch({
    executablePath,
    headless: true,
    args,
  });
  return { browser, engine, executablePath };
}

export async function waitForServer(url, timeoutMs = 15_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch {
      // Server is still starting.
    }
    await sleep(150);
  }
  throw new Error(`Server did not start at ${url}`);
}
