import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  getBrowserEngine,
  launchBrowser,
  sleep,
  waitForServer,
} from "./browser-utils.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number.parseInt(process.env.DESKWEB_ACCEPTANCE_PORT ?? "5175", 10);
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const VIEWPORT = { width: 1280, height: 800 };
const WORK_AREA = { width: VIEWPORT.width, height: VIEWPORT.height - 32 };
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

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const engine = getBrowserEngine();

const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "--host",
    "127.0.0.1",
    "--port",
    String(PORT),
    "--strictPort",
    "--bypass-lock",
  ],
  { cwd: ROOT, stdio: "ignore" },
);

let browser;
let page;
try {
  await waitForServer(BASE_URL);
  const launched = await launchBrowser(engine);
  browser = launched.browser;
  console.log(
    `Acceptance verification: ${launched.engine} (${launched.executablePath})`,
  );
  const context = await browser.newContext({
    viewport: VIEWPORT,
    ...(engine === "chromium"
      ? { permissions: ["clipboard-read", "clipboard-write"] }
      : {}),
  });
  page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(`console: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => {
    consoleErrors.push(`pageerror: ${error.message}`);
  });

  const shellInput = page.locator("#shell-host .terminal-input");
  const shellOutput = page.locator("#shell-host .terminal-output");
  let markerSequence = 0;

  const windowByTitle = (title) => {
    const pattern = new RegExp(`^${escapeRegExp(title)}$`);
    return page.locator(".wm-window").filter({
      has: page.locator(".wm-title", { hasText: pattern }),
    });
  };

  const waitForShell = async () => {
    await page.waitForFunction(() => {
      const host = document.querySelector("#shell-host");
      return host instanceof HTMLElement && !host.hidden;
    });
  };

  const skipBootToShell = async () => {
    await page.waitForFunction(
      () =>
        document
          .querySelector("#boot-screen")
          ?.textContent?.includes("ULS 0.5.3") ?? false,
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
    await waitForShell();
    await page.waitForFunction(() => {
      const wm = document.querySelector("#wm");
      return wm instanceof HTMLElement && wm.hidden;
    });
  };

  const skipBootToGui = async () => {
    await page.waitForFunction(
      () =>
        document
          .querySelector("#boot-screen")
          ?.textContent?.includes("ULS 0.5.3") ?? false,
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
    await page.waitForFunction(() => {
      const wm = document.querySelector("#wm");
      const host = document.querySelector("#shell-host");
      return (
        wm instanceof HTMLElement &&
        !wm.hidden &&
        host instanceof HTMLElement &&
        host.hidden
      );
    });
  };

  const waitForMarker = async (marker, count) => {
    await page.waitForFunction(
      ({ marker: lookup, count: expected }) => {
        const text =
          document.querySelector("#shell-host .terminal-output")?.textContent ??
          "";
        return text.split(lookup).length - 1 >= expected;
      },
      { marker, count },
      { timeout: 8_000 },
    );
  };

  const runShellCommand = async (command, expected) => {
    const marker = `__ACCEPT_${++markerSequence}__`;
    await shellInput.click();
    await shellInput.fill(`${command}; echo ${marker}`);
    await page.keyboard.press("Enter");
    await waitForMarker(marker, 2);
    const output = (await shellOutput.textContent()) ?? "";
    if (expected !== undefined && !output.includes(expected)) {
      throw new Error(
        `Expected "${expected}" after "${command}"\n--- tail ---\n${output.slice(-1200)}`,
      );
    }
    pass(`shell command: ${command.split(";")[0]}`);
  };

  const openViaStart = async (appId) => {
    await page.locator(".taskbar-start").click();
    await page.locator(`.start-menu-item[data-app-id="${appId}"]`).click();
    await sleep(80);
  };

  const closeAllWindows = async () => {
    while ((await page.locator(".wm-window").count()) > 0) {
      const active = page.locator(".wm-window-active").first();
      if ((await active.count()) > 0) {
        await active.locator(".wm-btn-close").click();
      } else {
        await page
          .locator(".wm-window .wm-btn-close")
          .last()
          .evaluate((element) => element.click());
      }
      await sleep(30);
    }
  };

  await page.goto(BASE_URL, { waitUntil: "load" });
  check((await page.title()) === "DeskWeb 1.5.0 «Amber»", "browser tab title");
  await page.waitForSelector("#boot-screen");
  await page.waitForFunction(
    () =>
      document
        .querySelector("#boot-screen")
        ?.textContent?.includes("░▀▀▀░▀▀▀░▀▀▀") ?? false,
    undefined,
    { timeout: 10_000 },
  );
  pass("BIOS logo uses the clean three-line ULS artwork");
  const bootScreenText =
    (await page.locator("#boot-screen").textContent()) ?? "";
  check(
    bootScreenText.includes("ULS 0.5.3"),
    "ULS 0.5.3 BIOS title shown in POST",
  );
  check(
    bootScreenText.includes("BIOS Version : 0.5.3"),
    "BIOS 0.5.3 version line shown in POST",
  );
  check(
    /Main Processor : Web CPU @ 60 Hz \(logical cores: (unavailable|\d+)\)/.test(
      bootScreenText,
    ) &&
      /Memory Test : 640K OK \(system RAM: (unavailable|\d+(?:\.\d+)? GB approx\.)\)/.test(
        bootScreenText,
      ),
    "POST shows CPU and system RAM hints",
  );
  await skipBootToShell();
  check(
    await page.evaluate(
      () =>
        document.activeElement instanceof HTMLElement &&
        document.activeElement.matches("#shell-host .terminal-input"),
    ),
    "fullscreen shell input focused after boot",
  );

  await runShellCommand("help", "shell commands:");
  await runShellCommand("ver", "DeskWeb 1.5.0 «Amber»");
  await runShellCommand("about", "README.TXT");
  await runShellCommand("dir", "Directory of C:\\");

  await shellInput.click();
  await shellInput.fill("cls");
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () =>
      (document.querySelector("#shell-host .terminal-output")?.textContent ??
        "") === "",
  );
  pass("shell command: cls");

  await runShellCommand("mkdir ACCEPT");
  await runShellCommand("dir", "ACCEPT");
  await runShellCommand("cd ACCEPT");
  await page.waitForFunction(
    () =>
      document.querySelector("#shell-host .terminal-prompt")?.textContent ===
      "C:\\ACCEPT> ",
  );
  pass("shell command: cd changes cwd");
  await runShellCommand("cd ..");
  await page.waitForFunction(
    () =>
      document.querySelector("#shell-host .terminal-prompt")?.textContent ===
      "C:\\> ",
  );
  pass("shell command: cd .. returns to root");
  await runShellCommand("cd ..", "Cannot go above root");
  await runShellCommand("echo hello > a.txt");
  await runShellCommand("type a.txt", "hello");
  await runShellCommand("copy a.txt b.txt");
  await runShellCommand("type b.txt", "hello");
  await runShellCommand("move b.txt c.txt");
  await runShellCommand("del a.txt");
  await runShellCommand("type a.txt", "File not found");
  await runShellCommand(
    "run notepad",
    "Application can only run in GUI mode. Type 'win' first.",
  );
  await runShellCommand("run unknown", "Unknown application: unknown");
  await runShellCommand("echo snapshot > keep.txt");
  await runShellCommand("exportfs snapshot.json", "VFS exported");
  await runShellCommand("del keep.txt");
  await runShellCommand("importfs snapshot.json", "VFS imported");
  await runShellCommand("type keep.txt", "snapshot");
  await runShellCommand("echo persisted > persist.txt");
  await runShellCommand("date", "Current date is");
  await runShellCommand("time", "Current time is");
  await runShellCommand("tree C:\\DESKWEB", "README.TXT");
  await runShellCommand("find README C:\\DESKWEB", "README.TXT");
  await runShellCommand("echo rename > ren-src.txt");
  await runShellCommand("ren ren-src.txt ren-dst.txt");
  await runShellCommand("type ren-dst.txt", "rename");
  await runShellCommand("del ren-dst.txt");
  await runShellCommand(
    "type C:\\DESKWEB\\DOCS\\README.TXT | more",
    "Welcome to DeskWeb",
  );
  await runShellCommand("dir | more", "Directory of C:\\");
  await runShellCommand("find README C:\\DESKWEB | more", "README.TXT");
  await runShellCommand("set SHELLVAR=hello");
  await runShellCommand("echo %SHELLVAR%", "hello");
  await runShellCommand("echo percent 100%", "100%");
  await runShellCommand("set SHELLVAR=");
  await runShellCommand("echo after [%SHELLVAR%]", "[%SHELLVAR%]");
  await runShellCommand("alias hi=echo alias-ok");
  await runShellCommand("hi", "alias-ok");
  await runShellCommand("alias", "hi=echo alias-ok");
  await runShellCommand("unalias hi");
  await runShellCommand("history SHELLVAR", "set SHELLVAR=hello");
  await runShellCommand("echo first && echo second", "second");
  await shellInput.click();
  await shellInput.fill("cls");
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () =>
      (document.querySelector("#shell-host .terminal-output")?.textContent ??
        "") === "",
  );
  await runShellCommand(
    "type missing.txt && tree C:\\DESKWEB",
    "File not found",
  );
  check(
    !((await shellOutput.textContent()) ?? "").includes("Directory tree for"),
    "&& skips the next command after a failure",
  );

  const clipboardMarker = "__ACCEPT_CLIPBOARD__";
  await page.evaluate(
    (text) => navigator.clipboard.writeText(text),
    `echo ${clipboardMarker}`,
  );
  await shellInput.click();
  await shellInput.fill("");
  await page.keyboard.press("Control+Shift+V");
  await page.waitForFunction(
    (expected) =>
      document.querySelector("#shell-host .terminal-input")?.value === expected,
    `echo ${clipboardMarker}`,
    { timeout: 5_000 },
  );
  pass("Ctrl+Shift+V pastes clipboard text into the shell input");
  await page.keyboard.press("Enter");
  await waitForMarker(clipboardMarker, 2);
  pass("Ctrl+Shift+V pasted command runs");

  await shellInput.fill("win");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => {
    const wm = document.querySelector("#wm");
    const host = document.querySelector("#shell-host");
    return (
      wm instanceof HTMLElement &&
      !wm.hidden &&
      host instanceof HTMLElement &&
      host.hidden
    );
  });
  pass("shell command: win switches to GUI");

  const desktopBackground = await page
    .locator(".wm-desktop")
    .evaluate((element) => getComputedStyle(element).backgroundColor);
  check(desktopBackground === "rgb(195, 176, 145)", "beige desktop background");
  check((await page.locator(".wm-taskbar").count()) === 1, "taskbar rendered");
  await page.locator(".taskbar-start").click();
  check(
    await page.locator(".start-menu").isVisible(),
    "Start menu opens from taskbar",
  );
  await page.keyboard.press("Escape");
  check(
    await page.locator(".start-menu").isHidden(),
    "Start menu closes on Escape",
  );

  // --- Accessibility: keyboard navigation, roles and labels ---
  await page.locator('.desktop-icon[data-app-id="notepad"]').focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".wm-title")].some(
      (element) => element.textContent === "Notepad",
    ),
  );
  const keyboardWindow = windowByTitle("Notepad");
  check(
    await keyboardWindow.isVisible(),
    "desktop icon opens an app with Enter",
  );
  check(
    (await keyboardWindow.getAttribute("role")) === "dialog" &&
      (await keyboardWindow.getAttribute("aria-modal")) === "false" &&
      (await keyboardWindow.getAttribute("aria-label")) === "Notepad",
    "windows expose dialog semantics with an accessible name",
  );
  check(
    (await keyboardWindow
      .locator(".wm-btn-close")
      .getAttribute("aria-label")) === "Close" &&
      (await keyboardWindow
        .locator(".wm-btn-min")
        .getAttribute("aria-label")) === "Minimize",
    "window controls have accessible names",
  );
  await keyboardWindow.locator(".wm-btn-close").click();

  await page.keyboard.press("F1");
  await page.waitForFunction(
    () =>
      document.activeElement instanceof HTMLElement &&
      document.activeElement.matches('.start-menu-item[data-app-id="notepad"]'),
  );
  check(
    (await page.locator(".start-menu").getAttribute("role")) === "dialog" &&
      (await page.locator(".start-menu-list").getAttribute("role")) ===
        "menu" &&
      (await page.locator(".taskbar-start").getAttribute("aria-expanded")) ===
        "true",
    "Start menu exposes menu semantics and expanded state",
  );
  await page.keyboard.press("ArrowDown");
  check(
    await page.evaluate(
      () =>
        document.activeElement instanceof HTMLElement &&
        document.activeElement.matches('.start-menu-item[data-app-id="calc"]'),
    ),
    "Start menu arrow keys move focus between items",
  );
  check(
    await page.evaluate(() => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement)) {
        return false;
      }
      const style = getComputedStyle(active);
      return (
        active.matches(":focus-visible") &&
        style.outlineStyle !== "none" &&
        Number.parseFloat(style.outlineWidth) > 0
      );
    }),
    "focused Start menu items show a visible focus ring",
  );
  await page.keyboard.press("Enter");
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".wm-title")].some(
      (element) => element.textContent === "Calculator",
    ),
  );
  check(
    await windowByTitle("Calculator").isVisible(),
    "Enter opens the focused Start menu item",
  );

  await page.keyboard.press("F1");
  await page.waitForFunction(
    () =>
      document.activeElement instanceof HTMLElement &&
      document.activeElement.matches(".start-menu-item"),
  );
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () =>
      document.activeElement instanceof HTMLElement &&
      document.activeElement.matches(".taskbar-start"),
  );
  check(
    (await page.locator(".start-menu").isHidden()) &&
      (await page.locator(".taskbar-start").getAttribute("aria-expanded")) ===
        "false",
    "Escape closes the Start menu and restores focus to Start",
  );

  const taskbarButton = page.locator(".taskbar-window-button").first();
  check(
    (await taskbarButton.getAttribute("aria-label")) !== null &&
      (await taskbarButton.getAttribute("aria-pressed")) === "true",
    "taskbar window buttons expose a name and pressed state",
  );
  await taskbarButton.focus();
  await page.keyboard.press("Space");
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".wm-window")].some(
      (element) =>
        element instanceof HTMLElement &&
        element.hidden &&
        element.querySelector(".wm-title")?.textContent === "Calculator",
    ),
  );
  await page.keyboard.press("Enter");
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".wm-window")].some(
      (element) =>
        element instanceof HTMLElement &&
        !element.hidden &&
        element.querySelector(".wm-title")?.textContent === "Calculator",
    ),
  );
  check(
    (await windowByTitle("Calculator").isVisible()) &&
      (await taskbarButton.getAttribute("aria-pressed")) === "true",
    "taskbar window buttons minimize and restore with Space and Enter",
  );
  await windowByTitle("Calculator").locator(".wm-btn-close").click();

  // --- PWA install prompt (simulated, since headless has no install UI) ---
  await page.evaluate(() => {
    const installWindow = window;
    installWindow.__deskwebInstallPromptCalls = 0;
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.defineProperties(event, {
      prompt: {
        value: () => {
          installWindow.__deskwebInstallPromptCalls += 1;
          return Promise.resolve();
        },
      },
      userChoice: {
        value: Promise.resolve({ outcome: "accepted", platform: "web" }),
      },
      platforms: { value: ["web"] },
    });
    window.dispatchEvent(event);
  });
  await openViaStart("settings");
  const installButton = page.locator(".settings-install-button");
  check(
    !(await installButton.isDisabled()) &&
      (
        (await page.locator(".settings-install-status").textContent()) ?? ""
      ).includes("Install DeskWeb as a standalone"),
    "Settings enables Install after beforeinstallprompt",
  );
  await installButton.click();
  await page.waitForFunction(
    () =>
      window.__deskwebInstallPromptCalls === 1 &&
      (
        document.querySelector(".settings-install-status")?.textContent ?? ""
      ).includes("Installation accepted"),
  );
  check(
    await installButton.isDisabled(),
    "Install consumes the browser prompt and then becomes unavailable",
  );
  await windowByTitle("Settings").locator(".wm-btn-close").click();

  const appIds = [
    "notepad",
    "calc",
    "fm",
    "terminal",
    "paint",
    "about",
    "settings",
    "taskmgr",
    "clock",
    "recycle",
    "media",
  ];
  for (const appId of appIds) {
    await openViaStart(appId);
  }
  const windowTitles = await page.locator(".wm-title").allTextContents();
  check(
    [
      "Notepad",
      "Calculator",
      "File Manager",
      "Terminal",
      "Paint",
      "About",
      "Settings",
      "Task Manager",
      "Clock",
      "Recycle Bin",
      "Media Viewer",
    ].every((title) => windowTitles.includes(title)),
    "all listed application windows open",
    windowTitles.join(", "),
  );
  await closeAllWindows();
  check(
    (await page.locator(".wm-window").count()) === 0 &&
      (await page.locator(".taskbar-window-button").count()) === 0,
    "all windows close and taskbar buttons disappear",
  );

  // --- System apps: Task Manager and Clock / Calendar ---
  await openViaStart("notepad");
  await openViaStart("taskmgr");
  const taskManagerWindow = windowByTitle("Task Manager");
  await taskManagerWindow
    .locator('.taskmgr-row[data-app-id="notepad"]')
    .waitFor({ timeout: 5_000 });
  const taskManagerRows = await taskManagerWindow
    .locator(".taskmgr-row")
    .count();
  check(
    taskManagerRows >= 2 &&
      (await taskManagerWindow.locator(".taskmgr-state").count()) ===
        taskManagerRows,
    "Task Manager lists open windows with states",
    String(taskManagerRows),
  );
  await taskManagerWindow
    .locator('.taskmgr-row[data-app-id="notepad"]')
    .click();
  await taskManagerWindow.locator(".taskmgr-end").click();
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll(".wm-window .wm-title")].some(
        (element) => element.textContent === "Notepad",
      ),
    undefined,
    { timeout: 5_000 },
  );
  check(
    (await windowByTitle("Notepad").count()) === 0,
    "Task Manager End Task closes the selected window",
  );
  check(
    (await taskManagerWindow.count()) === 1,
    "Task Manager stays open after ending another task",
  );
  await closeAllWindows();

  await openViaStart("clock");
  const clockWindow = windowByTitle("Clock");
  const clockTime =
    (await clockWindow.locator(".clock-time").textContent()) ?? "";
  check(
    /^\d{2}:\d{2}:\d{2}( [AP]M)?$/.test(clockTime),
    "Clock shows a live time with seconds",
    clockTime,
  );
  const clockToday = clockWindow.locator(".clock-day-today");
  check(
    (await clockToday.count()) === 1 &&
      /^\d{1,2}$/.test((await clockToday.textContent()) ?? ""),
    "Clock highlights today's date",
  );
  const clockMonthBefore =
    (await clockWindow.locator(".clock-month").textContent()) ?? "";
  await clockWindow.locator(".clock-next").click();
  const clockMonthAfter =
    (await clockWindow.locator(".clock-month").textContent()) ?? "";
  check(
    clockMonthAfter !== clockMonthBefore,
    "Clock Next month changes the calendar",
    `${clockMonthBefore} -> ${clockMonthAfter}`,
  );
  await clockWindow.locator(".clock-today").click();
  check(
    ((await clockWindow.locator(".clock-month").textContent()) ?? "") ===
      clockMonthBefore,
    "Clock Today returns to the current month",
  );
  await closeAllWindows();

  // --- WM UX: browser-safe shortcuts, snapping, context menus, minimize-all, toasts ---
  const activeWindowTitle = async () => {
    const active = page.locator(".wm-window-active").first();
    if ((await active.count()) === 0) {
      return null;
    }
    return (await active.locator(".wm-title").textContent()) ?? null;
  };
  const toastTexts = async () => page.locator(".wm-toast").allTextContents();
  const openTaskbarMenu = async () => {
    await page
      .locator(".taskbar-windows")
      .click({ button: "right", position: { x: 4, y: 4 } });
  };
  const contextMenuLabels = async () =>
    page.locator(".context-menu-item").allTextContents();

  await openViaStart("notepad");
  await openViaStart("calc");
  await openViaStart("fm");
  check(
    (await activeWindowTitle()) === "File Manager",
    "last opened window is active",
  );

  await page.keyboard.press("F1");
  check(
    await page.locator(".start-menu").isVisible(),
    "F1 opens the Start menu",
  );
  await page.keyboard.press("Escape");
  check(
    await page.locator(".start-menu").isHidden(),
    "Escape closes the Start menu",
  );
  await page.keyboard.press("F1");
  await page.keyboard.press("F1");
  check(
    await page.locator(".start-menu").isHidden(),
    "F1 closes the Start menu again",
  );

  await page.keyboard.down("Alt");
  await page.keyboard.press("q");
  check(
    (await activeWindowTitle()) === "Calculator",
    "Alt+Q focuses the next visible window",
  );
  check(
    await page.locator(".window-switcher").isVisible(),
    "window switcher overlay appears while cycling",
  );
  await page.keyboard.press("q");
  check(
    (await activeWindowTitle()) === "Notepad",
    "Alt+Q keeps cycling through visible windows",
  );
  await page.keyboard.press("q");
  check(
    (await activeWindowTitle()) === "File Manager",
    "Alt+Q wraps around to the first window",
  );
  await page.keyboard.up("Alt");
  check(
    await page.locator(".window-switcher").isHidden(),
    "window switcher hides when Alt is released",
  );

  await page.keyboard.down("Shift");
  await page.keyboard.down("Alt");
  await page.keyboard.press("q");
  check(
    (await activeWindowTitle()) === "Calculator",
    "Shift+Alt+Q cycles windows backwards",
  );
  await page.keyboard.up("Alt");
  await page.keyboard.up("Shift");

  await page.keyboard.down("Alt");
  await page.keyboard.press("q");
  check(
    await page.locator(".window-switcher").isVisible(),
    "window switcher opens again",
  );
  await page.keyboard.press("Escape");
  check(
    await page.locator(".window-switcher").isHidden(),
    "Escape closes the window switcher",
  );
  await page.keyboard.up("Alt");

  await page.keyboard.press("Alt+w");
  check(
    (await activeWindowTitle()) === "Calculator" &&
      (await windowByTitle("File Manager").count()) === 0,
    "Alt+W closes the active window and focuses the next one",
  );

  const snapWindow = windowByTitle("Calculator");
  const snapWindowId = await snapWindow.getAttribute("data-window-id");
  const snapTitlebar = snapWindow.locator(".wm-titlebar");
  let titlebarBox = await snapTitlebar.boundingBox();
  if (!titlebarBox) {
    throw new Error("Calculator titlebar is not visible");
  }
  await page.mouse.move(
    titlebarBox.x + titlebarBox.width / 2,
    titlebarBox.y + titlebarBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(4, 300, { steps: 8 });
  check(
    await page.locator(".wm-snap-preview").isVisible(),
    "dragging to the left edge shows a snap preview",
  );
  check(
    (await page.locator(".wm-snap-preview").getAttribute("data-side")) ===
      "left",
    "snap preview marks the left half",
  );
  await page.mouse.up();
  const leftSnapBox = await snapWindow.boundingBox();
  check(
    leftSnapBox !== null &&
      Math.abs(leftSnapBox.x) <= 1 &&
      Math.abs(leftSnapBox.y) <= 1 &&
      Math.abs(leftSnapBox.width - WORK_AREA.width / 2) <= 1 &&
      Math.abs(leftSnapBox.height - WORK_AREA.height) <= 1,
    "left snap fills the left half of the work area",
    JSON.stringify(leftSnapBox),
  );
  check(
    await snapWindow.evaluate(
      (element) => !element.classList.contains("wm-window-maximized"),
    ),
    "half-snapped window stays a normal window",
  );
  check(
    (await toastTexts()).some((text) => text.includes("Window snapped")),
    "snapping shows a toast notification",
  );
  await page.waitForFunction(
    () => document.querySelectorAll(".wm-toast").length === 0,
    undefined,
    { timeout: 5_000 },
  );
  pass("toasts auto-hide after a timeout");

  titlebarBox = await snapTitlebar.boundingBox();
  if (!titlebarBox) {
    throw new Error("Calculator titlebar is not visible after the left snap");
  }
  await page.mouse.move(
    titlebarBox.x + titlebarBox.width / 2,
    titlebarBox.y + titlebarBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(VIEWPORT.width - 4, 300, { steps: 8 });
  check(
    (await page.locator(".wm-snap-preview").getAttribute("data-side")) ===
      "right",
    "snap preview marks the right half",
  );
  await page.mouse.up();
  const rightSnapBox = await snapWindow.boundingBox();
  check(
    rightSnapBox !== null &&
      Math.abs(rightSnapBox.x - WORK_AREA.width / 2) <= 1 &&
      Math.abs(rightSnapBox.y) <= 1 &&
      Math.abs(rightSnapBox.width - WORK_AREA.width / 2) <= 1 &&
      Math.abs(rightSnapBox.height - WORK_AREA.height) <= 1,
    "right snap fills the right half of the work area",
    JSON.stringify(rightSnapBox),
  );

  titlebarBox = await snapTitlebar.boundingBox();
  const boxBeforeMove = await snapWindow.boundingBox();
  if (!titlebarBox) {
    throw new Error("Calculator titlebar is not visible after the right snap");
  }
  await page.mouse.move(
    titlebarBox.x + titlebarBox.width / 2,
    titlebarBox.y + titlebarBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    titlebarBox.x + titlebarBox.width / 2 - 120,
    titlebarBox.y + titlebarBox.height / 2 + 120,
    { steps: 8 },
  );
  await page.mouse.up();
  const boxAfterMove = await snapWindow.boundingBox();
  check(
    boxBeforeMove !== null &&
      boxAfterMove !== null &&
      Math.abs(boxAfterMove.x - boxBeforeMove.x) > 5,
    "half-snapped window can be dragged again",
    `${JSON.stringify(boxBeforeMove)} -> ${JSON.stringify(boxAfterMove)}`,
  );

  titlebarBox = await snapTitlebar.boundingBox();
  if (!titlebarBox) {
    throw new Error("Calculator titlebar is not visible before the top snap");
  }
  await page.mouse.move(
    titlebarBox.x + titlebarBox.width / 2,
    titlebarBox.y + titlebarBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(VIEWPORT.width / 2, 4, { steps: 8 });
  check(
    (await page.locator(".wm-snap-preview").getAttribute("data-side")) ===
      "top",
    "top snap preview marks a maximize zone",
  );
  await page.mouse.up();
  const maximizedBox = await snapWindow.boundingBox();
  check(
    maximizedBox !== null &&
      Math.abs(maximizedBox.x) <= 1 &&
      Math.abs(maximizedBox.y) <= 1 &&
      Math.abs(maximizedBox.width - WORK_AREA.width) <= 1 &&
      Math.abs(maximizedBox.height - WORK_AREA.height) <= 1 &&
      (await snapWindow.evaluate((element) =>
        element.classList.contains("wm-window-maximized"),
      )),
    "top snap maximizes the window",
    JSON.stringify(maximizedBox),
  );

  const calcButton = page.locator(
    `.taskbar-window-button[data-window-id="${snapWindowId}"]`,
  );
  await calcButton.click({ button: "right" });
  check(
    await page.locator(".context-menu").isVisible(),
    "right-clicking a taskbar button opens a context menu",
  );
  check(
    JSON.stringify(await contextMenuLabels()) ===
      JSON.stringify(["Minimize", "Restore", "Close"]),
    "window context menu reflects the maximized state",
    (await contextMenuLabels()).join(", "),
  );
  await page
    .locator('.context-menu-item[data-action="window-toggle-maximize"]')
    .click();
  check(
    await snapWindow.evaluate(
      (element) => !element.classList.contains("wm-window-maximized"),
    ),
    "window context menu restores a maximized window",
  );
  check(
    await page.locator(".context-menu").isHidden(),
    "context menu closes after choosing an item",
  );
  await calcButton.click({ button: "right" });
  check(
    (await contextMenuLabels())[0] === "Minimize",
    "restored window context menu offers Minimize",
  );
  await page
    .locator('.context-menu-item[data-action="window-toggle-minimize"]')
    .click();
  check(
    (await snapWindow.isHidden()) && (await calcButton.count()) === 1,
    "window context menu minimizes a window and keeps its taskbar button",
  );
  await calcButton.click({ button: "right" });
  check(
    (await contextMenuLabels())[0] === "Restore",
    "minimized window context menu offers Restore",
  );
  await page
    .locator('.context-menu-item[data-action="window-toggle-minimize"]')
    .click();
  check(
    await snapWindow.isVisible(),
    "window context menu restores a minimized window",
  );

  const uxNotepadWindow = windowByTitle("Notepad");
  await calcButton.click({ button: "right" });
  await page
    .locator('.context-menu-item[data-action="window-toggle-minimize"]')
    .click();
  check(
    (await snapWindow.isHidden()) && (await uxNotepadWindow.isVisible()),
    "one window can be minimized before minimize-all",
  );
  const minimizeAllButton = page.locator(".taskbar-minimize-all");
  check(
    (await minimizeAllButton.getAttribute("title")) ===
      "Minimize all windows" &&
      (await minimizeAllButton.getAttribute("aria-label")) ===
        "Minimize all windows",
    "minimize-all button has a title and aria-label",
  );
  await minimizeAllButton.click();
  check(
    (await uxNotepadWindow.isHidden()) && (await snapWindow.isHidden()),
    "minimize-all minimizes every visible window",
  );
  check(
    (await minimizeAllButton.getAttribute("title")) === "Restore all windows" &&
      (await toastTexts()).includes("All windows minimized"),
    "minimize-all toggles its label and shows a toast",
  );
  await openViaStart("terminal");
  const uxTerminalWindow = windowByTitle("Terminal");
  const terminalWindowId =
    await uxTerminalWindow.getAttribute("data-window-id");
  check(
    await uxTerminalWindow.isVisible(),
    "a new window can open while all others are minimized",
  );
  await minimizeAllButton.click();
  check(
    (await uxNotepadWindow.isVisible()) &&
      (await snapWindow.isHidden()) &&
      (await uxTerminalWindow.isVisible()),
    "second minimize-all click restores only the windows it minimized",
  );
  check(
    (await minimizeAllButton.getAttribute("title")) ===
      "Minimize all windows" &&
      (await toastTexts()).includes("All windows restored"),
    "restoring minimized windows resets the label and shows a toast",
  );

  await openTaskbarMenu();
  check(
    await page.locator(".context-menu").isVisible(),
    "right-clicking the empty taskbar opens its context menu",
  );
  check(
    JSON.stringify(await contextMenuLabels()) ===
      JSON.stringify([
        "Minimize all windows",
        "Restore all windows",
        "Window mode: Floating",
        "Shut down",
      ]),
    "taskbar context menu lists window actions, mode and shutdown",
    (await contextMenuLabels()).join(", "),
  );
  const taskbarMenuBox = await page.locator(".context-menu").boundingBox();
  check(
    taskbarMenuBox !== null &&
      taskbarMenuBox.x >= 0 &&
      taskbarMenuBox.y >= 0 &&
      taskbarMenuBox.x + taskbarMenuBox.width <= VIEWPORT.width + 1 &&
      taskbarMenuBox.y + taskbarMenuBox.height <= VIEWPORT.height + 1,
    "taskbar context menu stays inside the viewport",
    JSON.stringify(taskbarMenuBox),
  );
  await page.locator(".taskbar-clock").click();
  check(
    await page.locator(".context-menu").isHidden(),
    "clicking outside closes the taskbar context menu",
  );
  await openTaskbarMenu();
  await page.keyboard.press("Escape");
  check(
    await page.locator(".context-menu").isHidden(),
    "Escape closes the taskbar context menu",
  );

  await openTaskbarMenu();
  await page.locator('.context-menu-item[data-action="toggle-mode"]').click();
  check(
    (await page.locator(".wm-window.wm-window-tiled").count()) > 0,
    "taskbar context menu switches to tiled mode",
  );
  await openTaskbarMenu();
  check(
    (await contextMenuLabels()).includes("Window mode: Tiled"),
    "taskbar context menu shows the current window mode",
  );
  await page.locator('.context-menu-item[data-action="toggle-mode"]').click();
  check(
    (await page.locator(".wm-window.wm-window-tiled").count()) === 0,
    "taskbar context menu switches back to floating mode",
  );

  await openTaskbarMenu();
  await page.locator('.context-menu-item[data-action="minimize-all"]').click();
  check(
    await page
      .locator(".wm-window")
      .evaluateAll((elements) =>
        elements.every(
          (element) => element instanceof HTMLElement && element.hidden,
        ),
      ),
    "taskbar context menu minimizes all windows",
  );
  await openTaskbarMenu();
  await page.locator('.context-menu-item[data-action="restore-all"]').click();
  check(
    await page
      .locator(".wm-window")
      .evaluateAll((elements) =>
        elements.every(
          (element) => element instanceof HTMLElement && !element.hidden,
        ),
      ),
    "taskbar context menu restores all windows",
  );

  const terminalButton = page.locator(
    `.taskbar-window-button[data-window-id="${terminalWindowId}"]`,
  );
  await terminalButton.click({ button: "right" });
  await page.locator('.context-menu-item[data-action="window-close"]').click();
  check(
    (await windowByTitle("Terminal").count()) === 0,
    "window context menu closes a window",
  );
  await closeAllWindows();
  check(
    (await page.locator(".taskbar-window-button").count()) === 0,
    "WM UX scenario cleans up all windows",
  );

  await openViaStart("fm");
  const fileManagerWindow = windowByTitle("File Manager");
  await fileManagerWindow
    .locator('.fm-entry[data-name="persist.txt"]')
    .waitFor({ timeout: 5_000 });
  await fileManagerWindow
    .locator('.fm-entry[data-name="persist.txt"]')
    .dblclick();
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".wm-window .wm-title")].some(
        (element) =>
          element.textContent === "Notepad" ||
          (element.textContent ?? "").endsWith(" - Notepad"),
      ),
    undefined,
    { timeout: 5_000 },
  );
  await page.waitForFunction(() => {
    const editor = document.querySelector(".wm-window .notepad-editor");
    return editor?.value === "persisted";
  });
  pass("File Manager opens a txt file in Notepad");

  const workflowNotepad = page
    .locator(".wm-window")
    .filter({ has: page.locator(".notepad-editor") });
  const workflowEditor = workflowNotepad.locator(".notepad-editor");
  const workflowGutter = workflowNotepad.locator(".notepad-lines");
  await workflowGutter.waitFor();
  check(
    (await workflowGutter.getAttribute("data-lines")) === "1",
    "Notepad renders line numbers",
  );

  const wrapBefore = await workflowNotepad.locator(".notepad-wrap").isChecked();
  await workflowNotepad.locator(".notepad-wrap").click();
  check(
    (await workflowEditor.getAttribute("wrap")) ===
      (wrapBefore ? "off" : "soft"),
    "Notepad word wrap toggles",
  );
  await workflowNotepad.locator(".notepad-wrap").click();
  check(
    (await workflowEditor.getAttribute("wrap")) ===
      (wrapBefore ? "soft" : "off"),
    "Notepad word wrap can be restored",
  );

  await workflowEditor.fill("one\ntwo\nthree");
  await workflowNotepad.locator(".notepad-lines").waitFor({ state: "visible" });
  check(
    (await workflowGutter.getAttribute("data-lines")) === "3",
    "Notepad line numbers follow editor input",
  );
  check(
    await workflowNotepad.locator(".notepad-dirty").isVisible(),
    "Notepad shows the modified marker after typing",
  );

  await workflowEditor.fill("alpha beta alpha");
  await workflowEditor.click();
  await page.keyboard.press("Control+f");
  check(
    await workflowNotepad.locator(".notepad-search").isVisible(),
    "Ctrl+F opens the Notepad search panel",
  );
  check(
    await page.evaluate(
      () =>
        document.activeElement?.classList.contains("notepad-find-input") ??
        false,
    ),
    "Ctrl+F focuses the find field",
  );
  await page.keyboard.press("Control+h");
  check(
    await page.evaluate(
      () =>
        document.activeElement?.classList.contains("notepad-replace-input") ??
        false,
    ),
    "Ctrl+H focuses the replace field",
  );
  await workflowNotepad.locator(".notepad-find-input").fill("alpha");
  await workflowNotepad.locator(".notepad-replace-input").fill("gamma");
  await workflowNotepad.locator(".notepad-replace-all").click();
  check(
    (await workflowEditor.inputValue()) === "gamma beta gamma",
    "Notepad Replace All updates the document",
  );
  await workflowNotepad.locator(".notepad-find-input").fill("missing");
  await workflowNotepad.locator(".notepad-find-next").click();
  check(
    (
      (await workflowNotepad.locator(".notepad-status").textContent()) ?? ""
    ).includes("Not found"),
    "Notepad reports when search text is missing",
  );

  await workflowEditor.click();
  await page.keyboard.press("Control+n");
  check(
    (await workflowNotepad.locator(".notepad-tab").count()) === 2,
    "Ctrl+N opens a new Notepad tab",
  );
  check(
    (await workflowEditor.inputValue()) === "",
    "The new Notepad tab starts empty",
  );
  check(
    (await workflowNotepad.locator(".notepad-tab.is-dirty").count()) === 1,
    "The modified document keeps its dirty tab marker",
  );

  await workflowNotepad.locator(".notepad-save-as").click();
  check(
    await workflowNotepad.locator(".notepad-dialog-overlay").isVisible(),
    "Notepad Save As opens an in-window dialog",
  );
  await workflowNotepad
    .locator(".notepad-dialog-input")
    .fill("C:\\ACCEPT\\NOTEPAD.TXT");
  await workflowNotepad.locator(".notepad-dialog-ok").click();
  await workflowNotepad
    .locator(".notepad-dialog-overlay")
    .waitFor({ state: "hidden" });
  check(
    (await workflowNotepad.locator(".notepad-path").inputValue()) ===
      "C:\\ACCEPT\\NOTEPAD.TXT",
    "Save As updates the current path",
  );
  check(
    await workflowNotepad.locator(".notepad-dirty").isHidden(),
    "Save As clears the modified marker",
  );
  check(
    (
      (await workflowNotepad.locator(".notepad-status").textContent()) ?? ""
    ).includes("Saved"),
    "Save As reports success",
  );

  await workflowEditor.click();
  await workflowEditor.fill("gamma beta gamma");
  await page.keyboard.press("Control+s");
  await workflowNotepad.locator(".notepad-dirty").waitFor({ state: "hidden" });
  check(
    (
      (await workflowNotepad.locator(".notepad-status").textContent()) ?? ""
    ).includes("Saved"),
    "Ctrl+S saves the document",
  );

  const recentValues = await workflowNotepad
    .locator(".notepad-recent option")
    .evaluateAll((options) => options.map((option) => option.value));
  check(
    recentValues.includes("c:\\accept\\notepad.txt"),
    "Notepad remembers the saved file in Recent",
    recentValues.join(", "),
  );
  const storedRecent = await page.evaluate(() =>
    localStorage.getItem("deskweb.notepad.recent"),
  );
  check(
    (storedRecent ?? "").toLowerCase().includes("c:\\\\accept\\\\notepad.txt"),
    "Notepad recent files are stored in localStorage",
  );
  await workflowNotepad
    .locator(".notepad-recent")
    .selectOption("c:\\accept\\notepad.txt");
  await page.waitForFunction(() => {
    const editor = document.querySelector(".wm-window .notepad-editor");
    return editor?.value === "gamma beta gamma";
  });
  pass("Notepad opens a file from the Recent list");

  await closeAllWindows();

  await openViaStart("paint");
  const paintWindow = windowByTitle("Paint");
  const paintCanvas = paintWindow.locator(".paint-canvas");
  await paintCanvas.waitFor();
  const paintBox = await paintCanvas.boundingBox();
  if (!paintBox) {
    throw new Error("Paint canvas has no layout box");
  }
  await page.mouse.move(paintBox.x + 12, paintBox.y + 12);
  await page.mouse.down();
  await page.mouse.move(paintBox.x + 120, paintBox.y + 80, { steps: 8 });
  await page.mouse.up();
  const paintedPixels = await paintCanvas.evaluate((element) => {
    const context = element.getContext("2d");
    if (!context) {
      return -1;
    }
    const data = context.getImageData(0, 0, element.width, element.height).data;
    let count = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] > 0) {
        count += 1;
      }
    }
    return count;
  });
  check(
    paintedPixels > 0,
    "Paint draws pixels with the brush",
    String(paintedPixels),
  );
  const paintPixelAt = (x, y) =>
    paintCanvas.evaluate(
      (element, point) => {
        const context = element.getContext("2d");
        if (!context) {
          return null;
        }
        return Array.from(context.getImageData(point.x, point.y, 1, 1).data);
      },
      { x, y },
    );
  const paintPoint = async (x, y) => {
    const box = await paintCanvas.boundingBox();
    if (!box) {
      throw new Error("Paint canvas has no layout box");
    }
    return {
      x: box.x + ((x + 0.5) * box.width) / 320,
      y: box.y + ((y + 0.5) * box.height) / 200,
    };
  };
  const countOpaquePixels = () =>
    paintCanvas.evaluate((element) => {
      const context = element.getContext("2d");
      if (!context) {
        return -1;
      }
      const data = context.getImageData(
        0,
        0,
        element.width,
        element.height,
      ).data;
      let count = 0;
      for (let index = 0; index < data.length; index += 4) {
        if (data[index + 3] > 0) {
          count += 1;
        }
      }
      return count;
    });

  await paintWindow.locator(".paint-undo").click();
  const undonePixels = await countOpaquePixels();
  check(
    undonePixels === 0,
    "Paint Undo removes the last brush stroke",
    String(undonePixels),
  );
  await paintWindow.locator(".paint-redo").click();
  const redonePixels = await countOpaquePixels();
  check(
    redonePixels > 0,
    "Paint Redo restores the brush stroke",
    String(redonePixels),
  );

  await paintWindow.locator(".paint-clear").click();
  await paintWindow.locator('.paint-swatch[data-color="#ff0000"]').click();
  check(
    (await paintWindow
      .locator(".paint-current-color")
      .getAttribute("data-color")) === "#ff0000",
    "Paint shows the selected color",
  );
  await paintWindow.locator('.paint-tool[data-tool="line"]').click();
  check(
    await paintWindow
      .locator('.paint-tool[data-tool="line"]')
      .evaluate((element) => element.classList.contains("paint-tool-active")),
    "Paint highlights the selected tool",
  );
  const lineFrom = await paintPoint(20, 20);
  const lineTo = await paintPoint(200, 20);
  await page.mouse.move(lineFrom.x, lineFrom.y);
  await page.mouse.down();
  await page.mouse.move(lineTo.x, lineTo.y, { steps: 6 });
  await page.mouse.up();
  const linePixel = await paintPixelAt(100, 20);
  check(
    Array.isArray(linePixel) &&
      linePixel[0] === 255 &&
      linePixel[1] === 0 &&
      linePixel[2] === 0,
    "Paint line tool draws the selected shape",
    JSON.stringify(linePixel),
  );

  await paintWindow.locator('.paint-swatch[data-color="#0000ff"]').click();
  await paintWindow.locator('.paint-tool[data-tool="fill"]').click();
  const fillPoint = await paintPoint(300, 180);
  await page.mouse.move(fillPoint.x, fillPoint.y);
  await page.mouse.down();
  await page.mouse.up();
  const fillPixel = await paintPixelAt(300, 180);
  check(
    Array.isArray(fillPixel) &&
      fillPixel[0] === 0 &&
      fillPixel[1] === 0 &&
      fillPixel[2] === 255,
    "Paint Bucket Fill floods the canvas",
    JSON.stringify(fillPixel),
  );
  const lineAfterFill = await paintPixelAt(100, 20);
  check(
    Array.isArray(lineAfterFill) &&
      lineAfterFill[0] === 255 &&
      lineAfterFill[1] === 0 &&
      lineAfterFill[2] === 0,
    "Paint Bucket Fill respects the existing line",
  );

  await paintWindow.locator('.paint-tool[data-tool="eraser"]').click();
  const eraseFrom = await paintPoint(30, 50);
  const eraseTo = await paintPoint(150, 50);
  await page.mouse.move(eraseFrom.x, eraseFrom.y);
  await page.mouse.down();
  await page.mouse.move(eraseTo.x, eraseTo.y, { steps: 6 });
  await page.mouse.up();
  const erasedPixel = await paintPixelAt(80, 50);
  check(
    Array.isArray(erasedPixel) &&
      erasedPixel[0] === 255 &&
      erasedPixel[1] === 255 &&
      erasedPixel[2] === 255,
    "Paint Eraser clears pixels",
    JSON.stringify(erasedPixel),
  );

  await paintWindow.locator(".paint-zoom").selectOption("400");
  const zoomedCanvas = await paintCanvas.evaluate((element) => ({
    width: element.style.width,
    height: element.style.height,
    imageRendering: getComputedStyle(element).imageRendering,
  }));
  check(
    zoomedCanvas.width === "1280px" && zoomedCanvas.height === "800px",
    "Paint Zoom 400% scales the 320×200 canvas",
    JSON.stringify(zoomedCanvas),
  );
  check(
    zoomedCanvas.imageRendering === "pixelated",
    "Paint keeps the canvas pixelated when zoomed",
    zoomedCanvas.imageRendering,
  );
  check(
    (await paintWindow
      .locator(".paint-grid")
      .evaluate((element) => element.hidden)) === true,
    "Paint grid is hidden by default",
  );
  await paintWindow.locator(".paint-grid-toggle").click();
  check(
    (await paintWindow
      .locator(".paint-grid")
      .evaluate((element) => element.hidden)) === false,
    "Paint Grid toggle shows the overlay",
  );
  const dataUrlWithGrid = await paintCanvas.evaluate((element) =>
    element.toDataURL("image/png"),
  );
  await paintWindow.locator(".paint-grid-toggle").click();
  const dataUrlWithoutGrid = await paintCanvas.evaluate((element) =>
    element.toDataURL("image/png"),
  );
  check(
    dataUrlWithGrid === dataUrlWithoutGrid,
    "Paint grid overlay is not part of the saved PNG",
  );

  await paintWindow.locator('.paint-swatch[data-color="#000000"]').click();
  await paintWindow.locator('.paint-tool[data-tool="pencil"]').click();
  await paintCanvas.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const clientX = rect.left + ((10 + 0.5) * rect.width) / element.width;
    const clientY = rect.top + ((10 + 0.5) * rect.height) / element.height;
    const options = {
      clientX,
      clientY,
      button: 0,
      buttons: 1,
      pointerId: 1,
      bubbles: true,
    };
    element.dispatchEvent(new PointerEvent("pointerdown", options));
    element.dispatchEvent(
      new PointerEvent("pointerup", { ...options, buttons: 0 }),
    );
  });
  const zoomedPixel = await paintPixelAt(10, 10);
  check(
    Array.isArray(zoomedPixel) &&
      zoomedPixel[0] === 0 &&
      zoomedPixel[1] === 0 &&
      zoomedPixel[2] === 0 &&
      zoomedPixel[3] === 255,
    "Paint maps pointer coordinates correctly at 400% zoom",
    JSON.stringify(zoomedPixel),
  );
  check(
    (await paintWindow.locator(".paint-path").inputValue()) ===
      "C:\\DESKWEB\\DOCS\\PAINT.PNG",
    "Paint uses C:\\DESKWEB\\DOCS\\PAINT.PNG by default",
  );
  const savedPaintDataUrl = await paintCanvas.evaluate((element) =>
    element.toDataURL("image/png"),
  );
  await paintWindow.locator(".paint-save").click();
  await page.waitForFunction(
    () =>
      (
        document.querySelector(".wm-window .paint-status")?.textContent ?? ""
      ).includes("Saved"),
    undefined,
    { timeout: 5_000 },
  );
  check(
    ((await paintWindow.locator(".paint-status").textContent()) ?? "").includes(
      "PAINT.PNG",
    ),
    "Paint Save reports success with the target path",
  );

  await openViaStart("fm");
  const paintFileManager = windowByTitle("File Manager");
  await paintFileManager
    .locator('.fm-entry[data-name="DESKWEB"]')
    .waitFor({ timeout: 5_000 });
  await paintFileManager.locator('.fm-entry[data-name="DESKWEB"]').dblclick();
  await paintFileManager
    .locator('.fm-entry[data-name="DOCS"]')
    .waitFor({ timeout: 5_000 });
  await paintFileManager.locator('.fm-entry[data-name="DOCS"]').dblclick();
  await paintFileManager
    .locator('.fm-entry[data-name="PAINT.PNG"]')
    .waitFor({ timeout: 5_000 });
  pass("Paint saved PAINT.PNG into the VFS");
  await paintFileManager.locator('.fm-entry[data-name="PAINT.PNG"]').click();
  await page.waitForFunction(
    () => {
      const image = document.querySelector(
        ".wm-window .fm-preview img.fm-preview-image",
      );
      return (
        image instanceof HTMLImageElement &&
        image.getAttribute("src")?.startsWith("blob:") === true
      );
    },
    undefined,
    { timeout: 5_000 },
  );
  const previewImageSource = await paintFileManager
    .locator(".fm-preview img.fm-preview-image")
    .getAttribute("src");
  check(
    previewImageSource?.startsWith("blob:") === true,
    "File Manager previews PNG files as images",
  );

  await page
    .locator(".taskbar-window-button")
    .filter({ hasText: "Paint" })
    .click();
  const paintDownloadPromise = page.waitForEvent("download", {
    timeout: 5_000,
  });
  await paintWindow.locator(".paint-download").click();
  const paintDownload = await paintDownloadPromise;
  check(
    paintDownload.suggestedFilename().toUpperCase() === "PAINT.PNG",
    "Paint Download suggests PAINT.PNG",
    paintDownload.suggestedFilename(),
  );
  const paintDownloadPath = await paintDownload.path();
  let paintPngSignature = "";
  if (paintDownloadPath) {
    paintPngSignature = readFileSync(paintDownloadPath)
      .subarray(0, 8)
      .toString("hex");
  }
  check(
    paintPngSignature === "89504e470d0a1a0a",
    "Paint Download writes a real PNG file",
    paintPngSignature,
  );

  await paintWindow.locator(".paint-save-as").click();
  await paintWindow
    .locator(".paint-dialog-overlay")
    .waitFor({ state: "visible", timeout: 5_000 });
  await paintWindow
    .locator(".paint-dialog-input")
    .fill("C:\\ACCEPT\\SECOND.PNG");
  await paintWindow.locator(".paint-dialog-ok").click();
  await page.waitForFunction(
    () =>
      (
        document.querySelector(".wm-window .paint-status")?.textContent ?? ""
      ).includes("SECOND.PNG"),
    undefined,
    { timeout: 5_000 },
  );
  check(
    (await paintWindow.locator(".paint-path").inputValue()) ===
      "C:\\ACCEPT\\SECOND.PNG",
    "Paint Save As switches to the new file path",
  );
  const afterSaveAsDataUrl = await paintCanvas.evaluate((element) =>
    element.toDataURL("image/png"),
  );
  check(
    afterSaveAsDataUrl === savedPaintDataUrl,
    "Paint Save As keeps the current image in the canvas",
  );

  await paintWindow.locator(".paint-clear").click();
  const nonWhitePixels = await paintCanvas.evaluate((element) => {
    const context = element.getContext("2d");
    if (!context) {
      return -1;
    }
    const data = context.getImageData(0, 0, element.width, element.height).data;
    let count = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (
        data[index] !== 255 ||
        data[index + 1] !== 255 ||
        data[index + 2] !== 255 ||
        data[index + 3] !== 255
      ) {
        count += 1;
      }
    }
    return count;
  });
  check(
    nonWhitePixels === 0,
    "Paint Clear fills the canvas with white",
    String(nonWhitePixels),
  );

  await page
    .locator(".taskbar-window-button")
    .filter({ hasText: "File Manager" })
    .click();
  await paintFileManager.locator('.fm-entry[data-name="PAINT.PNG"]').dblclick();
  await page.waitForFunction(
    () =>
      (
        document.querySelector(".wm-window .paint-status")?.textContent ?? ""
      ).includes("Opened"),
    undefined,
    { timeout: 5_000 },
  );
  const reopenedPaintDataUrl = await paintCanvas.evaluate((element) =>
    element.toDataURL("image/png"),
  );
  check(
    reopenedPaintDataUrl === savedPaintDataUrl,
    "File Manager reopens PAINT.PNG in Paint",
    `${savedPaintDataUrl.length} vs ${reopenedPaintDataUrl.length}`,
  );
  check(
    (await windowByTitle("Paint").count()) === 1,
    "Paint stays a singleton when reopened from File Manager",
  );
  await closeAllWindows();

  await openViaStart("fm");
  const fmOps = windowByTitle("File Manager");
  const fmOpsList = fmOps.locator(".fm-list");
  const fmOpsAddress = fmOps.locator(".fm-address");
  const waitForFmPath = async (expected) => {
    await page.waitForFunction(
      (path) =>
        document.querySelector(".wm-window .fm-path")?.textContent === path,
      expected,
      { timeout: 5_000 },
    );
  };
  const createFmFolder = async (name) => {
    await fmOps.locator(".fm-name-input").fill(name);
    await fmOps.locator(".fm-mkdir").click();
    await fmOps
      .locator(`.fm-entry[data-name="${name}"]`)
      .waitFor({ timeout: 5_000 });
  };
  const createFmFile = async (name) => {
    await fmOps.locator(".fm-name-input").fill(name);
    await fmOps.locator(".fm-new-file").click();
    await fmOps
      .locator(`.fm-entry[data-name="${name}"]`)
      .waitFor({ timeout: 5_000 });
  };
  await fmOps
    .locator('.fm-entry[data-name="DESKWEB"]')
    .waitFor({ timeout: 5_000 });

  await fmOpsAddress.fill("C:\\DESKWEB\\DOCS");
  await fmOpsAddress.press("Enter");
  await fmOps
    .locator('.fm-entry[data-name="PAINT.PNG"]')
    .waitFor({ timeout: 5_000 });
  const typedPath = (await fmOps.locator(".fm-path").textContent()) ?? "";
  check(
    typedPath === "C:\\DESKWEB\\DOCS",
    "File Manager address bar navigates to a typed path",
    typedPath,
  );
  const crumbLabels = await fmOps.locator(".fm-crumb").allTextContents();
  check(
    crumbLabels.join("|") === "C:|DESKWEB|DOCS",
    "File Manager breadcrumbs render the path segments",
    crumbLabels.join("|"),
  );
  await fmOps.locator(".fm-crumb").first().click();
  await waitForFmPath("C:\\");
  check(
    (await fmOps.locator(".fm-path").textContent()) === "C:\\",
    "File Manager breadcrumb navigates to the root",
  );

  await createFmFile("ACCEPT.TXT");
  const createdStatus = (await fmOps.locator(".fm-status").textContent()) ?? "";
  check(
    createdStatus.includes("Created") &&
      (await fmOps.locator('.fm-entry[data-name="ACCEPT.TXT"]').count()) === 1,
    "File Manager New File creates an empty file",
    createdStatus,
  );

  const acceptRow = fmOps.locator('.fm-entry[data-name="ACCEPT.TXT"]');
  await acceptRow.click();
  await acceptRow.press("F2");
  await fmOps
    .locator(".fm-dialog-overlay")
    .waitFor({ state: "visible", timeout: 5_000 });
  const renameInputValue = await fmOps.locator(".fm-dialog-input").inputValue();
  check(
    renameInputValue === "ACCEPT.TXT",
    "F2 opens the in-window rename prompt with the current name",
    renameInputValue,
  );
  await fmOps.locator(".fm-dialog-input").fill("RENAMED.TXT");
  await fmOps.locator(".fm-dialog-ok").click();
  await fmOps
    .locator('.fm-entry[data-name="RENAMED.TXT"]')
    .waitFor({ timeout: 5_000 });
  check(
    (await fmOps.locator('.fm-entry[data-name="ACCEPT.TXT"]').count()) === 0,
    "F2 rename replaces the old file name",
  );
  const renameStatus = (await fmOps.locator(".fm-status").textContent()) ?? "";
  check(
    renameStatus.includes("Renamed"),
    "F2 rename reports success",
    renameStatus,
  );

  await createFmFolder("SRC");
  await createFmFolder("DST");
  await fmOps.locator('.fm-entry[data-name="SRC"]').dblclick();
  await waitForFmPath("C:\\SRC");
  await createFmFile("SAMPLE.TXT");
  await fmOps.locator('.fm-entry[data-name="SAMPLE.TXT"]').click();
  await fmOps.locator(".fm-copy").click();
  const copyStatus = (await fmOps.locator(".fm-status").textContent()) ?? "";
  check(
    copyStatus.includes("Copied SAMPLE.TXT"),
    "File Manager Copy stores the selected file",
    copyStatus,
  );
  await fmOps.locator(".fm-crumb").first().click();
  await waitForFmPath("C:\\");
  await fmOps.locator('.fm-entry[data-name="DST"]').dblclick();
  await waitForFmPath("C:\\DST");
  await fmOps.locator(".fm-paste").click();
  await fmOps
    .locator('.fm-entry[data-name="SAMPLE.TXT"]')
    .waitFor({ timeout: 5_000 });
  check(
    (await fmOps.locator('.fm-entry[data-name="SAMPLE.TXT"]').count()) === 1,
    "Copy/Paste copies the file into the current folder",
  );

  await createFmFile("MOVE.TXT");
  await fmOps.locator('.fm-entry[data-name="MOVE.TXT"]').click();
  await fmOps.locator(".fm-cut").click();
  const cutStatus = (await fmOps.locator(".fm-status").textContent()) ?? "";
  check(
    cutStatus.includes("Cut MOVE.TXT"),
    "File Manager Cut stores the selected file",
    cutStatus,
  );
  await fmOps.locator(".fm-crumb").first().click();
  await waitForFmPath("C:\\");
  await fmOps.locator('.fm-entry[data-name="SRC"]').dblclick();
  await waitForFmPath("C:\\SRC");
  await fmOps.locator(".fm-paste").click();
  await fmOps
    .locator('.fm-entry[data-name="MOVE.TXT"]')
    .waitFor({ timeout: 5_000 });
  const moveStatus = (await fmOps.locator(".fm-status").textContent()) ?? "";
  check(
    moveStatus.includes("Moved MOVE.TXT"),
    "Cut/Paste moves the file into the current folder",
    moveStatus,
  );
  await fmOps.locator(".fm-crumb").first().click();
  await waitForFmPath("C:\\");
  await fmOps.locator('.fm-entry[data-name="DST"]').dblclick();
  await waitForFmPath("C:\\DST");
  await fmOps
    .locator('.fm-entry[data-name="SAMPLE.TXT"]')
    .waitFor({ timeout: 5_000 });
  check(
    (await fmOps.locator('.fm-entry[data-name="MOVE.TXT"]').count()) === 0,
    "Cut/Paste removes the source file from the old folder",
  );

  await fmOps.locator('.fm-entry[data-name="SAMPLE.TXT"]').click();
  await fmOps.locator(".fm-delete").click();
  await fmOps
    .locator(".deskweb-dialog-overlay")
    .waitFor({ state: "visible", timeout: 5_000 });
  const deleteMessage =
    (await fmOps.locator(".deskweb-dialog-message").textContent()) ?? "";
  check(
    deleteMessage.includes("SAMPLE.TXT"),
    "Delete asks for confirmation and names the target",
    deleteMessage,
  );
  await page.keyboard.press("Escape");
  check(
    await fmOps.locator(".deskweb-dialog-overlay").isHidden(),
    "Escape cancels the delete confirmation",
  );
  check(
    (await fmOps.locator('.fm-entry[data-name="SAMPLE.TXT"]').count()) === 1,
    "Cancelled delete keeps the file",
  );
  const cancelStatus = (await fmOps.locator(".fm-status").textContent()) ?? "";
  check(
    cancelStatus.includes("Delete cancelled"),
    "Cancelled delete is reported in the status bar",
    cancelStatus,
  );
  await fmOps.locator(".fm-delete").click();
  await fmOps.locator(".deskweb-dialog-ok").click();
  await fmOps
    .locator('.fm-entry[data-name="SAMPLE.TXT"]')
    .waitFor({ state: "detached", timeout: 5_000 });
  check(
    (await fmOps.locator('.fm-entry[data-name="SAMPLE.TXT"]').count()) === 0,
    "Confirmed delete removes the file",
  );

  await fmOps.locator(".fm-crumb").first().click();
  await waitForFmPath("C:\\");
  const rowForMenu = fmOps.locator('.fm-entry[data-name="persist.txt"]');
  await rowForMenu.waitFor({ timeout: 5_000 });
  const contextMenu = fmOps.locator(".fm-menu");
  await rowForMenu.click({ button: "right" });
  await contextMenu.waitFor({ state: "visible", timeout: 5_000 });
  const rowMenuItems = await contextMenu
    .locator(".fm-menu-item")
    .allTextContents();
  check(
    ["Open", "Rename", "Copy", "Cut", "Paste", "Delete"].every((label) =>
      rowMenuItems.includes(label),
    ),
    "Right-click row context menu lists file actions",
    rowMenuItems.join(", "),
  );
  await page.keyboard.press("Escape");
  check(await contextMenu.isHidden(), "Context menu closes on Escape");
  await rowForMenu.click({ button: "right" });
  await fmOps.locator(".fm-status").click();
  check(
    await contextMenu.isHidden(),
    "Context menu closes on a click outside the menu",
  );
  const fmListBox = await fmOpsList.boundingBox();
  if (!fmListBox) {
    throw new Error("File Manager list has no layout box");
  }
  await fmOpsList.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    element.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        button: 2,
        buttons: 2,
        clientX: rect.right - 8,
        clientY: rect.bottom - 4,
      }),
    );
  });
  await contextMenu.waitFor({ state: "visible", timeout: 5_000 });
  const emptyMenuItems = await contextMenu
    .locator(".fm-menu-item")
    .allTextContents();
  check(
    ["New File", "New Folder", "Paste", "Refresh"].every((label) =>
      emptyMenuItems.includes(label),
    ),
    "Empty-area context menu lists creation and paste actions",
    emptyMenuItems.join(", "),
  );
  await page.keyboard.press("Escape");
  check(
    await contextMenu.isHidden(),
    "Empty-area context menu closes on Escape",
  );

  await createFmFolder("DROPBOX");
  await createFmFile("DRAG.TXT");
  await fmOps
    .locator('.fm-entry[data-name="DRAG.TXT"]')
    .dragTo(fmOps.locator('.fm-entry[data-name="DROPBOX"]'));
  await fmOps
    .locator('.fm-entry[data-name="DRAG.TXT"]')
    .waitFor({ state: "detached", timeout: 5_000 });
  const dragStatus = (await fmOps.locator(".fm-status").textContent()) ?? "";
  check(
    dragStatus.includes("Moved DRAG.TXT"),
    "Drag and drop moves a file onto a folder",
    dragStatus,
  );
  await fmOps.locator('.fm-entry[data-name="DROPBOX"]').dblclick();
  await waitForFmPath("C:\\DROPBOX");
  await fmOps
    .locator('.fm-entry[data-name="DRAG.TXT"]')
    .waitFor({ timeout: 5_000 });
  check(
    (await fmOps.locator('.fm-entry[data-name="DRAG.TXT"]').count()) === 1,
    "Dropped file is inside the target folder",
  );
  await closeAllWindows();

  // --- Recycle Bin: delete -> restore -> delete -> empty ---
  await openViaStart("recycle");
  const recycleWindow = windowByTitle("Recycle Bin");
  const recycleRow = recycleWindow.locator(
    '.recycle-row[data-name="SAMPLE.TXT" i]',
  );
  await recycleRow.waitFor({ timeout: 5_000 });
  const recycleOriginal =
    (await recycleRow.locator(".recycle-original").textContent()) ?? "";
  check(
    /dst/i.test(recycleOriginal) &&
      ((await recycleRow.locator(".recycle-type").textContent()) ?? "") ===
        "File" &&
      ((await recycleRow.locator(".recycle-deleted").textContent()) ?? "")
        .length > 0,
    "Recycle Bin shows the name, original path, deletion date and type",
    recycleOriginal,
  );
  await recycleRow.click();
  await recycleWindow.locator(".recycle-restore").click();
  await recycleRow.waitFor({ state: "detached", timeout: 5_000 });
  check(
    /restored sample\.txt/i.test(
      (await recycleWindow.locator(".recycle-status").textContent()) ?? "",
    ),
    "Recycle Bin restores the selected item",
  );

  await openViaStart("fm");
  const fmRecycle = windowByTitle("File Manager");
  await fmRecycle
    .locator('.fm-entry[data-name="DST"]')
    .waitFor({ timeout: 5_000 });
  await fmRecycle.locator('.fm-entry[data-name="DST"]').dblclick();
  await waitForFmPath("C:\\DST");
  await fmRecycle
    .locator('.fm-entry[data-name="SAMPLE.TXT" i]')
    .waitFor({ timeout: 5_000 });
  check(
    (await fmRecycle.locator('.fm-entry[data-name="SAMPLE.TXT" i]').count()) ===
      1,
    "Restored file returns to its original folder",
  );
  await fmRecycle.locator('.fm-entry[data-name="SAMPLE.TXT" i]').click();
  await fmRecycle.locator(".fm-delete").click();
  await fmRecycle.locator(".deskweb-dialog-ok").click();
  await fmRecycle
    .locator('.fm-entry[data-name="SAMPLE.TXT" i]')
    .waitFor({ state: "detached", timeout: 5_000 });
  await page
    .locator(".taskbar-window-button")
    .filter({ hasText: "Recycle Bin" })
    .click();
  await recycleWindow.locator(".recycle-refresh").click();
  await recycleRow.waitFor({ timeout: 5_000 });
  check(
    (await recycleWindow.locator(".recycle-row").count()) >= 1,
    "Deleting from File Manager adds the file to the Recycle Bin",
  );
  await recycleWindow.locator(".recycle-empty").click();
  check(
    await recycleWindow.locator(".recycle-confirm").isVisible(),
    "Empty Recycle Bin asks for confirmation",
  );
  await recycleWindow.locator(".recycle-empty-confirm").click();
  await recycleWindow
    .locator(".recycle-empty-message")
    .waitFor({ state: "visible", timeout: 5_000 });
  check(
    (await recycleWindow.locator(".recycle-row").count()) === 0,
    "Empty Recycle Bin removes every item",
  );
  await closeAllWindows();

  await openViaStart("terminal");
  const terminalWindow = windowByTitle("Terminal");
  await terminalWindow.locator(".terminal-input").click();
  await page.keyboard.type("run paint");
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".wm-window .wm-title")].some(
        (element) => element.textContent === "Paint",
      ),
    undefined,
    { timeout: 5_000 },
  );
  pass("windowed shell command: run opens another window");

  await page
    .locator(".taskbar-window-button")
    .filter({ hasText: "Terminal" })
    .click();
  await terminalWindow.locator(".terminal-input").click();
  await page.keyboard.type("exit");
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll(".wm-window .wm-title")].some(
        (element) => element.textContent === "Terminal",
      ),
    undefined,
    { timeout: 5_000 },
  );
  pass("windowed shell command: exit closes Terminal window");
  check(
    (await windowByTitle("Paint").count()) === 1,
    "Paint remains open after Terminal exits",
  );
  await closeAllWindows();

  await openViaStart("notepad");
  await openViaStart("calc");
  const notepadWindow = windowByTitle("Notepad");
  const calcWindow = windowByTitle("Calculator");
  await page.waitForFunction(() => {
    const active = document.querySelector(".wm-window-active .wm-title");
    return active?.textContent === "Calculator";
  });
  const zBefore = await page
    .locator(".wm-window")
    .evaluateAll((elements) =>
      Object.fromEntries(
        elements.map((element) => [
          element.querySelector(".wm-title")?.textContent ?? "",
          Number(element.style.zIndex),
        ]),
      ),
    );
  await notepadWindow
    .locator(".wm-titlebar")
    .click({ position: { x: 60, y: 10 } });
  await page.waitForFunction(() => {
    const active = document.querySelector(".wm-window-active .wm-title");
    return active?.textContent === "Notepad";
  });
  const zAfter = await page
    .locator(".wm-window")
    .evaluateAll((elements) =>
      Object.fromEntries(
        elements.map((element) => [
          element.querySelector(".wm-title")?.textContent ?? "",
          Number(element.style.zIndex),
        ]),
      ),
    );
  check(
    zAfter["Notepad"] > zAfter["Calculator"] &&
      zBefore["Calculator"] > zBefore["Notepad"],
    "focus raises the clicked window above the other",
  );

  const notepadBoxBeforeDrag = await notepadWindow.boundingBox();
  const notepadBar = await notepadWindow.locator(".wm-titlebar").boundingBox();
  if (!notepadBoxBeforeDrag || !notepadBar) {
    throw new Error("Notepad geometry is unavailable");
  }
  const dragStartX = notepadBar.x + notepadBar.width / 2;
  const dragStartY = notepadBar.y + notepadBar.height / 2;
  await page.mouse.move(dragStartX, dragStartY);
  await page.mouse.down();
  await page.mouse.move(dragStartX + 90, dragStartY + 45, { steps: 5 });
  await page.mouse.up();
  const notepadBoxAfterDrag = await notepadWindow.boundingBox();
  check(
    notepadBoxAfterDrag !== null &&
      Math.abs(notepadBoxAfterDrag.x - (notepadBoxBeforeDrag.x + 90)) <= 1 &&
      Math.abs(notepadBoxAfterDrag.y - (notepadBoxBeforeDrag.y + 45)) <= 1,
    "window drag moves the window",
  );

  await notepadWindow.locator(".wm-btn-min").click();
  check(await notepadWindow.isHidden(), "minimize hides the window");
  const notepadTaskbar = page
    .locator(".taskbar-window-button")
    .filter({ hasText: "Notepad" });
  check(
    (await notepadTaskbar.count()) === 1,
    "taskbar button remains after minimize",
  );
  await notepadTaskbar.click();
  await page.waitForFunction(() => {
    const active = document.querySelector(".wm-window-active .wm-title");
    return active?.textContent === "Notepad";
  });
  check(
    await notepadWindow.isVisible(),
    "taskbar click restores minimized window",
  );

  const boxBeforeMaximize = await notepadWindow.boundingBox();
  await notepadWindow.locator(".wm-btn-max").click();
  await sleep(50);
  const boxMaximized = await notepadWindow.boundingBox();
  check(
    boxMaximized !== null &&
      boxMaximized.x === 0 &&
      boxMaximized.y === 0 &&
      Math.abs(boxMaximized.width - WORK_AREA.width) <= 1 &&
      Math.abs(boxMaximized.height - WORK_AREA.height) <= 1,
    "maximize fills the work area",
    JSON.stringify(boxMaximized),
  );
  await notepadWindow.locator(".wm-btn-max").click();
  await sleep(50);
  const boxRestored = await notepadWindow.boundingBox();
  check(
    boxRestored !== null &&
      boxBeforeMaximize !== null &&
      Math.abs(boxRestored.x - boxBeforeMaximize.x) <= 1 &&
      Math.abs(boxRestored.y - boxBeforeMaximize.y) <= 1 &&
      Math.abs(boxRestored.width - boxBeforeMaximize.width) <= 1 &&
      Math.abs(boxRestored.height - boxBeforeMaximize.height) <= 1,
    "restore returns the previous window rectangle",
  );

  const notepadFloatingBox = await notepadWindow.boundingBox();
  const calcFloatingBox = await calcWindow.boundingBox();
  await page.locator(".taskbar-start").click();
  const modeItem = page.locator('.start-menu-item[data-action="mode"]');
  check(
    (await modeItem.textContent()) === "Window mode: Floating",
    "Start menu shows current floating mode",
  );
  await modeItem.click();
  await sleep(100);
  const tiledNotepad = await notepadWindow.boundingBox();
  const tiledCalc = await calcWindow.boundingBox();
  check(
    tiledNotepad !== null &&
      tiledCalc !== null &&
      tiledNotepad.x === 0 &&
      tiledNotepad.y === 0 &&
      Math.abs(tiledNotepad.width - WORK_AREA.width / 2) <= 1 &&
      Math.abs(tiledNotepad.height - WORK_AREA.height) <= 1 &&
      Math.abs(tiledCalc.x - WORK_AREA.width / 2) <= 1 &&
      Math.abs(tiledCalc.width - WORK_AREA.width / 2) <= 1,
    "tiled mode lays out two windows side by side",
    `${JSON.stringify(tiledNotepad)} / ${JSON.stringify(tiledCalc)}`,
  );
  check(
    (await notepadWindow.locator(".wm-btn-max").isHidden()) &&
      (await calcWindow.locator(".wm-btn-max").isHidden()),
    "tiled mode hides maximize buttons",
  );
  await page.locator(".taskbar-start").click();
  check(
    (await page
      .locator('.start-menu-item[data-action="mode"]')
      .textContent()) === "Window mode: Tiled",
    "Start menu shows current tiled mode",
  );
  await page.locator('.start-menu-item[data-action="mode"]').click();
  await sleep(100);
  const floatingNotepad = await notepadWindow.boundingBox();
  check(
    floatingNotepad !== null &&
      notepadFloatingBox !== null &&
      calcFloatingBox !== null &&
      Math.abs(floatingNotepad.x - notepadFloatingBox.x) <= 1 &&
      Math.abs(floatingNotepad.y - notepadFloatingBox.y) <= 1,
    "switching back to floating restores floating positions",
  );
  await closeAllWindows();
  check(
    (await page.locator(".wm-window").count()) === 0,
    "window tests cleaned up",
  );

  // --- Settings / Control Panel ---
  await openViaStart("settings");
  check(
    await page.locator(".app-settings").isVisible(),
    "Settings control panel opens from the Start menu",
  );
  const settingsSections = await page
    .locator("[data-settings-section]")
    .evaluateAll((sections) =>
      sections.map((section) => section.getAttribute("data-settings-section")),
    );
  check(
    settingsSections.length === 8 &&
      [
        "appearance",
        "win311",
        "system",
        "profiles",
        "desktops",
        "dapps",
        "data",
        "shortcuts",
      ].every((id) => settingsSections.includes(id)),
    "Settings shows Appearance, Windows 3.11, System, Profiles, Desktops, Applications, Data and Shortcuts sections",
    settingsSections.join(", "),
  );
  const settingsShortcutText =
    (await page.locator(".settings-shortcuts").textContent()) ?? "";
  const settingsShortcutCount = await page
    .locator(".settings-shortcut")
    .count();
  check(
    settingsShortcutCount >= 12 &&
      settingsShortcutText.includes("Ctrl+Shift+C") &&
      settingsShortcutText.includes("Alt+Tab") &&
      settingsShortcutText.includes("Alt+Q"),
    "Settings lists keyboard shortcuts",
  );
  const settingsClockText =
    (await page.locator(".settings-clock").textContent()) ?? "";
  check(
    /\d{4}/.test(settingsClockText) && settingsClockText.includes(":"),
    "Settings shows the current date and time",
    settingsClockText,
  );
  check(
    (await page.locator(".settings-theme-select").inputValue()) === "beige",
    "Beige is the default theme",
  );

  const readDesktopBg = () =>
    page
      .locator(".wm-desktop")
      .evaluate((element) => getComputedStyle(element).backgroundColor);

  await page.locator(".settings-theme-select").selectOption("classic");
  check(
    (await readDesktopBg()) === "rgb(128, 128, 128)",
    "Classic Gray theme changes the desktop",
  );
  await page.locator('.settings-wallpaper[data-wallpaper="#008080"]').click();
  check(
    (await readDesktopBg()) === "rgb(0, 128, 128)",
    "Wallpaper preset changes the desktop",
  );
  await page.locator('.settings-accent[data-accent="#ff0000"]').click();
  const activeTitlebarBg = await page
    .locator(".wm-window-active .wm-titlebar")
    .evaluate((element) => getComputedStyle(element).backgroundColor);
  check(
    activeTitlebarBg === "rgb(255, 0, 0)",
    "Accent color changes the active titlebar",
    activeTitlebarBg,
  );
  const appearanceStored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("deskweb.settings.v3") ?? "{}"),
  );
  check(
    appearanceStored.theme === "classic" &&
      appearanceStored.wallpaper === "#008080" &&
      appearanceStored.accent === "#ff0000",
    "Appearance settings are stored in localStorage",
  );

  await page.locator('.settings-start-mode[value="gui"]').check();
  const startModeStored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("deskweb.settings.v3") ?? "{}"),
  );
  check(
    startModeStored.startMode === "gui",
    "GUI start mode is stored in localStorage",
  );

  await openViaStart("notepad");
  const windowsBeforeLayoutReset = await page.locator(".wm-window").count();
  check(
    windowsBeforeLayoutReset === 2,
    "two windows are open before the layout reset",
  );
  const layoutResetButton = page.locator(".settings-reset-layout");
  const layoutResetConfirm = page.locator(
    '.settings-confirm[data-confirm="layout"]',
  );
  await layoutResetButton.click();
  check(
    await layoutResetConfirm.isVisible(),
    "Window layout reset asks for in-window confirmation",
  );
  await layoutResetConfirm.locator(".settings-confirm-no").click();
  check(
    (await layoutResetConfirm.isHidden()) &&
      (await page.locator(".wm-window").count()) === windowsBeforeLayoutReset,
    "Cancelling the layout reset keeps the windows",
  );
  await layoutResetButton.click();
  await layoutResetConfirm.locator(".settings-confirm-yes").click();
  await page.waitForSelector("#boot-screen", { timeout: 10_000 });
  await skipBootToGui();
  check(
    (await page.locator(".wm-window").count()) === 0,
    "Resetting the layout removes saved windows on reload",
  );
  check(
    (await page.locator("#wm").isVisible()) &&
      (await page.locator("#shell-host").isHidden()),
    "GUI start mode opens the desktop automatically after boot",
  );
  check(
    (await readDesktopBg()) === "rgb(0, 128, 128)",
    "Wallpaper is restored after reload",
  );
  const restoredAccent = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue("--color-accent")
      .trim(),
  );
  check(
    restoredAccent === "#ff0000",
    "Accent color is restored after reload",
    restoredAccent,
  );

  await openViaStart("settings");
  check(
    (await page.locator('.settings-start-mode[value="gui"]').isChecked()) ===
      true,
    "GUI start mode is restored in Settings",
  );
  await page.locator('.settings-start-mode[value="dos"]').check();
  await page.locator(".settings-theme-select").selectOption("beige");
  await page.locator('.settings-wallpaper[data-wallpaper="auto"]').click();
  await page.locator('.settings-accent[data-accent="#000080"]').click();
  const defaultsStored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("deskweb.settings.v3") ?? "{}"),
  );
  check(
    defaultsStored.theme === "beige" &&
      defaultsStored.wallpaper === "auto" &&
      defaultsStored.accent === "#000080" &&
      defaultsStored.startMode === "dos",
    "Settings restores the default look and DOS start mode",
  );
  check(
    (await readDesktopBg()) === "rgb(195, 176, 145)",
    "Default beige desktop returns",
  );
  await closeAllWindows();

  await openViaStart("notepad");
  await openViaStart("terminal");
  const restoredNotepad = windowByTitle("Notepad");
  const restoredTerminal = windowByTitle("Terminal");
  const restoredNotepadBar = await restoredNotepad
    .locator(".wm-titlebar")
    .boundingBox();
  if (!restoredNotepadBar) {
    throw new Error("Restored Notepad geometry is unavailable");
  }
  const savedNotepadBox = await restoredNotepad.boundingBox();
  const savedTerminalBox = await restoredTerminal.boundingBox();
  await page.mouse.move(
    restoredNotepadBar.x + restoredNotepadBar.width / 2,
    restoredNotepadBar.y + restoredNotepadBar.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    restoredNotepadBar.x + restoredNotepadBar.width / 2 + 70,
    restoredNotepadBar.y + restoredNotepadBar.height / 2 + 35,
    { steps: 4 },
  );
  await page.mouse.up();
  const notepadBeforeReload = await restoredNotepad.boundingBox();
  check(
    notepadBeforeReload !== null &&
      savedNotepadBox !== null &&
      savedTerminalBox !== null,
    "windows available before reload",
  );
  await sleep(450);

  await page.reload({ waitUntil: "load" });
  await skipBootToShell();
  check(
    await page.evaluate(
      () =>
        document.activeElement instanceof HTMLElement &&
        document.activeElement.matches("#shell-host .terminal-input"),
    ),
    "fullscreen shell regains keyboard focus after reload",
  );
  await page.keyboard.type("type persist.txt; echo __RELOAD_FILE__");
  await page.keyboard.press("Enter");
  await waitForMarker("__RELOAD_FILE__", 2);
  const reloadOutput = (await shellOutput.textContent()) ?? "";
  check(reloadOutput.includes("persisted"), "VFS file survives reload");

  await page.keyboard.type("win");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => {
    const wm = document.querySelector("#wm");
    return wm instanceof HTMLElement && !wm.hidden;
  });
  const reloadedTitles = await page.locator(".wm-title").allTextContents();
  check(
    reloadedTitles.includes("Notepad") && reloadedTitles.includes("Terminal"),
    "window layout is restored after reload",
    reloadedTitles.join(", "),
  );
  const reloadedNotepad = windowByTitle("Notepad");
  const reloadedTerminal = windowByTitle("Terminal");
  const reloadedRecentValues = await reloadedNotepad
    .locator(".notepad-recent option")
    .evaluateAll((options) => options.map((option) => option.value));
  check(
    reloadedRecentValues.includes("c:\\accept\\notepad.txt"),
    "Notepad recent files survive a reload",
    reloadedRecentValues.join(", "),
  );
  const reloadedNotepadBox = await reloadedNotepad.boundingBox();
  const reloadedTerminalBox = await reloadedTerminal.boundingBox();
  check(
    reloadedNotepadBox !== null &&
      notepadBeforeReload !== null &&
      Math.abs(reloadedNotepadBox.x - notepadBeforeReload.x) <= 1 &&
      Math.abs(reloadedNotepadBox.y - notepadBeforeReload.y) <= 1,
    "window position is restored after reload",
    `${JSON.stringify(notepadBeforeReload)} -> ${JSON.stringify(reloadedNotepadBox)}`,
  );
  check(
    reloadedTerminalBox !== null &&
      savedTerminalBox !== null &&
      Math.abs(reloadedTerminalBox.x - savedTerminalBox.x) <= 1 &&
      Math.abs(reloadedTerminalBox.y - savedTerminalBox.y) <= 1,
    "terminal window position is restored after reload",
  );

  // --- VFS backup download and restore ---
  await openViaStart("settings");
  const backupDownloadPromise = page.waitForEvent("download");
  await page.locator(".settings-backup-download").click();
  const backupDownload = await backupDownloadPromise;
  const backupPath = await backupDownload.path();
  check(
    backupDownload.suggestedFilename() === "deskweb-backup.json" &&
      backupPath !== null,
    "Settings downloads a VFS backup JSON file",
    backupDownload.suggestedFilename(),
  );

  await openViaStart("fm");
  const fmBackup = windowByTitle("File Manager");
  await fmBackup
    .locator('.fm-entry[data-name="DESKWEB"]')
    .waitFor({ timeout: 5_000 });
  await fmBackup.locator(".fm-name-input").fill("BACKUP_NEW.TXT");
  await fmBackup.locator(".fm-new-file").click();
  await fmBackup
    .locator('.fm-entry[data-name="BACKUP_NEW.TXT"]')
    .waitFor({ timeout: 5_000 });

  await page
    .locator(".taskbar-window-button")
    .filter({ hasText: "Settings" })
    .click();
  const backupChooserPromise = page.waitForEvent("filechooser");
  await page.locator(".settings-backup-restore").click();
  const backupChooser = await backupChooserPromise;
  await backupChooser.setFiles(backupPath);
  const backupConfirm = page.locator(
    '.settings-confirm[data-confirm="backup"]',
  );
  await backupConfirm.waitFor({ state: "visible", timeout: 5_000 });
  check(
    await backupConfirm.isVisible(),
    "Restore VFS from backup asks for overwrite confirmation",
  );
  await backupConfirm.locator(".settings-confirm-yes").click();
  await page.waitForSelector("#boot-screen", { timeout: 10_000 });
  await skipBootToShell();
  await runShellCommand("type BACKUP_NEW.TXT", "File not found");
  await runShellCommand("type persist.txt", "persisted");
  check(
    ((await shellOutput.textContent()) ?? "").includes("persisted"),
    "VFS restore from backup replaces the filesystem",
  );
  await page.keyboard.type("win");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => {
    const wm = document.querySelector("#wm");
    const host = document.querySelector("#shell-host");
    return (
      wm instanceof HTMLElement &&
      !wm.hidden &&
      host instanceof HTMLElement &&
      host.hidden
    );
  });
  pass("shell command: win returns to GUI after backup restore");

  // --- VFS reset (at the end: it replaces the filesystem with the factory seed) ---
  await openViaStart("settings");
  const vfsResetButton = page.locator(".settings-reset-vfs");
  const vfsResetConfirm = page.locator('.settings-confirm[data-confirm="vfs"]');
  await vfsResetButton.click();
  check(
    await vfsResetConfirm.isVisible(),
    "VFS reset asks for in-window confirmation",
  );
  await vfsResetConfirm.locator(".settings-confirm-no").click();
  check(
    await vfsResetConfirm.isHidden(),
    "Cancelling the VFS reset closes the confirmation",
  );
  await vfsResetButton.click();
  await vfsResetConfirm.locator(".settings-confirm-yes").click();
  await page.waitForSelector("#boot-screen", { timeout: 10_000 });
  await skipBootToShell();
  check(
    await page.locator("#shell-host").isVisible(),
    "VFS reset reloads and returns to the DOS shell",
  );
  await runShellCommand("type persist.txt", "File not found");
  await runShellCommand("type autoexec.bat", "@echo off");
  check(
    ((await shellOutput.textContent()) ?? "").includes("@echo off"),
    "Factory seed files are restored after the VFS reset",
  );

  await page.keyboard.type("win");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => {
    const wm = document.querySelector("#wm");
    const host = document.querySelector("#shell-host");
    return (
      wm instanceof HTMLElement &&
      !wm.hidden &&
      host instanceof HTMLElement &&
      host.hidden
    );
  });
  pass("shell command: win switches to GUI after the VFS reset");

  // --- RU/EN localization (live switch, no reload) -----------------------
  await openViaStart("settings");
  await page.locator(".settings-language-select").selectOption("ru");
  const russianStored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("deskweb.settings.v3") ?? "{}"),
  );
  check(
    russianStored.language === "ru",
    "Russian language choice is stored in localStorage",
  );
  check(
    (await page.locator(".settings-title").textContent()) === "Настройки",
    "Settings title switches to Russian without a reload",
  );
  check(
    (await page.locator(".settings-heading").first().textContent()) ===
      "Оформление",
    "Settings section headings switch to Russian without a reload",
  );
  await page.locator(".taskbar-start").click();
  check(
    (await page
      .locator('.start-menu-item[data-app-id="notepad"]')
      .textContent()) === "Блокнот",
    "Start menu application labels are translated into Russian",
  );
  check(
    (await page
      .locator('.start-menu-item[data-action="shutdown"]')
      .textContent()) === "Завершение работы",
    "Start menu actions are translated into Russian",
  );
  await page.locator('.start-menu-item[data-app-id="notepad"]').click();
  check(
    (await windowByTitle("Блокнот").count()) === 1,
    "Application window titles switch to Russian without a reload",
  );

  // Return to English so the remaining scenarios run with the stock strings.
  await page.locator(".settings-language-select").selectOption("en");
  const englishStored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("deskweb.settings.v3") ?? "{}"),
  );
  check(englishStored.language === "en", "Switching back to English is stored");
  check(
    (await page.locator(".settings-title").textContent()) === "Settings",
    "Settings title returns to English without a reload",
  );
  check(
    (await windowByTitle("Notepad").count()) === 1,
    "Application window titles return to English without a reload",
  );
  await page.locator(".taskbar-start").click();
  check(
    (await page
      .locator('.start-menu-item[data-app-id="notepad"]')
      .textContent()) === "Notepad",
    "Start menu labels return to English after the language switch",
  );
  await page.keyboard.press("Escape");

  await page.locator(".taskbar-start").click();
  await page.locator('.start-menu-item[data-action="shutdown"]').click();
  await page.waitForFunction(() => {
    const wm = document.querySelector("#wm");
    const host = document.querySelector("#shell-host");
    return (
      wm instanceof HTMLElement &&
      wm.hidden &&
      host instanceof HTMLElement &&
      !host.hidden
    );
  });
  check(
    (await page.locator(".wm-window").count()) === 0,
    "Shutdown closes all windows and hides the WM",
  );
  check(
    await page.evaluate(
      () =>
        document.activeElement instanceof HTMLElement &&
        document.activeElement.matches("#shell-host .terminal-input"),
    ),
    "shell input is focused after Shutdown",
  );
  check(
    ((await shellOutput.textContent()) ?? "").includes(
      "Type 'exit' to power off DeskWeb.",
    ),
    "DOS shell explains how to power off",
  );
  await page.keyboard.type("ver; echo __AFTER_SHUTDOWN__");
  await page.keyboard.press("Enter");
  await waitForMarker("__AFTER_SHUTDOWN__", 2);
  check(
    ((await shellOutput.textContent()) ?? "").includes("DeskWeb 1.5.0 «Amber»"),
    "fullscreen shell works again after Shutdown",
  );
  await page.keyboard.type("exit");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#halt", { timeout: 5_000 });
  check(
    (await page.locator("#halt").textContent())?.includes("System halted.") ??
      false,
    "fullscreen exit powers off the emulated system",
  );
  check(
    await page.locator("#shell-host").isHidden(),
    "fullscreen shell is hidden after power off",
  );

  await sleep(150);
  check(
    consoleErrors.length === 0,
    "no console errors during the typical scenario",
    consoleErrors.join(" | "),
  );

  // A fresh page registers an application through the public SDK host queue
  // before the boot module runs; it must appear in the Start menu and open.
  const sdkContext = await browser.newContext({ viewport: VIEWPORT });
  const sdkPage = await sdkContext.newPage();
  try {
    await sdkPage.addInitScript(() => {
      window.DeskWeb = {
        apps: [
          {
            id: "hello-sdk",
            title: "Hello SDK",
            icon: "★",
            defaultSize: { w: 320, h: 200 },
            singleton: true,
            create(ctx) {
              const root = document.createElement("div");
              root.className = "app-root app-hello-sdk";
              const message = document.createElement("p");
              message.className = "sdk-hello-message";
              message.textContent = "Hello from an external SDK app.";
              const fileInfo = document.createElement("p");
              fileInfo.className = "sdk-hello-file";
              const button = document.createElement("button");
              button.type = "button";
              button.className = "app-button sdk-hello-button";
              button.textContent = "Hello!";
              button.addEventListener("click", () => {
                const next = ctx.storage.get("count", 0) + 1;
                ctx.storage.set("count", next);
                void ctx.dialogs.alert({
                  title: "Hello SDK",
                  message: `Hello #${next}`,
                });
              });
              const writeButton = document.createElement("button");
              writeButton.type = "button";
              writeButton.className = "app-button sdk-write-button";
              writeButton.textContent = "Save binary";
              writeButton.addEventListener("click", async () => {
                const result = await ctx.vfs.writeBinary(
                  "C:\\SDK.BIN",
                  new Uint8Array([1, 2, 3, 4]),
                  { mime: "application/x-sdk" },
                );
                fileInfo.textContent = result.ok ? "saved:4" : "saved:error";
              });
              root.append(message, fileInfo, button, writeButton);
              return {
                root,
                onArgs(args) {
                  const path =
                    typeof args === "object" &&
                    args !== null &&
                    typeof args.path === "string"
                      ? args.path
                      : "";
                  if (!path) {
                    return;
                  }
                  void ctx.vfs.readBinary(path).then((result) => {
                    fileInfo.textContent = result.ok
                      ? `bytes:${Array.from(new Uint8Array(result.value)).join(",")}`
                      : `error:${result.error.code}`;
                  });
                },
              };
            },
          },
        ],
      };
    });
    await sdkPage.goto(BASE_URL, { waitUntil: "load" });
    await sdkPage.waitForFunction(
      () =>
        document
          .querySelector("#boot-screen")
          ?.textContent?.includes("ULS 0.5.3") ?? false,
      undefined,
      { timeout: 10_000 },
    );
    await sdkPage.keyboard.press("x");
    await sdkPage.waitForFunction(
      () =>
        document
          .querySelector("#boot-screen")
          ?.textContent?.includes("Press ENTER to continue...") ?? false,
      undefined,
      { timeout: 10_000 },
    );
    await sdkPage.keyboard.press("Enter");
    await sdkPage.waitForFunction(() => {
      const input = document.querySelector("#shell-host .terminal-input");
      return input instanceof HTMLElement;
    });
    await sdkPage.locator("#shell-host .terminal-input").fill("win");
    await sdkPage.keyboard.press("Enter");
    await sdkPage.waitForFunction(() => {
      const wm = document.querySelector("#wm");
      return wm instanceof HTMLElement && !wm.hidden;
    });
    await sdkPage.locator(".taskbar-start").click();
    check(
      (await sdkPage.locator('[data-app-id="hello-sdk"]').count()) === 1,
      "external SDK app appears in the Start menu",
    );
    await sdkPage.locator('[data-app-id="hello-sdk"]').click();
    await sdkPage.waitForSelector(".wm-window .app-hello-sdk");
    check(
      (
        (await sdkPage.locator(".sdk-hello-message").textContent()) ?? ""
      ).includes("Hello from an external SDK app."),
      "external SDK app opens a window with its own UI",
    );
    await sdkPage.locator(".sdk-hello-button").click();
    await sdkPage.waitForSelector(".deskweb-dialog-overlay");
    check(
      (
        (await sdkPage.locator(".deskweb-dialog-message").textContent()) ?? ""
      ).includes("Hello #1"),
      "external SDK app can use AppContext services",
    );
    await sdkPage.locator(".deskweb-dialog-ok").click();
    await sdkPage.locator(".sdk-write-button").click();
    await sdkPage.waitForFunction(
      () =>
        document.querySelector(".sdk-hello-file")?.textContent === "saved:4",
    );
    pass("external SDK app writes a binary file to the VFS");
    await sdkPage.locator(".taskbar-start").click();
    await sdkPage.locator('.start-menu-item[data-app-id="fm"]').click();
    await sdkPage.waitForSelector(".wm-window .app-fm");
    await sdkPage
      .locator('.fm-entry[data-name="SDK.BIN"]')
      .click({ button: "right" });
    await sdkPage
      .locator(".fm-menu-item")
      .filter({ hasText: "Open With" })
      .click();
    await sdkPage.locator(".fm-dialog-app").selectOption("hello-sdk");
    await sdkPage.locator(".fm-dialog-ok").click();
    await sdkPage.waitForFunction(() =>
      (document.querySelector(".sdk-hello-file")?.textContent ?? "").includes(
        "bytes:1,2,3,4",
      ),
    );
    pass("external SDK app opens a binary file from File Manager");

    // Reload immediately after the write: the synchronous pagehide snapshot
    // must preserve the last change even though the IndexedDB write is
    // debounced.
    await sdkPage.reload({ waitUntil: "load" });
    await sdkPage.waitForFunction(
      () =>
        document
          .querySelector("#boot-screen")
          ?.textContent?.includes("ULS 0.5.3") ?? false,
      undefined,
      { timeout: 10_000 },
    );
    await sdkPage.keyboard.press("x");
    await sdkPage.waitForFunction(
      () =>
        document
          .querySelector("#boot-screen")
          ?.textContent?.includes("Press ENTER to continue...") ?? false,
      undefined,
      { timeout: 10_000 },
    );
    await sdkPage.keyboard.press("Enter");
    await sdkPage.waitForFunction(() => {
      const input = document.querySelector("#shell-host .terminal-input");
      return input instanceof HTMLElement;
    });
    await sdkPage.locator("#shell-host .terminal-input").fill("win");
    await sdkPage.keyboard.press("Enter");
    await sdkPage.waitForFunction(() => {
      const wm = document.querySelector("#wm");
      return wm instanceof HTMLElement && !wm.hidden;
    });
    await sdkPage.locator(".taskbar-start").click();
    await sdkPage.locator('.start-menu-item[data-app-id="fm"]').click();
    await sdkPage.waitForSelector(".wm-window .app-fm");
    await sdkPage
      .locator('.fm-entry[data-name="SDK.BIN"]')
      .click({ button: "right" });
    await sdkPage
      .locator(".fm-menu-item")
      .filter({ hasText: "Open With" })
      .click();
    await sdkPage.locator(".fm-dialog-app").selectOption("hello-sdk");
    await sdkPage.locator(".fm-dialog-ok").click();
    await sdkPage.waitForFunction(() =>
      (document.querySelector(".sdk-hello-file")?.textContent ?? "").includes(
        "bytes:1,2,3,4",
      ),
    );
    pass("binary file and external SDK app survive a page reload");
  } finally {
    await sdkContext.close();
  }

  // --- 1.1 applications: .dapp install/launch, permissions, sandbox, reload,
  //     URL install and profile isolation ---
  {
    const dappContext = await browser.newContext({ viewport: VIEWPORT });
    const dappPage = await dappContext.newPage();
    const dappErrors = [];
    dappPage.on("console", (message) => {
      if (message.type() === "error") {
        dappErrors.push(`console: ${message.text()}`);
      }
    });
    dappPage.on("pageerror", (error) => {
      dappErrors.push(`pageerror: ${error.message}`);
    });

    const makeDappJson = (id, title, version, permissions, html) =>
      JSON.stringify({
        schema: "deskweb.dapp",
        version: 1,
        manifest: {
          id,
          title,
          version,
          icon: "📦",
          permissions,
          entry: "app/index.html",
        },
        files: { "app/index.html": html },
      });
    const fileAppHtml = [
      "<!doctype html><html><body>",
      "<h1>Sandbox E2E</h1>",
      '<button id="read-test" type="button">Read</button>',
      '<pre id="read-out">starting</pre>',
      '<button id="storage-test" type="button">Storage</button>',
      '<pre id="storage-out">idle</pre>',
      "<script>",
      "(() => {",
      'const out = document.getElementById("read-out");',
      "const sep = String.fromCharCode(92);",
      'const path = ["C:", "DESKWEB", "DOCS", "README.TXT"].join(sep);',
      "async function read() {",
      'try { const r = await window.deskweb.request("vfs.readFile", { path });',
      'out.textContent = r.ok && r.value.includes("DeskWeb") ? "vfs:ok" : "vfs:error";',
      '} catch (error) { out.textContent = "vfs:" + (error.code || "error"); }',
      "}",
      'document.getElementById("read-test").addEventListener("click", read);',
      'document.getElementById("storage-test").addEventListener("click", async () => {',
      'try { await window.deskweb.request("storage.get", { key: "x", fallback: null });',
      'document.getElementById("storage-out").textContent = "storage:allowed";',
      '} catch (error) { document.getElementById("storage-out").textContent = "storage:" + (error.code || "error"); }',
      "});",
      "read();",
      "})();",
      "</script></body></html>",
    ].join("");
    const fileAppJson = makeDappJson(
      "sandbox-e2e",
      "Sandbox E2E",
      "1.0.0",
      ["vfs.read", "storage", "network"],
      fileAppHtml,
    );
    const urlAppJson = makeDappJson(
      "sandbox-url",
      "Sandbox URL",
      "1.0.0",
      [],
      '<!doctype html><html><body><h1 id="url-heading">URL App</h1><script>document.body.dataset.ready="1";</script></body></html>',
    );
    const urlDapp = new URL("fixtures/sandbox-url.dapp", BASE_URL).href;
    let urlDappRequests = 0;
    await dappPage.route("**/fixtures/sandbox-url.dapp", async (route) => {
      urlDappRequests += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: urlAppJson,
      });
    });

    const dappWindowByTitle = (title) => {
      const pattern = new RegExp(`^${escapeRegExp(title)}$`);
      return dappPage.locator(".wm-window").filter({
        has: dappPage.locator(".wm-title", { hasText: pattern }),
      });
    };
    const dappWindowButton = (title) =>
      dappPage.locator(".taskbar-window-button").filter({ hasText: title });
    const bootToDappGui = async () => {
      await dappPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("ULS 0.5.3") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await dappPage.keyboard.press("x");
      await dappPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("Press ENTER to continue...") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await dappPage.keyboard.press("Enter");
      await dappPage.waitForFunction(() => {
        const host = document.querySelector("#shell-host");
        return host instanceof HTMLElement && !host.hidden;
      });
      await dappPage.locator("#shell-host .terminal-input").fill("win");
      await dappPage.keyboard.press("Enter");
      await dappPage.waitForFunction(() => {
        const wm = document.querySelector("#wm");
        return wm instanceof HTMLElement && !wm.hidden;
      });
    };
    const openDappSettings = async () => {
      await dappPage.locator(".taskbar-start").click();
      await dappPage
        .locator('.start-menu-item[data-app-id="settings"]')
        .click();
      await dappPage.waitForSelector(".wm-window .app-settings");
      await dappPage.waitForFunction(() => {
        const button = document.querySelector(".settings-dapps-file-button");
        return button instanceof HTMLButtonElement && !button.disabled;
      });
    };
    const switchDappWindow = async (title) => {
      await dappWindowButton(title).click();
      await sleep(80);
    };

    try {
      await dappPage.goto(BASE_URL, { waitUntil: "load" });
      await bootToDappGui();
      await openDappSettings();
      check(
        (await dappPage.locator('[data-settings-section="dapps"]').count()) ===
          1,
        "Settings exposes the .dapp applications section",
      );

      await dappPage.locator(".settings-dapps-file").setInputFiles({
        name: "sandbox-e2e.dapp",
        mimeType: "application/json",
        buffer: Buffer.from(fileAppJson),
      });
      const fileCard = dappPage.locator(
        '.settings-dapp[data-app-id="sandbox-e2e"]',
      );
      await fileCard.waitFor({ timeout: 8_000 });
      check(
        (await fileCard.locator(".settings-dapp-name").textContent()) ===
          "Sandbox E2E",
        "Settings installs a .dapp package from a local file",
      );
      const permissionBoxes = fileCard.locator(
        ".settings-dapp-permission-checkbox",
      );
      check(
        (await permissionBoxes.count()) === 3 &&
          (await permissionBoxes.evaluateAll((boxes) =>
            boxes.every(
              (box) => box instanceof HTMLInputElement && !box.checked,
            ),
          )),
        ".dapp permissions start ungranted and are listed in Settings",
      );

      await fileCard.locator(".settings-dapps-open").click();
      const sandboxFrame = dappPage
        .frameLocator("iframe.dapp-sandbox-frame")
        .first();
      const readOut = sandboxFrame.locator("#read-out");
      await readOut.waitFor({ timeout: 8_000 });
      await sandboxFrame
        .locator("#read-out", { hasText: "vfs:permission-denied" })
        .waitFor({ timeout: 8_000 });
      pass(".dapp RPC read is denied before a permission is granted");

      await sandboxFrame.locator("#storage-test").click();
      await sandboxFrame
        .locator("#storage-out", { hasText: "storage:permission-denied" })
        .waitFor({ timeout: 8_000 });
      pass(".dapp storage service is denied without its permission");

      const frameHandle = await dappPage
        .locator("iframe.dapp-sandbox-frame")
        .first()
        .elementHandle();
      const sandbox = await frameHandle?.contentFrame();
      check(Boolean(sandbox), ".dapp iframe exposes a Playwright frame");
      const isolation = await sandbox.evaluate(() => {
        let parentDocumentReachable = true;
        try {
          void parent.document.body;
        } catch {
          parentDocumentReachable = false;
        }
        let hostLocalStorageReachable = true;
        try {
          localStorage.getItem("deskweb.settings.v3");
        } catch {
          hostLocalStorageReachable = false;
        }
        return {
          origin: location.origin,
          parentDocumentReachable,
          hostLocalStorageReachable,
        };
      });
      check(
        isolation.origin === "null" &&
          isolation.parentDocumentReachable === false &&
          isolation.hostLocalStorageReachable === false,
        ".dapp iframe has an opaque origin and no host DOM/localStorage access",
        JSON.stringify(isolation),
      );
      check(
        (await dappPage
          .locator("iframe.dapp-sandbox-frame")
          .first()
          .getAttribute("sandbox")) === "allow-scripts",
        ".dapp iframe uses sandbox=allow-scripts without allow-same-origin",
      );

      await switchDappWindow("Settings");
      const vfsBox = dappPage.locator(
        '.settings-dapp[data-app-id="sandbox-e2e"] .settings-dapp-permission-checkbox[data-permission="vfs.read"]',
      );
      await vfsBox.check();
      await dappPage.waitForFunction(() => {
        const box = document.querySelector(
          '.settings-dapp[data-app-id="sandbox-e2e"] .settings-dapp-permission-checkbox[data-permission="vfs.read"]',
        );
        return box instanceof HTMLInputElement && box.checked;
      });
      await switchDappWindow("Sandbox E2E");
      await sandboxFrame.locator("#read-test").click();
      await sandboxFrame
        .locator("#read-out", { hasText: "vfs:ok" })
        .waitFor({ timeout: 8_000 });
      pass("granting vfs.read in Settings enables the next sandbox RPC call");

      await switchDappWindow("Settings");
      await dappPage
        .locator(
          '.settings-dapp[data-app-id="sandbox-e2e"] .settings-dapp-permission-checkbox[data-permission="vfs.read"]',
        )
        .uncheck();
      await switchDappWindow("Sandbox E2E");
      await sandboxFrame.locator("#read-test").click();
      await sandboxFrame
        .locator("#read-out", { hasText: "vfs:permission-denied" })
        .waitFor({ timeout: 8_000 });
      pass("revoking vfs.read immediately denies the next RPC call");

      await switchDappWindow("Settings");
      await dappPage
        .locator(
          '.settings-dapp[data-app-id="sandbox-e2e"] .settings-dapp-permission-checkbox[data-permission="vfs.read"]',
        )
        .check();
      await dappPage.locator(".settings-dapps-url").fill(urlDapp);
      await dappPage.locator(".settings-dapps-url-button").click();
      await dappPage
        .locator('.settings-dapp[data-app-id="sandbox-url"]')
        .waitFor({ timeout: 8_000 });
      check(
        urlDappRequests === 1,
        "Settings installs a .dapp package from a URL",
      );

      await dappPage.reload({ waitUntil: "load" });
      await bootToDappGui();
      await dappPage.locator(".taskbar-start").click();
      const startSandbox = dappPage.locator(
        '.start-menu-item[data-app-id="sandbox-e2e"]',
      );
      const startUrl = dappPage.locator(
        '.start-menu-item[data-app-id="sandbox-url"]',
      );
      check(
        (await startSandbox.count()) === 1 && (await startUrl.count()) === 1,
        "installed .dapp applications remain in the Start menu after reload",
      );
      await startSandbox.click();
      const reloadedFrame = dappPage
        .frameLocator("iframe.dapp-sandbox-frame")
        .first();
      await reloadedFrame.locator("#read-out").waitFor({ timeout: 8_000 });
      await reloadedFrame.locator("#read-test").click();
      await reloadedFrame
        .locator("#read-out", { hasText: "vfs:ok" })
        .waitFor({ timeout: 8_000 });
      pass("sandbox app, package and granted permission survive a reload");

      await openDappSettings();
      const profileSettings = dappWindowByTitle("Settings");
      await profileSettings
        .locator(".settings-profile-name")
        .fill("Apps Second");
      await profileSettings.locator(".settings-profile-create-button").click();
      const profileSelect2 = profileSettings.locator(
        ".settings-profile-select",
      );
      const secondProfile = await profileSelect2
        .locator("option")
        .filter({ hasText: "Apps Second" })
        .getAttribute("value");
      await profileSelect2.selectOption(secondProfile);
      await bootToDappGui();
      await openDappSettings();
      check(
        (await dappPage.locator(".settings-dapp").count()) === 0 &&
          (
            (await dappPage.locator(".settings-dapps-empty").textContent()) ??
            ""
          ).includes("No applications installed yet"),
        "another profile does not see installed .dapp applications",
      );
      await dappWindowByTitle("Settings")
        .locator(".settings-profile-select")
        .selectOption("default");
      await bootToDappGui();
      await openDappSettings();
      check(
        (await dappPage
          .locator('.settings-dapp[data-app-id="sandbox-e2e"]')
          .count()) === 1 &&
          (await dappPage
            .locator(
              '.settings-dapp[data-app-id="sandbox-e2e"] .settings-dapp-permission-checkbox[data-permission="vfs.read"]',
            )
            .isChecked()),
        "switching back restores the first profile's app and permission grant",
      );
      check(
        dappErrors.length === 0,
        "The 1.1 .dapp scenario produces no console errors",
        dappErrors.join(" | "),
      );
    } finally {
      await dappContext.close();
    }
  }

  // --- 0.12 workspace: profiles, session restore, search, drag-and-drop ---
  {
    const workspaceContext = await browser.newContext({ viewport: VIEWPORT });
    const wsPage = await workspaceContext.newPage();
    const wsErrors = [];
    wsPage.on("console", (message) => {
      if (message.type() === "error") {
        wsErrors.push(`console: ${message.text()}`);
      }
    });
    wsPage.on("pageerror", (error) => {
      wsErrors.push(`pageerror: ${error.message}`);
    });

    const waitBootShell = async () => {
      await wsPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("ULS 0.5.3") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await wsPage.keyboard.press("x");
      await wsPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("Press ENTER to continue...") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await wsPage.keyboard.press("Enter");
      await wsPage.waitForFunction(() => {
        const input = document.querySelector("#shell-host .terminal-input");
        return input instanceof HTMLElement;
      });
    };
    const shellRun = async (command) => {
      const input = wsPage.locator("#shell-host .terminal-input");
      await input.fill(command);
      await input.press("Enter");
    };
    const enterGui = async () => {
      await shellRun("win");
      await wsPage.waitForFunction(() => {
        const wm = document.querySelector("#wm");
        return wm instanceof HTMLElement && !wm.hidden;
      });
    };
    const openApp = async (appId) => {
      await wsPage.locator(".taskbar-start").click();
      await wsPage.locator(`.start-menu-item[data-app-id="${appId}"]`).click();
    };
    const settingsWindow = () =>
      wsPage.locator(".wm-window").filter({
        has: wsPage.locator(".app-settings"),
      });

    try {
      await wsPage.goto(BASE_URL);
      await waitBootShell();
      await shellRun("echo workspace-data > C:\\WORK.TXT");
      await wsPage.waitForTimeout(150);
      await shellRun("type C:\\WORK.TXT");
      await wsPage.waitForFunction(() =>
        (
          document.querySelector("#shell-host .terminal-output")?.textContent ??
          ""
        ).includes("workspace-data"),
      );
      await enterGui();

      await openApp("search");
      const searchWindow = wsPage.locator(".wm-window").filter({
        has: wsPage.locator(".app-search"),
      });
      const searchInput = searchWindow.locator(".search-input");
      await searchInput.waitFor();
      await searchInput.fill("work");
      const fileResult = searchWindow
        .locator('.search-result[data-kind="file"]')
        .filter({ hasText: "WORK.TXT" });
      await fileResult.first().waitFor({ timeout: 8_000 });
      check((await fileResult.count()) >= 1, "Global search finds a VFS file");
      await fileResult.first().click();
      await wsPage.waitForFunction(
        () =>
          document.querySelector(".wm-window .notepad-editor")?.value ===
          "workspace-data",
        undefined,
        { timeout: 8_000 },
      );
      pass("Global search opens the selected file in Notepad");

      await searchInput.fill("dir");
      const commandResult = searchWindow
        .locator('.search-result[data-kind="command"]')
        .filter({ hasText: "dir" });
      await commandResult.first().waitFor({ timeout: 8_000 });
      check(
        (await commandResult.count()) >= 1,
        "Global search finds a shell command",
      );
      await commandResult.first().click();
      await wsPage.waitForFunction(
        () =>
          (
            document.querySelector(".wm-window .app-terminal .terminal-input")
              ?.value ?? ""
          ).includes("dir"),
        undefined,
        { timeout: 8_000 },
      );
      pass("Choosing a shell command inserts it into Terminal");

      await wsPage.reload({ waitUntil: "load" });
      await waitBootShell();
      await enterGui();
      await wsPage.waitForSelector(".wm-window .app-notepad", {
        timeout: 8_000,
      });
      check(
        (await wsPage
          .locator(".wm-window .notepad-editor")
          .first()
          .inputValue()) === "workspace-data",
        "Session restore reopens Notepad with its file",
      );
      check(
        (
          await wsPage.locator(".wm-window .notepad-path").first().inputValue()
        ).toUpperCase() === "C:\\WORK.TXT",
        "Session restore keeps the file path argument",
      );

      await openApp("settings");
      const firstSettings = settingsWindow();
      await firstSettings.locator(".settings-profile-name").fill("Second");
      await firstSettings.locator(".settings-profile-create-button").click();
      const profileSelect = firstSettings.locator(".settings-profile-select");
      const secondProfileValue = await profileSelect
        .locator("option")
        .filter({ hasText: "Second" })
        .getAttribute("value");
      await profileSelect.selectOption(secondProfileValue);
      await wsPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("ULS 0.5.3") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await waitBootShell();
      await enterGui();
      check(
        (await wsPage.locator(".wm-window .app-notepad").count()) === 0,
        "A second profile does not restore the first profile's windows",
      );
      await openApp("fm");
      await wsPage.waitForSelector(".wm-window .app-fm", {
        timeout: 8_000,
      });
      check(
        (await wsPage
          .locator('.wm-window .fm-entry[data-name="WORK.TXT"]')
          .count()) === 0,
        "A second profile does not see the first profile's files",
      );

      await openApp("settings");
      const secondSettings = settingsWindow();
      await secondSettings
        .locator(".settings-profile-select")
        .selectOption("default");
      await wsPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("ULS 0.5.3") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await waitBootShell();
      await enterGui();
      await wsPage.waitForSelector(".wm-window .app-notepad", {
        timeout: 8_000,
      });
      check(
        (await wsPage
          .locator(".wm-window .notepad-editor")
          .first()
          .inputValue()) === "workspace-data",
        "Switching back restores the first profile's session",
      );

      await openApp("fm");
      await wsPage.waitForSelector(".wm-window .app-fm", {
        timeout: 8_000,
      });
      await wsPage.locator(".wm-window .fm-name-input").fill("DROP.TXT");
      await wsPage.locator(".wm-window .fm-new-file").click();
      const dropRow = wsPage.locator(
        '.wm-window .fm-entry[data-name="DROP.TXT"]',
      );
      await dropRow.waitFor({ timeout: 8_000 });
      const notepadWindow = wsPage
        .locator(".wm-window")
        .filter({ has: wsPage.locator(".app-notepad") })
        .first();
      const fmWindow = wsPage
        .locator(".wm-window")
        .filter({ has: wsPage.locator(".app-fm") })
        .first();
      const fmTitlebar = fmWindow.locator(".wm-titlebar");
      const fmTitlebarBox = await fmTitlebar.boundingBox();
      if (fmTitlebarBox) {
        await wsPage.mouse.move(
          fmTitlebarBox.x + fmTitlebarBox.width / 2,
          fmTitlebarBox.y + fmTitlebarBox.height / 2,
        );
        await wsPage.mouse.down();
        await wsPage.mouse.move(VIEWPORT.width - 330, 80, { steps: 6 });
        await wsPage.mouse.up();
      }
      await wsPage
        .locator(".taskbar-window-button")
        .filter({ hasText: "Notepad" })
        .click();
      await dropRow.dragTo(notepadWindow.locator(".notepad-editor"));
      await wsPage.waitForFunction(
        () =>
          (document.querySelector(".wm-window .notepad-path")?.value ?? "")
            .toUpperCase()
            .includes("DROP.TXT"),
        undefined,
        { timeout: 8_000 },
      );
      pass("Dragging a file from File Manager to Notepad opens it");

      await openApp("settings");
      const desktopSettings = settingsWindow();
      await desktopSettings.locator(".settings-desktop-name").fill("Design");
      await desktopSettings.locator(".settings-desktop-create-button").click();
      await wsPage
        .locator(".taskbar-desktop-button")
        .filter({ hasText: "Design" })
        .waitFor();
      check(
        (await wsPage.locator(".taskbar-desktop-button").count()) === 2,
        "Settings creates a second virtual desktop",
      );
      await wsPage
        .locator(".taskbar-desktop-button")
        .filter({ hasText: "Design" })
        .click();
      await wsPage.waitForTimeout(100);
      check(
        !(await notepadWindow.isVisible()),
        "A window belongs to its own virtual desktop",
      );
      await wsPage
        .locator('.taskbar-desktop-button[data-desktop-id="desktop-1"]')
        .click();
      await wsPage.waitForTimeout(100);
      check(
        await notepadWindow.isVisible(),
        "Switching back shows the original desktop's windows",
      );
      check(
        wsErrors.length === 0,
        "The 0.12 workspace scenario produces no console errors",
        wsErrors.join(" | "),
      );
    } finally {
      await workspaceContext.close();
    }
  }

  // --- 0.13 applications: Notepad tabs/Markdown, Paint layers/JPEG,
  // Calendar events and the Media Viewer ---
  {
    const appsContext = await browser.newContext({ viewport: VIEWPORT });
    const appPage = await appsContext.newPage();
    const appErrors = [];
    appPage.on("console", (message) => {
      if (message.type() === "error") {
        appErrors.push(`console: ${message.text()}`);
      }
    });
    appPage.on("pageerror", (error) => {
      appErrors.push(`pageerror: ${error.message}`);
    });

    const appBootShell = async () => {
      await appPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("ULS 0.5.3") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await appPage.keyboard.press("x");
      await appPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("Press ENTER to continue...") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await appPage.keyboard.press("Enter");
      await appPage.waitForFunction(() => {
        const input = document.querySelector("#shell-host .terminal-input");
        return input instanceof HTMLElement;
      });
    };
    const appShell = async (command) => {
      const input = appPage.locator("#shell-host .terminal-input");
      await input.fill(command);
      await input.press("Enter");
    };
    const appEnterGui = async () => {
      await appShell("win");
      await appPage.waitForFunction(() => {
        const wm = document.querySelector("#wm");
        return wm instanceof HTMLElement && !wm.hidden;
      });
    };
    const appStart = async (appId) => {
      await appPage.locator(".taskbar-start").click();
      await appPage.locator(`.start-menu-item[data-app-id="${appId}"]`).click();
    };
    const appWindow = (selector) =>
      appPage
        .locator(".wm-window")
        .filter({ has: appPage.locator(selector) })
        .first();
    const closeAppWindow = async (locator) => {
      await locator.locator(".wm-btn-close").click();
      await locator
        .waitFor({ state: "detached", timeout: 5_000 })
        .catch(() => undefined);
    };
    const pad = (value) => String(value).padStart(2, "0");

    const makeToneWav = () => {
      const sampleRate = 8000;
      const seconds = 2;
      const samples = sampleRate * seconds;
      const dataSize = samples * 2;
      const buffer = Buffer.alloc(44 + dataSize);
      buffer.write("RIFF", 0);
      buffer.writeUInt32LE(36 + dataSize, 4);
      buffer.write("WAVE", 8);
      buffer.write("fmt ", 12);
      buffer.writeUInt32LE(16, 16);
      buffer.writeUInt16LE(1, 20);
      buffer.writeUInt16LE(1, 22);
      buffer.writeUInt32LE(sampleRate, 24);
      buffer.writeUInt32LE(sampleRate * 2, 28);
      buffer.writeUInt16LE(2, 32);
      buffer.writeUInt16LE(16, 34);
      buffer.write("data", 36);
      buffer.writeUInt32LE(dataSize, 40);
      for (let index = 0; index < samples; index += 1) {
        const value = Math.round(
          Math.sin((index / sampleRate) * Math.PI * 2 * 440) * 0.2 * 32767,
        );
        buffer.writeInt16LE(value, 44 + index * 2);
      }
      return buffer;
    };

    try {
      await appPage.goto(BASE_URL);
      await appBootShell();
      await appShell("echo # Alpha heading > C:\\DESKWEB\\ALPHA.MD");
      await appShell("echo # Beta heading > C:\\DESKWEB\\BETA.MD");
      await appPage.waitForTimeout(150);
      await appEnterGui();

      // Notepad: two Markdown tabs, editing, saving and preview.
      await appStart("notepad");
      const notepadWindow = appWindow(".app-notepad");
      await notepadWindow.locator(".notepad-editor").waitFor();
      const openDocument = async (filePath) => {
        await notepadWindow.locator(".notepad-editor").click();
        await appPage.keyboard.press("Control+o");
        await notepadWindow.locator(".notepad-dialog-input").fill(filePath);
        await notepadWindow.locator(".notepad-dialog-ok").click();
        await notepadWindow
          .locator(".notepad-dialog-overlay")
          .waitFor({ state: "hidden", timeout: 5_000 });
      };
      await openDocument("C:\\DESKWEB\\ALPHA.MD");
      await openDocument("C:\\DESKWEB\\BETA.MD");
      await appPage.waitForFunction(
        () =>
          document.querySelectorAll(".wm-window .notepad-tab").length === 2 &&
          (document.querySelector(".wm-window .notepad-editor")?.value ?? "")
            .toString()
            .includes("Beta heading"),
        undefined,
        { timeout: 8_000 },
      );
      pass("Notepad opens two Markdown files in tabs");

      await notepadWindow.locator(".notepad-view-preview").click();
      await notepadWindow.locator(".notepad-preview h1").waitFor();
      check(
        (await notepadWindow.locator(".notepad-preview h1").textContent()) ===
          "Beta heading",
        "Markdown preview renders the active tab",
      );
      await notepadWindow.locator(".notepad-view-source").click();
      await notepadWindow.locator(".notepad-editor").fill("# Beta edited");
      await appPage.keyboard.press("Control+s");
      await appPage.waitForFunction(
        () =>
          document
            .querySelector(".wm-window .notepad-status")
            ?.textContent?.includes("Saved") ?? false,
        undefined,
        { timeout: 5_000 },
      );
      await notepadWindow
        .locator(".notepad-tab")
        .filter({ hasText: "ALPHA.MD" })
        .click();
      await notepadWindow.locator(".notepad-editor").fill("# Alpha edited");
      await appPage.keyboard.press("Control+s");
      await appPage.waitForFunction(
        () =>
          document
            .querySelector(".wm-window .notepad-status")
            ?.textContent?.includes("Saved") ?? false,
        undefined,
        { timeout: 5_000 },
      );
      await notepadWindow.locator(".notepad-view-preview").click();
      check(
        (await notepadWindow.locator(".notepad-preview h1").textContent()) ===
          "Alpha edited",
        "Markdown preview follows the source after saving",
      );
      await notepadWindow
        .locator(".notepad-tab")
        .filter({ hasText: "BETA.MD" })
        .click();
      await notepadWindow.locator(".notepad-view-preview").click();
      check(
        (await notepadWindow.locator(".notepad-preview h1").textContent()) ===
          "Beta edited",
        "The second Markdown tab keeps its own preview",
      );
      await closeAppWindow(notepadWindow);

      // Paint: drawing on two layers, visibility/order and JPEG export.
      await appStart("paint");
      const paintWindow = appWindow(".app-paint");
      const paintCanvas = paintWindow.locator(".paint-canvas");
      await paintCanvas.waitFor();
      const paintPoint = async (x, y) => {
        const box = await paintCanvas.boundingBox();
        if (!box) {
          throw new Error("Paint canvas has no layout box");
        }
        return {
          x: box.x + ((x + 0.5) * box.width) / 320,
          y: box.y + ((y + 0.5) * box.height) / 200,
        };
      };
      const paintLine = async (fromX, fromY, toX, toY) => {
        const from = await paintPoint(fromX, fromY);
        const to = await paintPoint(toX, toY);
        await appPage.mouse.move(from.x, from.y);
        await appPage.mouse.down();
        await appPage.mouse.move(to.x, to.y, { steps: 6 });
        await appPage.mouse.up();
      };
      const paintPixel = async (x, y) =>
        paintCanvas.evaluate(
          (element, point) => {
            const context = element.getContext("2d");
            if (!context) {
              return [];
            }
            return Array.from(
              context.getImageData(point.x, point.y, 1, 1).data,
            );
          },
          { x, y },
        );
      await paintWindow.locator('.paint-swatch[data-color="#ff0000"]').click();
      await paintLine(20, 20, 200, 20);
      await paintWindow.locator(".paint-layer-add").click();
      await paintWindow.locator('.paint-swatch[data-color="#0000ff"]').click();
      await paintLine(20, 20, 200, 20);
      check(
        (await paintWindow.locator(".paint-layer").count()) === 2,
        "Paint adds a second layer",
      );
      let pixel = await paintPixel(100, 20);
      check(
        Array.isArray(pixel) && pixel[2] === 255 && pixel[0] === 0,
        "The active upper layer covers the lower one",
        JSON.stringify(pixel),
      );
      await paintWindow
        .locator('.paint-layer[data-layer-id="layer-2"] .paint-layer-visible')
        .click();
      pixel = await paintPixel(100, 20);
      check(
        Array.isArray(pixel) && pixel[0] === 255 && pixel[2] === 0,
        "Hiding a layer changes the composite",
        JSON.stringify(pixel),
      );
      await paintWindow
        .locator('.paint-layer[data-layer-id="layer-2"] .paint-layer-visible')
        .click();
      await paintWindow.locator(".paint-layer-down").click();
      pixel = await paintPixel(100, 20);
      check(
        Array.isArray(pixel) && pixel[0] === 255 && pixel[2] === 0,
        "Moving a layer down changes the composite",
        JSON.stringify(pixel),
      );
      await paintWindow.locator(".paint-layer-up").click();
      await paintWindow.locator(".paint-format").selectOption("jpeg");
      check(
        (
          await paintWindow.locator(".paint-path").inputValue()
        ).toUpperCase() === "C:\\DESKWEB\\DOCS\\PAINT.JPG",
        "Choosing JPEG updates the default save path",
      );
      await paintWindow.locator(".paint-save").click();
      await appPage.waitForFunction(
        () =>
          document
            .querySelector(".wm-window .paint-status")
            ?.textContent?.includes("Saved") ?? false,
        undefined,
        { timeout: 5_000 },
      );
      pass("Paint draws on two layers and saves a JPEG");
      await closeAppWindow(paintWindow);

      // Calendar: create an event, keep one, edit and delete another.
      await appStart("clock");
      const clockWindow = appWindow(".app-clock");
      await clockWindow.locator(".clock-event-add").waitFor();
      const today = new Date();
      const eventDay = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() + 2,
      );
      const eventDate = `${eventDay.getFullYear()}-${pad(eventDay.getMonth() + 1)}-${pad(eventDay.getDate())}`;
      const addEvent = async (title) => {
        await clockWindow.locator(".clock-event-add").click();
        await clockWindow.locator(".clock-event-title").fill(title);
        await clockWindow.locator(".clock-event-date").fill(eventDate);
        await clockWindow.locator(".clock-event-time").fill("10:30");
        await clockWindow.locator(".clock-event-note").fill("Ship 0.13");
        await clockWindow.locator(".clock-event-save").click();
        await clockWindow
          .locator(".clock-event-open")
          .filter({ hasText: title })
          .waitFor({ timeout: 5_000 });
      };
      await addEvent("Release party");
      if (
        eventDay.getMonth() !== today.getMonth() ||
        eventDay.getFullYear() !== today.getFullYear()
      ) {
        await clockWindow.locator(".clock-next").click();
      }
      check(
        await clockWindow
          .locator(`.clock-day[data-date="${eventDate}"]`)
          .evaluate((element) =>
            element.classList.contains("clock-day-has-events"),
          ),
        "The month grid marks days with events",
      );
      await addEvent("Temp event");
      await clockWindow
        .locator(".clock-event-open")
        .filter({ hasText: "Temp event" })
        .click();
      await clockWindow.locator(".clock-event-title").fill("Temp event edited");
      await clockWindow.locator(".clock-event-save").click();
      await clockWindow
        .locator(".clock-event")
        .filter({ hasText: "Temp event edited" })
        .locator(".clock-event-delete")
        .click();
      await clockWindow.locator(".clock-dialog-ok").click();
      await clockWindow
        .locator(".clock-event")
        .filter({ hasText: "Temp event edited" })
        .waitFor({ state: "detached", timeout: 5_000 });
      check(
        (await clockWindow
          .locator(".clock-event-open")
          .filter({ hasText: "Release party" })
          .count()) === 1,
        "Calendar events can be edited and deleted",
      );
      await closeAppWindow(clockWindow);

      // Media Viewer: import host files, open via File Manager associations.
      const tonePath = join(tmpdir(), "TONE.WAV");
      writeFileSync(tonePath, makeToneWav());
      const gifPath = join(tmpdir(), "PIX.GIF");
      writeFileSync(
        gifPath,
        Buffer.from(
          "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
          "base64",
        ),
      );
      await appStart("fm");
      const fileManager = appWindow(".app-fm");
      await fileManager.locator(".fm-entry").first().waitFor();
      await fileManager
        .locator(".fm-import-input")
        .setInputFiles([gifPath, tonePath]);
      await fileManager
        .locator('.fm-entry[data-name="PIX.GIF"]')
        .waitFor({ timeout: 8_000 });
      await fileManager
        .locator('.fm-entry[data-name="TONE.WAV"]')
        .waitFor({ timeout: 8_000 });
      await fileManager.locator('.fm-entry[data-name="PIX.GIF"]').dblclick();
      const mediaWindow = appWindow(".app-media");
      const mediaImage = mediaWindow.locator(".media-image");
      await mediaImage.waitFor({ timeout: 8_000 });
      const imageSource = await mediaImage.getAttribute("src");
      check(
        imageSource?.startsWith("blob:") === true,
        "Media Viewer opens a GIF from File Manager via a Blob URL",
      );
      const transformBefore = await mediaImage.evaluate(
        (element) => element.style.transform,
      );
      await mediaWindow.locator(".media-zoom-in").click();
      const transformZoomed = await mediaImage.evaluate(
        (element) => element.style.transform,
      );
      check(
        transformZoomed.includes("scale(1.25)") &&
          transformZoomed !== transformBefore,
        "Media Viewer zoom changes the image scale",
      );
      await mediaWindow.locator(".media-rotate").click();
      check(
        (
          await mediaImage.evaluate((element) => element.style.transform)
        ).includes("rotate(90deg)"),
        "Media Viewer rotates the image",
      );
      await appPage
        .locator(".taskbar-window-button")
        .filter({ hasText: "File Manager" })
        .click();
      await fileManager.locator('.fm-entry[data-name="TONE.WAV"]').dblclick();
      await appPage.waitForFunction(
        () =>
          (
            document.querySelector(".wm-window .media-name")?.textContent ?? ""
          ).toUpperCase() === "TONE.WAV",
        undefined,
        { timeout: 8_000 },
      );
      const mediaAudio = mediaWindow.locator(".media-audio");
      check(
        (await mediaAudio.getAttribute("src"))?.startsWith("blob:") === true,
        "Media Viewer loads audio from a Blob URL",
      );
      await mediaWindow.locator(".media-play").click();
      const audioPlaying = await appPage
        .waitForFunction(
          () => {
            const audio = document.querySelector(".wm-window .media-audio");
            return (
              audio instanceof HTMLAudioElement &&
              (!audio.paused || audio.currentTime > 0.01 || audio.ended)
            );
          },
          undefined,
          { timeout: 5_000 },
        )
        .then(() => true)
        .catch(() => false);
      check(audioPlaying, "Media Viewer plays the audio file");
      pass("Media Viewer opens images and audio from File Manager");
      await closeAppWindow(mediaWindow);
      await closeAppWindow(fileManager);

      // Everything that was saved must survive a full page reload.
      await appPage.reload({ waitUntil: "load" });
      await appBootShell();
      await appEnterGui();

      await appStart("fm");
      const fileManagerAfter = appWindow(".app-fm");
      await fileManagerAfter.locator(".fm-entry").first().waitFor();
      for (const name of ["TONE.WAV", "PIX.GIF", "DESKWEB"]) {
        check(
          (await fileManagerAfter
            .locator(`.fm-entry[data-name="${name}"]`)
            .count()) === 1,
          `After reload File Manager still lists ${name}`,
        );
      }
      await fileManagerAfter
        .locator('.fm-entry[data-name="DESKWEB"]')
        .dblclick();
      const entryByText = async (name) => {
        const names = await fileManagerAfter
          .locator(".fm-entry")
          .evaluateAll((elements) =>
            elements.map((element) => element.dataset.name ?? ""),
          );
        const actual = names.find(
          (entry) => entry.toUpperCase() === name.toUpperCase(),
        );
        if (!actual) {
          throw new Error(
            `File Manager entry ${name} not found in ${names.join(", ")}`,
          );
        }
        return fileManagerAfter.locator(
          `.fm-entry[data-name="${actual.replace(/"/g, '\\"')}"]`,
        );
      };
      await (await entryByText("ALPHA.MD")).dblclick();
      const restoredNotepad = appWindow(".app-notepad");
      await restoredNotepad.locator(".notepad-editor").waitFor();
      await appPage.waitForFunction(
        () =>
          (document.querySelector(".wm-window .notepad-editor")?.value ?? "")
            .toString()
            .includes("Alpha edited"),
        undefined,
        { timeout: 8_000 },
      );
      await restoredNotepad.locator(".notepad-view-preview").click();
      await restoredNotepad.locator(".notepad-preview h1").waitFor();
      check(
        (await restoredNotepad.locator(".notepad-preview h1").textContent()) ===
          "Alpha edited",
        "Saved Markdown opens from File Manager with preview after reload",
      );
      await closeAppWindow(restoredNotepad);
      await fileManagerAfter.locator('.fm-entry[data-name="DOCS"]').dblclick();
      await (await entryByText("PAINT.JPG")).dblclick();
      const restoredPaint = appWindow(".app-paint");
      await restoredPaint.locator(".paint-canvas").waitFor();
      await appPage.waitForFunction(
        () =>
          document
            .querySelector(".wm-window .paint-status")
            ?.textContent?.includes("Opened") ?? false,
        undefined,
        { timeout: 8_000 },
      );
      check(
        (await restoredPaint.locator(".paint-layer").count()) === 1,
        "The saved JPEG reopens in Paint as a single layer",
      );
      await closeAppWindow(restoredPaint);

      const navigateFileManager = async (targetPath) => {
        await fileManagerAfter.locator(".fm-address").fill(targetPath);
        await fileManagerAfter.locator(".fm-address").press("Enter");
      };
      await navigateFileManager("C:\\");
      await fileManagerAfter
        .locator('.fm-entry[data-name="TONE.WAV"]')
        .dblclick();
      const mediaAfter = appWindow(".app-media");
      await appPage.waitForFunction(
        () => {
          const audio = document.querySelector(".wm-window .media-audio");
          return (
            audio instanceof HTMLAudioElement &&
            audio.getAttribute("src")?.startsWith("blob:") === true
          );
        },
        undefined,
        { timeout: 8_000 },
      );
      pass(
        "Audio still opens from File Manager in the Media Viewer after reload",
      );
      await closeAppWindow(mediaAfter);
      await fileManagerAfter
        .locator('.fm-entry[data-name="PIX.GIF"]')
        .dblclick();
      await appPage.waitForFunction(
        () => {
          const image = document.querySelector(".wm-window .media-image");
          return (
            image instanceof HTMLImageElement &&
            image.getAttribute("src")?.startsWith("blob:") === true
          );
        },
        undefined,
        { timeout: 8_000 },
      );
      pass(
        "An image still opens from File Manager in the Media Viewer after reload",
      );
      await closeAppWindow(appWindow(".app-media"));
      await closeAppWindow(fileManagerAfter);

      await appStart("clock");
      const clockAfter = appWindow(".app-clock");
      await clockAfter
        .locator(".clock-event-open")
        .filter({ hasText: "Release party" })
        .waitFor({ timeout: 8_000 });
      if (
        eventDay.getMonth() !== new Date().getMonth() ||
        eventDay.getFullYear() !== new Date().getFullYear()
      ) {
        await clockAfter.locator(".clock-next").click();
      }
      check(
        await clockAfter
          .locator(`.clock-day[data-date="${eventDate}"]`)
          .evaluate((element) =>
            element.classList.contains("clock-day-has-events"),
          ),
        "The calendar event and its day marker survive reload",
      );
      await closeAppWindow(clockAfter);

      // Calendar storage is profile-scoped.
      await appStart("settings");
      const settingsWindow = appWindow(".app-settings");
      await settingsWindow.locator(".settings-profile-name").fill("AppsOther");
      await settingsWindow.locator(".settings-profile-create-button").click();
      const profileSelect = settingsWindow.locator(".settings-profile-select");
      const otherValue = await profileSelect
        .locator("option")
        .filter({ hasText: "AppsOther" })
        .getAttribute("value");
      await profileSelect.selectOption(otherValue);
      await appPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("ULS 0.5.3") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await appBootShell();
      await appEnterGui();
      await appStart("clock");
      const clockOther = appWindow(".app-clock");
      await clockOther.locator(".clock-events-empty").waitFor();
      check(
        (await clockOther.locator(".clock-event").count()) === 0 &&
          (await clockOther.locator(".clock-events-empty").isVisible()),
        "Calendar events are not visible in another profile",
      );
      await appStart("settings");
      const settingsOther = appWindow(".app-settings");
      await settingsOther
        .locator(".settings-profile-select")
        .selectOption("default");
      await appPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("ULS 0.5.3") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await appBootShell();
      await appEnterGui();
      await appStart("clock");
      const clockDefault = appWindow(".app-clock");
      await clockDefault
        .locator(".clock-event-open")
        .filter({ hasText: "Release party" })
        .waitFor({ timeout: 8_000 });
      pass("The calendar event is visible again in the original profile");
      check(
        appErrors.length === 0,
        "The 0.13 applications scenario produces no console errors",
        appErrors.join(" | "),
      );
    } finally {
      await appsContext.close();
    }
  }

  // --- 1.2 VFS 2: save → ZIP export → import → version restore → folder copy → reload ---
  {
    const vfsContext = await browser.newContext({ viewport: VIEWPORT });
    const vfsPage = await vfsContext.newPage();
    const vfsErrors = [];
    vfsPage.on("console", (message) => {
      if (message.type() === "error") {
        vfsErrors.push(`console: ${message.text()}`);
      }
    });
    vfsPage.on("pageerror", (error) => {
      vfsErrors.push(`pageerror: ${error.message}`);
    });

    const vfsBootShell = async () => {
      await vfsPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("ULS 0.5.3") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await vfsPage.keyboard.press("x");
      await vfsPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("Press ENTER to continue...") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await vfsPage.keyboard.press("Enter");
      await vfsPage.locator("#shell-host .terminal-input").waitFor();
    };
    const vfsShell = async (command) => {
      const input = vfsPage.locator("#shell-host .terminal-input");
      await input.fill(command);
      await input.press("Enter");
      await vfsPage.waitForTimeout(70);
    };
    const vfsEnterGui = async () => {
      await vfsShell("win");
      await vfsPage.waitForFunction(() => {
        const wm = document.querySelector("#wm");
        return wm instanceof HTMLElement && !wm.hidden;
      });
    };
    const vfsOpenApp = async (appId) => {
      await vfsPage.locator(".taskbar-start").click();
      await vfsPage.locator(`.start-menu-item[data-app-id="${appId}"]`).click();
    };
    const vfsWindow = (selector) =>
      vfsPage
        .locator(".wm-window")
        .filter({ has: vfsPage.locator(selector) })
        .first();
    const vfsNavigate = async (fm, path) => {
      await fm.locator(".fm-address").fill(path);
      await fm.locator(".fm-address").press("Enter");
    };

    try {
      await vfsPage.goto(BASE_URL, { waitUntil: "load" });
      await vfsBootShell();
      for (const command of [
        "mkdir C:\\RELEASE",
        "cd C:\\RELEASE",
        "echo version one > NOTE.TXT",
        "mkdir SUB",
        "echo nested > SUB\\DATA.TXT",
        "echo version two > NOTE.TXT",
        "cd C:\\",
        "mkdir C:\\IMPORT",
        "mkdir C:\\COPY",
      ]) {
        await vfsShell(command);
      }
      await vfsEnterGui();
      await vfsOpenApp("fm");
      const fm = vfsWindow(".app-fm");
      await vfsNavigate(fm, "C:\\RELEASE");
      const note = fm.locator('.fm-entry[data-name="note.txt"]');
      await note.waitFor({ timeout: 8_000 });
      await note.click();

      const downloadPromise = vfsPage.waitForEvent("download");
      await fm.locator(".fm-export").click();
      const archive = await downloadPromise;
      const archivePath = await archive.path();
      check(
        archive.suggestedFilename() === "note.txt.zip" && archivePath !== null,
        "1.2 VFS: selected file exports to ZIP",
      );

      await vfsNavigate(fm, "C:\\IMPORT");
      await fm.locator(".fm-archive-input").setInputFiles(archivePath);
      await fm
        .locator('.fm-entry[data-name="note.txt"]')
        .waitFor({ timeout: 8_000 });
      pass("1.2 VFS: ZIP imports into the current folder");

      await vfsNavigate(fm, "C:\\RELEASE");
      await note.click();
      await fm.locator(".fm-history").click();
      await fm.locator(".fm-history-dialog").waitFor();
      check(
        (await fm.locator(".fm-history-item").count()) >= 1,
        "1.2 VFS: overwritten file has a saved version",
      );
      await fm.locator(".fm-history-restore").first().click();
      await vfsPage.waitForFunction(
        () => document.querySelectorAll(".fm-history-item").length === 2,
        undefined,
        { timeout: 8_000 },
      );
      pass("1.2 VFS: restoring a version creates a new history entry");
      await fm.locator(".fm-history-close").click();

      await note.click();
      await vfsPage.waitForFunction(
        () =>
          document
            .querySelector(".wm-window .fm-preview")
            ?.textContent?.includes("version one") ?? false,
        undefined,
        { timeout: 8_000 },
      );
      pass("1.2 VFS: restored content is shown in the file preview");

      await fm.locator('.fm-entry[data-name="sub"]').click();
      await fm.locator(".fm-copy").click();
      await vfsNavigate(fm, "C:\\COPY");
      await fm.locator(".fm-paste").click();
      await fm
        .locator('.fm-entry[data-name="sub"]')
        .waitFor({ timeout: 8_000 });
      pass("1.2 VFS: folder copies recursively through the clipboard");

      await vfsPage.reload({ waitUntil: "load" });
      await vfsBootShell();
      await vfsEnterGui();
      await vfsOpenApp("fm");
      const fmAfter = vfsWindow(".app-fm");
      await vfsNavigate(fmAfter, "C:\\COPY\\SUB");
      await fmAfter
        .locator('.fm-entry[data-name="data.txt"]')
        .waitFor({ timeout: 8_000 });
      pass("1.2 VFS: copied folder survives reload");
      await vfsNavigate(fmAfter, "C:\\RELEASE");
      await fmAfter.locator('.fm-entry[data-name="note.txt"]').click();
      await vfsPage.waitForFunction(
        () =>
          document
            .querySelector(".wm-window .fm-preview")
            ?.textContent?.includes("version one") ?? false,
        undefined,
        { timeout: 8_000 },
      );
      pass("1.2 VFS: restored version survives reload");
      await vfsNavigate(fmAfter, "C:\\IMPORT");
      await fmAfter
        .locator('.fm-entry[data-name="note.txt"]')
        .waitFor({ timeout: 8_000 });
      pass("1.2 VFS: imported ZIP contents survive reload");
      check(
        vfsErrors.length === 0,
        "The 1.2 VFS scenario produces no console errors",
        vfsErrors.join(" | "),
      );
    } finally {
      await vfsContext.close();
    }
  }

  // --- 1.3 Workspace UX: dark theme → touch drag/resize → video → reminder → desktop name/wallpaper → reload ---
  {
    const touchContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const touchPage = await touchContext.newPage();
    const touchErrors = [];
    touchPage.on("console", (message) => {
      if (message.type() === "error") {
        touchErrors.push(`console: ${message.text()}`);
      }
    });
    touchPage.on("pageerror", (error) => {
      touchErrors.push(`pageerror: ${error.message}`);
    });
    const touchCdp =
      engine === "chromium"
        ? await touchContext.newCDPSession(touchPage)
        : null;

    const touchBootShell = async () => {
      await touchPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("ULS 0.5.3") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await touchPage.keyboard.press("x");
      await touchPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("Press ENTER to continue...") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await touchPage.keyboard.press("Enter");
      await touchPage.locator("#shell-host .terminal-input").waitFor();
    };
    const touchShell = async (command) => {
      const input = touchPage.locator("#shell-host .terminal-input");
      await input.fill(command);
      await input.press("Enter");
      await touchPage.waitForTimeout(70);
    };
    const dismissBanners = async () => {
      await touchPage.evaluate(() => {
        document
          .querySelectorAll(".pwa-banner")
          .forEach((element) => element.remove());
      });
    };
    const touchEnterGui = async () => {
      await touchShell("win");
      await touchPage.waitForFunction(() => {
        const wm = document.querySelector("#wm");
        return wm instanceof HTMLElement && !wm.hidden;
      });
      await dismissBanners();
    };
    const touchOpenApp = async (appId) => {
      await touchPage.locator(".taskbar-start").click();
      await touchPage
        .locator(`.start-menu-item[data-app-id="${appId}"]`)
        .click();
    };
    const touchWindow = (selector) =>
      touchPage
        .locator(".wm-window")
        .filter({ has: touchPage.locator(selector) })
        .first();
    const touchGeometry = async (selector) =>
      touchPage.evaluate((appSelector) => {
        const windowEl = document
          .querySelector(appSelector)
          ?.closest(".wm-window");
        if (!windowEl) {
          return null;
        }
        const rect = windowEl.getBoundingClientRect();
        return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
      }, selector);
    const touchDrag = async (locator, dx, dy) => {
      const box = await locator.boundingBox();
      if (!box) {
        throw new Error("Touch drag target is not visible");
      }
      const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const to = { x: from.x + dx, y: from.y + dy };
      if (touchCdp) {
        await touchCdp.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [
            {
              x: from.x,
              y: from.y,
              id: 1,
              radiusX: 1,
              radiusY: 1,
              force: 1,
            },
          ],
        });
        for (let step = 1; step <= 6; step += 1) {
          await touchCdp.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [
              {
                x: from.x + ((to.x - from.x) * step) / 6,
                y: from.y + ((to.y - from.y) * step) / 6,
                id: 1,
                radiusX: 1,
                radiusY: 1,
                force: 1,
              },
            ],
          });
          await sleep(15);
        }
        await touchCdp.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
      } else {
        const handle = await locator.elementHandle();
        if (!handle) {
          throw new Error("Touch drag target has no element handle");
        }
        await handle.evaluate(
          (element, points) => {
            const doc = element.ownerDocument;
            const fire = (target, type, x, y, buttons) => {
              target.dispatchEvent(
                new PointerEvent(type, {
                  bubbles: true,
                  cancelable: true,
                  pointerId: 77,
                  pointerType: "touch",
                  isPrimary: true,
                  button: 0,
                  buttons,
                  clientX: x,
                  clientY: y,
                }),
              );
            };
            fire(element, "pointerdown", points.from.x, points.from.y, 1);
            for (let step = 1; step <= 6; step += 1) {
              fire(
                doc,
                "pointermove",
                points.from.x + ((points.to.x - points.from.x) * step) / 6,
                points.from.y + ((points.to.y - points.from.y) * step) / 6,
                1,
              );
            }
            fire(doc, "pointerup", points.to.x, points.to.y, 0);
          },
          { from, to },
        );
        await handle.dispose();
      }
      await touchPage.waitForTimeout(150);
    };
    const closeTouchWindow = async (selector) => {
      const win = touchWindow(selector);
      if ((await win.count()) === 0) {
        return;
      }
      await win.locator(".wm-btn-close").click();
      await touchPage.waitForFunction(
        (appSelector) => document.querySelector(appSelector) === null,
        selector,
        { timeout: 5_000 },
      );
    };

    try {
      await touchPage.goto(BASE_URL, { waitUntil: "load" });
      await touchBootShell();
      await touchEnterGui();

      await touchOpenApp("settings");
      await touchPage.locator(".app-settings").waitFor();
      await touchPage.locator(".settings-theme-select").selectOption("dark");
      await touchPage.waitForFunction(
        () => document.documentElement.dataset.theme === "dark",
      );
      const storedTheme = await touchPage.evaluate(
        () =>
          JSON.parse(localStorage.getItem("deskweb.settings.v3") ?? "{}").theme,
      );
      check(
        storedTheme === "dark",
        "1.3: dark theme is selected live and stored",
      );

      await touchOpenApp("notepad");
      await touchPage.locator(".app-notepad").waitFor();
      await dismissBanners();
      const notepadWindow = touchWindow(".app-notepad");
      const titlebar = notepadWindow.locator(".wm-titlebar");
      const resizeHandle = notepadWindow.locator(".wm-resize-handle");
      const beforeTouch = await touchGeometry(".app-notepad");
      await touchDrag(resizeHandle, -70, -110);
      const afterResize = await touchGeometry(".app-notepad");
      check(
        beforeTouch !== null &&
          afterResize !== null &&
          afterResize.w < beforeTouch.w &&
          afterResize.h < beforeTouch.h,
        "1.3: touch resize shrinks a window",
        JSON.stringify({ beforeTouch, afterResize }),
      );
      await touchDrag(titlebar, 18, 22);
      const afterDrag = await touchGeometry(".app-notepad");
      check(
        afterResize !== null &&
          afterDrag !== null &&
          afterDrag.x > afterResize.x &&
          afterDrag.y > afterResize.y,
        "1.3: touch drag moves a window",
        JSON.stringify({ afterResize, afterDrag }),
      );
      await closeTouchWindow(".app-notepad");

      await touchOpenApp("fm");
      const fmWindow = touchWindow(".app-fm");
      await fmWindow.locator(".fm-import-input").waitFor({ state: "attached" });
      await fmWindow.locator(".fm-import-input").setInputFiles({
        name: "clip.webm",
        mimeType: "video/webm",
        buffer: readFileSync(join(ROOT, "tests", "fixtures", "reminder.webm")),
      });
      await fmWindow
        .locator('.fm-entry[data-name="clip.webm"]')
        .waitFor({ timeout: 8_000 });
      await fmWindow.locator('.fm-entry[data-name="clip.webm"]').dblclick();
      const mediaWindow = touchWindow(".app-media");
      await mediaWindow.waitFor();
      await mediaWindow.locator(".media-video").waitFor({ state: "attached" });
      await touchPage.waitForFunction(
        () => {
          const video = document.querySelector(".media-video");
          return (
            video instanceof HTMLVideoElement &&
            video.readyState >= 1 &&
            video.videoWidth > 0
          );
        },
        undefined,
        { timeout: 10_000 },
      );
      const videoState = await touchPage.evaluate(() => {
        const video = document.querySelector(".media-video");
        return {
          src: video?.getAttribute("src") ?? "",
          controls: video instanceof HTMLVideoElement && video.controls,
          width: video instanceof HTMLVideoElement ? video.videoWidth : 0,
          customControlsHidden:
            document.querySelector(".media-controls")?.hidden,
        };
      });
      check(
        videoState.src.startsWith("blob:") &&
          videoState.controls &&
          videoState.width > 0 &&
          videoState.customControlsHidden === true,
        "1.3: video opens in Media Viewer with native controls",
        JSON.stringify(videoState),
      );
      await closeTouchWindow(".app-media");
      await closeTouchWindow(".app-fm");

      await touchOpenApp("clock");
      const clockWindow = touchWindow(".app-clock");
      await clockWindow.locator(".clock-event-add").waitFor();
      const eventTarget = await touchPage.evaluate(() => {
        const next = new Date();
        next.setSeconds(0, 0);
        next.setMinutes(next.getMinutes() + 1);
        const pad = (value) => String(value).padStart(2, "0");
        return {
          date: `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`,
          time: `${pad(next.getHours())}:${pad(next.getMinutes())}`,
        };
      });
      await clockWindow.locator(".clock-event-add").click();
      await clockWindow.locator(".clock-event-title").fill("Workspace review");
      await clockWindow.locator(".clock-event-date").fill(eventTarget.date);
      await clockWindow.locator(".clock-event-time").fill(eventTarget.time);
      await clockWindow.locator(".clock-event-save").click();
      await clockWindow.locator(".clock-event-open").waitFor();
      await touchPage
        .locator(".wm-toast-actionable")
        .waitFor({ timeout: 75_000 });
      const reminderText = await touchPage.evaluate(() => ({
        text: document.querySelector(".wm-toast-actionable")?.textContent ?? "",
        action: document.querySelector(".wm-toast-action")?.textContent ?? "",
      }));
      check(
        reminderText.text.includes("Workspace review") &&
          reminderText.action.toLowerCase().includes("snooze"),
        "1.3: Calendar reminder appears at the event time",
        JSON.stringify(reminderText),
      );
      await touchPage.locator(".wm-toast-action").click();
      await closeTouchWindow(".app-clock");

      const settingsWindow = touchWindow(".app-settings");
      if (await settingsWindow.isHidden()) {
        await touchPage
          .locator('.taskbar-window-button[aria-label="Settings"]')
          .click();
      }
      await touchPage.locator(".settings-desktop-name").waitFor();
      await touchPage.locator(".settings-desktop-name").fill("Workspace");
      await touchPage.locator(".settings-desktop-create-button").click();
      const studioRow = touchPage.locator(
        '.settings-desktop-row[data-desktop-id="desktop-2"]',
      );
      await studioRow.waitFor();
      await studioRow.locator(".settings-desktop-rename").click();
      await touchPage.locator(".deskweb-dialog-input").fill("Studio");
      await touchPage.locator(".deskweb-dialog-ok").click();
      await touchPage
        .locator(
          '.settings-desktop-row[data-desktop-id="desktop-2"] .settings-desktop-row-name',
          { hasText: "Studio" },
        )
        .waitFor();
      await studioRow
        .locator(".settings-desktop-wallpaper")
        .evaluate((input) => {
          input.value = "#336699";
          input.dispatchEvent(new Event("change", { bubbles: true }));
        });
      await touchPage.waitForTimeout(300);
      await studioRow.locator(".settings-desktop-switch").click();
      await touchPage.waitForFunction(
        () =>
          document.querySelector(".taskbar-desktop-active")?.textContent ===
          "Studio",
        undefined,
        { timeout: 5_000 },
      );
      const studioWallpaper = await touchPage.evaluate(() => {
        const desktop = document.querySelector(".wm-desktop");
        return desktop
          ? getComputedStyle(desktop).backgroundColor
          : "missing-desktop";
      });
      check(
        studioWallpaper === "rgb(51, 102, 153)",
        "1.3: renamed desktop applies its own wallpaper",
        studioWallpaper,
      );
      await touchPage.waitForTimeout(400);

      await touchPage.reload({ waitUntil: "load" });
      await touchBootShell();
      await touchEnterGui();
      const afterReload = await touchPage.evaluate(() => {
        const desktop = document.querySelector(".wm-desktop");
        const layout = JSON.parse(
          localStorage.getItem("deskweb.wm.layout") ?? "{}",
        );
        const studio = (layout.desktops ?? []).find(
          (entry) => entry.id === "desktop-2",
        );
        return {
          theme: document.documentElement.dataset.theme,
          activeDesktop:
            document.querySelector(".taskbar-desktop-active")?.textContent ??
            "",
          color: desktop ? getComputedStyle(desktop).backgroundColor : "",
          studioName: studio?.name,
          studioWallpaper: studio?.wallpaper,
        };
      });
      check(
        afterReload.theme === "dark" &&
          afterReload.activeDesktop === "Studio" &&
          afterReload.color === "rgb(51, 102, 153)" &&
          afterReload.studioName === "Studio" &&
          afterReload.studioWallpaper === "#336699",
        "1.3: dark theme, desktop name and wallpaper survive reload",
        JSON.stringify(afterReload),
      );
      check(
        touchErrors.length === 0,
        "The 1.3 Workspace UX scenario produces no console errors",
        touchErrors.join(" | "),
      );
    } finally {
      await touchContext.close();
    }
  }

  // --- 1.4 Windows 3.11 (SP1, part 1): theme -> shortcut -> Program Manager -> minimize/restore -> reload ---
  {
    const winContext = await browser.newContext({ viewport: VIEWPORT });
    const winPage = await winContext.newPage();
    const winErrors = [];
    winPage.on("console", (message) => {
      if (message.type() === "error") {
        winErrors.push("console: " + message.text());
      }
    });
    winPage.on("pageerror", (error) => {
      winErrors.push("pageerror: " + error.message);
    });
    const dismissWinBanners = async () => {
      await winPage.evaluate(() => {
        document
          .querySelectorAll(".pwa-banner")
          .forEach((element) => element.remove());
      });
    };
    const winBootShell = async () => {
      await winPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("ULS 0.5.3") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await winPage.keyboard.press("x");
      await winPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("Press ENTER to continue...") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await winPage.keyboard.press("Enter");
      await winPage.locator("#shell-host .terminal-input").waitFor({
        timeout: 15_000,
      });
    };
    const winEnterGui = async () => {
      const input = winPage.locator("#shell-host .terminal-input");
      await input.fill("win");
      await input.press("Enter");
      await winPage.waitForFunction(() => {
        const wm = document.querySelector("#wm");
        return wm instanceof HTMLElement && !wm.hidden;
      });
      await dismissWinBanners();
    };
    const winOpenSettings = async () => {
      await winPage.locator(".taskbar-start").click();
      await winPage.locator('.start-menu-item[data-app-id="settings"]').click();
      await winPage.waitForSelector(".wm-window-active .app-settings");
    };
    const winCloseActive = async () => {
      await winPage.locator(".wm-window-active .wm-btn-close").click();
      await sleep(80);
    };
    try {
      await winPage.goto(BASE_URL, { waitUntil: "load" });
      await winBootShell();
      await winEnterGui();
      await winOpenSettings();
      await winPage.locator(".settings-theme-select").selectOption("win311");
      await winPage.waitForFunction(
        () => document.documentElement.dataset.theme === "win311",
      );
      const winLook = await winPage.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        desktop: getComputedStyle(document.querySelector(".wm-desktop"))
          .backgroundColor,
        font: getComputedStyle(document.querySelector(".wm-root")).fontFamily,
      }));
      check(
        winLook.theme === "win311" &&
          winLook.desktop === "rgb(0, 128, 128)" &&
          winLook.font.includes("MS Sans Serif"),
        "1.4: Windows 3.11 skin applies live",
        JSON.stringify(winLook),
      );
      await winCloseActive();

      await winPage.locator(".taskbar-start").click();
      await winPage
        .locator('.start-menu-item[data-app-id="notepad"]')
        .click({ button: "right" });
      await winPage
        .locator('.context-menu-item[data-action="create-shortcut"]')
        .click();
      const winShortcut = winPage.locator(
        '.desktop-shortcut[data-kind="app"][data-target="notepad"]',
      );
      await winShortcut.waitFor({ timeout: 5_000 });
      check(
        (await winShortcut.getAttribute("aria-label")) === "Open Notepad" &&
          (await winPage.locator(".start-menu").isHidden()),
        "1.4: Start menu creates a desktop shortcut",
      );
      await winShortcut.dblclick();
      await winPage.waitForSelector(".wm-window-active .app-notepad");
      check(
        (await winPage.locator(".wm-window-active .wm-title").textContent()) ===
          "Notepad",
        "1.4: the desktop shortcut opens Notepad",
      );
      await winCloseActive();

      await winOpenSettings();
      await winPage.locator(".settings-program-manager-toggle").check();
      await winPage.waitForSelector(
        "#wm.wm-program-manager .program-manager:not([hidden])",
      );
      const winPm = await winPage.evaluate(() => ({
        mode: document
          .querySelector("#wm")
          ?.classList.contains("wm-program-manager"),
        taskbar: getComputedStyle(document.querySelector(".wm-taskbar"))
          .display,
        groups: Array.from(
          document.querySelectorAll(".pm-group"),
          (group) => group.dataset.groupId,
        ),
        icons: Array.from(document.querySelectorAll(".pm-group")).every(
          (group) => Boolean(group.querySelector("svg")),
        ),
      }));
      check(
        winPm.mode &&
          winPm.taskbar === "none" &&
          winPm.groups.join(",") === "main,accessories,games" &&
          winPm.icons,
        "1.4: Program Manager hides the taskbar and shows Main, Accessories and Games",
        JSON.stringify(winPm),
      );
      await winCloseActive();

      await winPage
        .locator('.pm-group[data-group-id="accessories"]')
        .dblclick();
      const winGroupApp = winPage.locator(
        '.pm-group-window:not([hidden]) .pm-app[data-app-id="notepad"]',
      );
      await winGroupApp.waitFor();
      await winGroupApp.dblclick();
      await winPage.waitForSelector(".wm-window-active .app-notepad");
      check(
        (await winPage.locator(".wm-window-active .wm-title").textContent()) ===
          "Notepad",
        "1.4: Program Manager group launches Notepad",
      );

      await winPage.locator(".wm-window-active .wm-btn-min").click();
      const winMinimized = winPage.locator(
        '.pm-minimized-app[data-app-id="notepad"]',
      );
      await winMinimized.waitFor({ timeout: 5_000 });
      const winMinState = await winPage.evaluate(() => {
        const icon = document.querySelector(
          '.pm-minimized-app[data-app-id="notepad"]',
        );
        const rect = icon?.getBoundingClientRect();
        return {
          label: icon?.getAttribute("aria-label"),
          barHidden: document.querySelector(".pm-minimized")?.hidden,
          windowHidden: Array.from(
            document.querySelectorAll(".wm-window"),
            (windowEl) => windowEl.hidden,
          ).some(Boolean),
          bottom: rect?.bottom ?? 0,
        };
      });
      check(
        winMinState.label === "Restore Notepad" &&
          winMinState.barHidden === false &&
          winMinState.windowHidden &&
          winMinState.bottom <= VIEWPORT.height &&
          winMinState.bottom > VIEWPORT.height - 160,
        "1.4: a minimized app becomes an icon at the bottom of Program Manager",
        JSON.stringify(winMinState),
      );
      await winMinimized.click();
      await winPage.waitForSelector(".wm-window-active .app-notepad");
      await winPage.waitForFunction(
        () => document.querySelectorAll(".pm-minimized-app").length === 0,
      );
      check(
        (await winPage.locator(".wm-window-active .wm-title").textContent()) ===
          "Notepad",
        "1.4: clicking the minimized icon restores the app",
      );

      await winPage.locator(".wm-window-active .wm-btn-min").click();
      await winMinimized.waitFor({ timeout: 5_000 });
      await sleep(350);
      await winPage.reload({ waitUntil: "load" });
      await winBootShell();
      await winEnterGui();
      await winPage.waitForSelector(
        "#wm.wm-program-manager .program-manager:not([hidden])",
      );
      await winPage.waitForSelector('.pm-minimized-app[data-app-id="notepad"]');
      const winReloaded = await winPage.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        pm: document
          .querySelector("#wm")
          ?.classList.contains("wm-program-manager"),
        taskbar: getComputedStyle(document.querySelector(".wm-taskbar"))
          .display,
        shortcut: Boolean(
          document.querySelector(
            '.desktop-shortcut[data-kind="app"][data-target="notepad"]',
          ),
        ),
        minimized:
          document
            .querySelector('.pm-minimized-app[data-app-id="notepad"]')
            ?.getAttribute("aria-label") ?? null,
        stored:
          JSON.parse(localStorage.getItem("deskweb.desktop.shortcuts") ?? "{}")
            .shortcuts?.length ?? 0,
      }));
      check(
        winReloaded.theme === "win311" &&
          winReloaded.pm &&
          winReloaded.taskbar === "none" &&
          winReloaded.shortcut &&
          winReloaded.stored === 1 &&
          winReloaded.minimized === "Restore Notepad",
        "1.4: win311, Program Manager, shortcut and minimized icon survive reload",
        JSON.stringify(winReloaded),
      );
      await winPage.locator('.pm-minimized-app[data-app-id="notepad"]').click();
      await winPage.waitForSelector(".wm-window-active .app-notepad");
      check(
        (await winPage.locator(".wm-window-active .wm-title").textContent()) ===
          "Notepad" &&
          (await winPage.locator(".pm-minimized-app").count()) === 0,
        "1.4: the restored app is active after reload",
      );
      check(
        winErrors.length === 0,
        "The 1.4 Windows 3.11 scenario produces no console errors",
        winErrors.join(" | "),
      );
    } finally {
      await winContext.close();
    }
  }

  // --- 1.5 Terminal 2.0 (SP1, part 2): Notepad creates a .bat -> help/which -> run .bat -> background task -> network gate -> reload ---
  {
    const netContext = await browser.newContext({ viewport: VIEWPORT });
    const netPage = await netContext.newPage();
    const netErrors = [];
    netPage.on("console", (message) => {
      if (message.type() === "error") {
        netErrors.push("console: " + message.text());
      }
    });
    netPage.on("pageerror", (error) => {
      netErrors.push("pageerror: " + error.message);
    });
    const netBootShell = async () => {
      await netPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("ULS 0.5.3") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await netPage.keyboard.press("x");
      await netPage.waitForFunction(
        () =>
          document
            .querySelector("#boot-screen")
            ?.textContent?.includes("Press ENTER to continue...") ?? false,
        undefined,
        { timeout: 15_000 },
      );
      await netPage.keyboard.press("Enter");
      await netPage.locator("#shell-host .terminal-input").waitFor({
        timeout: 15_000,
      });
    };
    let netMarker = 0;
    const netRun = async (command, expected) => {
      const input = netPage.locator("#shell-host .terminal-input");
      const output = netPage.locator("#shell-host .terminal-output");
      const marker = `__T15_${++netMarker}__`;
      const before = ((await output.textContent()) ?? "").length;
      await input.click();
      await input.fill(`${command}; echo ${marker}`);
      await input.press("Enter");
      await netPage.waitForFunction(
        ({ marker: lookup }) => {
          const text =
            document.querySelector("#shell-host .terminal-output")
              ?.textContent ?? "";
          return text.split(lookup).length - 1 >= 2;
        },
        { marker },
        { timeout: 8_000 },
      );
      const chunk = ((await output.textContent()) ?? "").slice(before);
      if (expected !== undefined && !chunk.includes(expected)) {
        throw new Error(
          `Expected "${expected}" after "${command}"\n--- chunk ---\n${chunk.slice(-900)}`,
        );
      }
      pass(`1.5 shell: ${command.split(";")[0]}`);
      return chunk;
    };
    try {
      await netPage.goto(BASE_URL, { waitUntil: "load" });
      await netBootShell();

      // Create a multi-line batch file through the Notepad UI (text + Save As).
      await netRun("start notepad");
      await netPage.waitForSelector(".wm-window-active .notepad-editor");
      const batchLines = [
        "@echo off",
        "set WHO=amber",
        'if "%WHO%"=="amber" echo pack-ok',
        "if not exist C:\\NOPE.TXT echo no-nope",
        "for %%i in (one,two) do echo item=%%i",
        "exit /b 0",
      ];
      await netPage
        .locator(".wm-window-active .notepad-editor")
        .fill(batchLines.join("\n"));
      await netPage.locator(".wm-window-active .notepad-save-as").click();
      await netPage
        .locator(".wm-window-active .notepad-dialog-input")
        .fill("C:\\PACK.BAT");
      await netPage.locator(".wm-window-active .notepad-dialog-ok").click();
      await netPage
        .locator(".wm-window-active .notepad-dialog-overlay")
        .waitFor({ state: "hidden" });
      check(
        (await netPage
          .locator(".wm-window-active .notepad-path")
          .inputValue()) === "C:\\PACK.BAT",
        "1.5: Notepad saves the batch file PACK.BAT",
      );

      // Reboot to the shell; restored windows stay hidden until the GUI is shown.
      await netPage.reload({ waitUntil: "load" });
      await netBootShell();

      const helpText = await netRun("help");
      check(
        helpText.includes("shell commands:") &&
          helpText.includes("Text and data:") &&
          helpText.includes("Scripts and background tasks:") &&
          helpText.includes("ping [-c count]"),
        "1.5: help lists Terminal 2.0 commands by category",
      );
      const helpPing = await netRun("help ping");
      check(
        helpPing.includes("Permissions: network") &&
          helpPing.includes("HTTP ping, not ICMP"),
        "1.5: help ping shows usage, category and the network permission",
      );
      const whichText = await netRun("which ps batch open");
      check(
        whichText.includes("ps: alias for tasklist") &&
          whichText.includes("batch: alias for call") &&
          whichText.includes("open: alias for start"),
        "1.5: which resolves registry aliases",
      );

      await netRun("type PACK.BAT", "set WHO=amber");
      const batchOut = await netRun("call PACK.BAT", "item=two");
      check(
        batchOut.includes("pack-ok") &&
          batchOut.includes("no-nope") &&
          batchOut.includes("item=one"),
        "1.5: call PACK.BAT runs if/for and variables",
      );

      await netRun(
        "start /b sleep 60",
        "Started background task task-1: sleep 60",
      );
      const listed = await netRun("tasklist");
      check(
        listed.includes("Background tasks (1):") &&
          /task-1\s+running\s+sleep 60/.test(listed),
        "1.5: a background task is visible in tasklist",
      );
      await netRun(
        "taskkill task-1",
        "Stopped background task task-1: sleep 60",
      );
      const afterKill = await netRun("tasklist");
      check(
        !afterKill.includes("task-1") &&
          !afterKill.includes("Background tasks"),
        "1.5: taskkill stops the background task",
      );

      const pingDenied = await netRun("ping -c 1 example.com");
      check(
        pingDenied.includes("Access denied: ping requires network access") &&
          pingDenied.includes("Allow terminal network access"),
        "1.5: ping is rejected without network permission",
      );
      check(
        await netPage.evaluate(() => {
          const stored = JSON.parse(
            localStorage.getItem("deskweb.settings.v3") ?? "{}",
          );
          return stored.allowTerminalNetwork !== true;
        }),
        "1.5: terminal network access stays off by default",
      );

      // Reload: the .bat file, its execution and the network gate survive.
      await netPage.reload({ waitUntil: "load" });
      await netBootShell();
      await netRun("type PACK.BAT", "for %%i in (one,two) do echo item=%%i");
      const batchAgain = await netRun("call PACK.BAT", "pack-ok");
      check(
        batchAgain.includes("item=one") && batchAgain.includes("item=two"),
        "1.5: the batch file still runs after reload",
      );
      await netRun(
        "ping -c 1 example.com",
        "Access denied: ping requires network access",
      );
      check(
        netErrors.length === 0,
        "The 1.5 Terminal 2.0 scenario produces no console errors",
        netErrors.join(" | "),
      );
    } finally {
      await netContext.close();
    }
  }

  console.log(
    `Acceptance verification passed: ${PASSED.length} checks at ${BASE_URL}`,
  );
} catch (error) {
  console.error(
    `Acceptance verification failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  if (page) {
    try {
      await page.screenshot({
        path: join(tmpdir(), "deskweb-acceptance-failure.png"),
      });
      console.error(
        `Failure screenshot: ${join(tmpdir(), "deskweb-acceptance-failure.png")}`,
      );
    } catch {
      // Screenshot is best-effort diagnostics only.
    }
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
