import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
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
const PORT = Number.parseInt(process.env.DESKWEB_A11Y_PORT ?? "5176", 10);
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const VIEWPORT = { width: 1280, height: 800 };
const AXE_SOURCE = readFileSync(
  join(ROOT, "node_modules", "axe-core", "axe.min.js"),
  "utf8",
);
const AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
  "best-practice",
];
const SEVERE = new Set(["critical", "serious"]);
const PASSED = [];
const AUDITS = [];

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
  browser = (await launchBrowser(engine)).browser;
  const context = await browser.newContext({ viewport: VIEWPORT });
  page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      pageErrors.push(`console: ${message.text()}`);
    }
  });

  await page.goto(BASE_URL, { waitUntil: "load" });
  await page.waitForSelector("#boot-screen");
  await page.waitForFunction(
    () =>
      document.querySelector("#boot-screen")?.textContent?.includes("BIOS") ??
      false,
    undefined,
    { timeout: 10_000 },
  );
  await page.addScriptTag({ content: AXE_SOURCE });

  const activeInfo = () =>
    page.evaluate(() => {
      const element = document.activeElement;
      if (!(element instanceof HTMLElement)) {
        return null;
      }
      const style = getComputedStyle(element);
      return {
        tag: element.tagName,
        id: element.id,
        className:
          typeof element.className === "string" ? element.className : "",
        label:
          element.getAttribute("aria-label") ??
          element.textContent?.trim().slice(0, 60) ??
          "",
        focusVisible: element.matches(":focus-visible"),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        insideNotepad: Boolean(element.closest(".app-notepad")),
        insidePaint: Boolean(element.closest(".app-paint")),
        insideSettings: Boolean(element.closest(".app-settings")),
        insideDialog: Boolean(
          element.closest('[role="dialog"][aria-modal="true"]'),
        ),
      };
    });

  const focusedElement = (info) => ({
    tag: info?.tag ?? "",
    className: info?.className ?? "",
    label: info?.label ?? "",
  });

  const checkVisibleFocus = async (label) => {
    const info = await activeInfo();
    check(
      Boolean(info) &&
        info.focusVisible &&
        info.outlineStyle !== "none" &&
        info.outlineWidth !== "0px",
      `${label}: keyboard focus is visible`,
      JSON.stringify(info),
    );
  };

  const waitForWindow = async (appClass) => {
    await page.waitForSelector(`.wm-window ${appClass}`, { timeout: 8_000 });
    await sleep(100);
  };

  const openFromStartMenuByKeyboard = async (query, windowSelector) => {
    await page.keyboard.press("F1");
    await page.waitForSelector("#start-menu:not([hidden])", { timeout: 5_000 });
    await page.keyboard.type(query);
    await page.keyboard.press("Enter");
    await page.waitForSelector(windowSelector, { timeout: 8_000 });
    await sleep(100);
  };

  const pressTabUntil = async (predicate, maxPresses = 90) => {
    for (let index = 0; index < maxPresses; index += 1) {
      await page.keyboard.press("Tab");
      const info = await activeInfo();
      if (predicate(info)) {
        return info;
      }
    }
    return null;
  };

  const pressShiftTabUntil = async (predicate, maxPresses = 90) => {
    for (let index = 0; index < maxPresses; index += 1) {
      await page.keyboard.press("Shift+Tab");
      const info = await activeInfo();
      if (predicate(info)) {
        return info;
      }
    }
    return null;
  };

  const audit = async (label, selector) => {
    const violations = await page.evaluate(
      async ({ selector: target, tags }) => {
        const results = await window.axe.run(
          target ? { include: [target] } : document,
          { runOnly: { type: "tag", values: tags } },
        );
        return results.violations.map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          help: violation.help,
          nodes: violation.nodes.map((node) => ({
            target: node.target,
            html: node.html,
            summary: node.failureSummary,
          })),
        }));
      },
      { selector: selector ?? null, tags: AXE_TAGS },
    );
    AUDITS.push({ label, violations });
    const severe = violations.filter((item) => SEVERE.has(item.impact));
    if (violations.length > 0) {
      console.log(
        `AUDIT ${label}: ${violations.length} violation rule(s)` +
          violations
            .map(
              (item) =>
                `\n  - [${item.impact}] ${item.id}: ${item.help} (${item.nodes.length} node(s))\n    ${item.nodes[0]?.target?.join(" ")} :: ${item.nodes[0]?.html?.slice(0, 140)}\n    ${item.nodes[0]?.summary ?? ""}`,
            )
            .join(""),
      );
    }
    check(
      severe.length === 0,
      `${label}: no axe critical/serious violations`,
      severe.map((item) => `${item.id} (${item.nodes.length})`).join(", "),
    );
  };

  // --- Keyboard-only boot: POST skip, Enter, shell prompt ------------------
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
  check(
    await page.evaluate(() =>
      Boolean(document.activeElement?.matches("#shell-host .terminal-input")),
    ),
    "boot with keyboard lands focus in the fullscreen shell prompt",
  );
  await page.keyboard.type("ver");
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () =>
      (document.querySelector(".terminal-output")?.textContent ?? "").includes(
        "DeskWeb",
      ),
    undefined,
    { timeout: 5_000 },
  );
  pass("shell accepts keyboard commands after boot");
  await checkVisibleFocus("shell prompt");
  await audit("fullscreen shell", "#shell-host");

  // --- win -> GUI ----------------------------------------------------------
  await page.keyboard.type("win");
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () => {
      const wm = document.querySelector("#wm");
      const host = document.querySelector("#shell-host");
      return (
        wm instanceof HTMLElement &&
        !wm.hidden &&
        host instanceof HTMLElement &&
        host.hidden
      );
    },
    undefined,
    { timeout: 8_000 },
  );
  pass("win switches to the GUI with the keyboard");

  // --- Start menu (F1, search, Enter) -------------------------------------
  await page.keyboard.press("F1");
  await page.waitForSelector("#start-menu:not([hidden])", { timeout: 5_000 });
  const startFocus = await activeInfo();
  check(
    await page.evaluate(() => {
      const menu = document.querySelector("#start-menu");
      return Boolean(
        menu &&
        document.activeElement instanceof HTMLElement &&
        menu.contains(document.activeElement) &&
        (document.activeElement.matches(".start-menu-item") ||
          document.activeElement.matches(".start-menu-search")),
      );
    }),
    "F1 opens the Start menu and moves focus into it",
    JSON.stringify(focusedElement(startFocus)),
  );
  check(
    await page.evaluate(() =>
      document
        .querySelector(".taskbar-start")
        ?.getAttribute("aria-expanded")
        ?.includes("true"),
    ),
    "Start button exposes aria-expanded while the menu is open",
  );
  await checkVisibleFocus("Start menu search");
  await audit("desktop with Start menu", "#wm");

  // --- Notepad via keyboard -----------------------------------------------
  await page.keyboard.type("notepad");
  await page.keyboard.press("Enter");
  await waitForWindow(".app-notepad");
  let info = await activeInfo();
  check(
    info?.insideNotepad === true,
    "Notepad opens from the Start menu with focus inside the window",
    JSON.stringify(focusedElement(info)),
  );
  await checkVisibleFocus("Notepad editor");
  await audit("Notepad", ".app-notepad");

  // --- Notepad file dialog: focus trap, Escape, focus return --------------
  await page.keyboard.press("Control+O");
  await page.waitForSelector(".notepad-dialog[role='dialog']", {
    timeout: 5_000,
  });
  let dialogFocus = await activeInfo();
  check(
    dialogFocus?.insideDialog === true,
    "Ctrl+O opens the file dialog with focus inside it",
    JSON.stringify(focusedElement(dialogFocus)),
  );
  await checkVisibleFocus("file dialog");
  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press(index % 4 === 3 ? "Shift+Tab" : "Tab");
    dialogFocus = await activeInfo();
    if (!dialogFocus?.insideDialog) {
      throw new Error(
        `FAIL file dialog focus trap escaped after ${index + 1} Tab presses: ${JSON.stringify(focusedElement(dialogFocus))}`,
      );
    }
  }
  pass("file dialog traps keyboard focus (Tab and Shift+Tab)");
  await audit("Notepad file dialog", ".notepad-dialog-overlay");
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => document.querySelector(".notepad-dialog") === null,
    undefined,
    { timeout: 5_000 },
  );
  info = await activeInfo();
  check(
    info?.insideNotepad === true,
    "Escape closes the dialog and restores focus to Notepad",
    JSON.stringify(focusedElement(info)),
  );

  // Notepad tabs are real ARIA tabs with arrow-key navigation.
  // The tab strip precedes the editor in DOM order, so walk backwards from
  // the editor; this also works in Firefox, which can move focus out of the
  // page while cycling forward.
  info = await pressShiftTabUntil((current) =>
    current?.className.includes("notepad-tab"),
  );
  check(
    info?.className.includes("notepad-tab") === true,
    "Tab reaches the Notepad tab strip",
    JSON.stringify(focusedElement(info)),
  );
  await page.keyboard.press("ArrowLeft");
  const tabState = await page.evaluate(() => ({
    selected: document
      .querySelector(".notepad-tab-button[role='tab'][aria-selected='true']")
      ?.closest(".notepad-tab")
      ?.getAttribute("data-tab-id"),
    focusedRole: document.activeElement?.getAttribute("role"),
  }));
  check(
    tabState.focusedRole === "tab",
    "Arrow keys move focus between Notepad tabs",
    JSON.stringify(tabState),
  );

  // --- Paint via keyboard --------------------------------------------------
  await openFromStartMenuByKeyboard("paint", ".wm-window .app-paint");
  info = await activeInfo();
  check(
    info?.insidePaint === true,
    "Paint opens from the Start menu with focus inside the window",
    JSON.stringify(focusedElement(info)),
  );
  await audit("Paint", ".app-paint");

  info = await pressTabUntil(
    (current) => current?.className.includes("paint-layer") === true,
    120,
  );
  check(
    info?.className.includes("paint-layer") === true,
    "Tab reaches Paint layers (listbox options)",
    JSON.stringify(focusedElement(info)),
  );
  await checkVisibleFocus("Paint layer option");
  await audit("Paint layers", ".paint-layers");

  // --- Settings via keyboard ----------------------------------------------
  await openFromStartMenuByKeyboard("settings", ".wm-window .app-settings");
  info = await pressTabUntil((current) => current?.insideSettings === true);
  check(
    info?.insideSettings === true,
    "Tab enters the Settings window opened from the Start menu",
    JSON.stringify(focusedElement(info)),
  );
  await checkVisibleFocus("Settings control");
  await audit("Settings", ".app-settings");

  // --- Start menu closes with Escape --------------------------------------
  info = await pressTabUntil(
    (current) => current?.insideSettings === true && current?.tag === "BUTTON",
  );
  check(
    info?.insideSettings === true,
    "Tab reaches non-editable controls in Settings",
    JSON.stringify(focusedElement(info)),
  );
  await page.keyboard.press("F1");
  await page.waitForSelector("#start-menu:not([hidden])", { timeout: 5_000 });
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () =>
      document.querySelector("#start-menu")?.hasAttribute("hidden") ?? false,
    undefined,
    { timeout: 5_000 },
  );
  pass("Escape closes the Start menu");

  // --- Taskbar/window ARIA sanity -----------------------------------------
  const semantics = await page.evaluate(() => ({
    windows: Array.from(document.querySelectorAll(".wm-window")).every(
      (element) =>
        element.getAttribute("role") === "dialog" &&
        Boolean(element.getAttribute("aria-label")) &&
        element.getAttribute("aria-modal") === "false",
    ),
    windowButtons: Array.from(document.querySelectorAll(".wm-btn")).every(
      (element) => Boolean(element.getAttribute("aria-label")),
    ),
    taskbar: document.querySelector(".wm-taskbar")?.getAttribute("role"),
    taskbarGroups: Array.from(
      document.querySelectorAll(
        ".taskbar-pinned, .taskbar-windows, .taskbar-desktops",
      ),
    ).every((element) => element.getAttribute("role") === "group"),
    tabs: Boolean(
      document.querySelector(
        ".notepad-tabs[role='tablist'] [role='tab'][aria-selected]",
      ),
    ),
    layers: Boolean(
      document.querySelector(
        ".paint-layer-list[role='listbox'] [role='option'][aria-selected]",
      ),
    ),
  }));
  check(
    semantics.windows &&
      semantics.windowButtons &&
      semantics.taskbarGroups &&
      semantics.tabs &&
      semantics.layers,
    "windows, controls, taskbar groups, tabs and layers expose ARIA semantics",
    JSON.stringify(semantics),
  );

  const severe = AUDITS.flatMap((entry) =>
    entry.violations
      .filter((item) => SEVERE.has(item.impact))
      .map((item) => `${entry.label}: ${item.id}`),
  );
  check(
    severe.length === 0,
    "axe audit is free of critical/serious issues",
    severe.join(", "),
  );
  const total = AUDITS.reduce((sum, entry) => sum + entry.violations.length, 0);
  console.log(
    `Axe audits: ${AUDITS.length} screens, ${total} violation rule(s) total.`,
  );
  check(
    pageErrors.length === 0,
    "accessibility scenario produces no console/page errors",
    pageErrors.join(" | "),
  );

  console.log(
    `Accessibility verification passed: ${PASSED.length} checks at ${BASE_URL}`,
  );
} catch (error) {
  console.error(
    `Accessibility verification failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  if (page) {
    try {
      const shot = join(tmpdir(), "deskweb-a11y-failure.png");
      await page.screenshot({ path: shot });
      console.error(`Failure screenshot: ${shot}`);
    } catch {
      // Best-effort diagnostics.
    }
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
