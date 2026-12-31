import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerApps } from "../src/apps";
import {
  AppRegistryImpl,
  type AppContext,
  type AppInstance,
  type WindowHandle,
} from "../src/kernel/apps";
import { createAppServices } from "../src/kernel/services";
import {
  DEFAULT_SETTINGS,
  LEGACY_SETTINGS_STORAGE_KEY,
  RELOAD_REQUEST_EVENT,
  SETTINGS_CHANGED_EVENT,
  SETTINGS_STORAGE_KEY,
  THEMES,
  WM_RESET_LAYOUT_EVENT,
  applySettings,
  applyStoredSettings,
  changeSettings,
  loadSettings,
  normalizeSettings,
  resolveFileApp,
  saveSettings,
  setFileAssociation,
  shouldStartInGui,
} from "../src/settings/store";
import { resetVfsToFactorySeed } from "../src/settings/resets";
import { SHORTCUTS } from "../src/settings/shortcuts";
import {
  formatSettingsDateTime,
  formatTaskbarClock,
} from "../src/settings/time";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";
import { MemoryVfs } from "../src/vfs";
import { WM_LAYOUT_STORAGE_KEY } from "../src/wm/layout";
import { installPrompt } from "../src/pwa/install";

const dummyIO: TerminalIO = {
  write: () => undefined,
  writeLine: () => undefined,
  clear: () => undefined,
  onLine: () => undefined,
};

const handle: WindowHandle = {
  id: "win-settings",
  setTitle: () => undefined,
  close: () => undefined,
  minimize: () => undefined,
  maximize: () => undefined,
  restore: () => undefined,
  focus: () => undefined,
  getSize: () => ({ w: 600, h: 540 }),
};

const instances: AppInstance[] = [];

function createContext(): AppContext {
  const apps = new AppRegistryImpl();
  registerApps(apps);
  const vfs = new MemoryVfs();
  const shell = new Shell({ vfs, io: dummyIO, apps, mode: "windowed" });
  return {
    vfs,
    shell,
    apps,
    window: handle,
    ...createAppServices("settings", { storage: localStorage }),
  };
}

interface SettingsUi {
  ctx: AppContext;
  instance: AppInstance;
  root: HTMLElement;
  vfs: MemoryVfs;
}

function openSettings(): SettingsUi {
  const ctx = createContext();
  const definition = ctx.apps.get("settings");
  if (!definition) {
    throw new Error("Settings is not registered");
  }
  const instance = definition.create(ctx);
  document.body.append(instance.root);
  instances.push(instance);
  return {
    ctx,
    instance,
    root: instance.root,
    vfs: ctx.vfs as MemoryVfs,
  };
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  document.documentElement.removeAttribute("style");
  delete document.documentElement.dataset["theme"];
});

afterEach(() => {
  for (const instance of instances.splice(0)) {
    instance.dispose?.();
    instance.root.remove();
  }
  localStorage.clear();
  document.body.replaceChildren();
  document.documentElement.removeAttribute("style");
  delete document.documentElement.dataset["theme"];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("settings store", () => {
  it("uses beige defaults that preserve the stock desktop and accent", () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    applyStoredSettings(document);

    const style = document.documentElement.style;
    expect(style.getPropertyValue("--color-desktop-bg")).toBe("#c3b091");
    expect(style.getPropertyValue("--color-window-inactive-bg")).toBe(
      "#c3b091",
    );
    expect(style.getPropertyValue("--color-accent")).toBe("#000080");
    expect(style.getPropertyValue("--color-window-active-bg")).toBe("#000080");
    expect(style.getPropertyValue("--color-icon-selected")).toBe("#000080");
    expect(document.documentElement.dataset["theme"]).toBe("beige");
  });

  it("applies theme, wallpaper and accent changes immediately and stores them", () => {
    changeSettings({ theme: "classic" });
    expect(
      document.documentElement.style.getPropertyValue("--color-desktop-bg"),
    ).toBe("#808080");
    expect(
      document.documentElement.style.getPropertyValue(
        "--color-window-inactive-bg",
      ),
    ).toBe("#c0c0c0");

    changeSettings({ wallpaper: "#008080" });
    expect(
      document.documentElement.style.getPropertyValue("--color-desktop-bg"),
    ).toBe("#008080");

    changeSettings({ accent: "#ff0000" });
    const style = document.documentElement.style;
    expect(style.getPropertyValue("--color-accent")).toBe("#ff0000");
    expect(style.getPropertyValue("--color-window-active-bg")).toBe("#ff0000");
    expect(style.getPropertyValue("--color-icon-selected")).toBe("#ff0000");

    expect(loadSettings()).toMatchObject({
      theme: "classic",
      wallpaper: "#008080",
      accent: "#ff0000",
    });
  });

  it("switches to the dark theme live, stores it and restores it on reload", () => {
    const { root } = openSettings();
    const themeSelect = root.querySelector<HTMLSelectElement>(
      ".settings-theme-select",
    );
    expect(themeSelect).not.toBeNull();
    if (!themeSelect) {
      return;
    }
    expect(Array.from(themeSelect.options, (option) => option.value)).toEqual([
      "beige",
      "classic",
      "dark",
      "win311",
    ]);

    themeSelect.value = "dark";
    themeSelect.dispatchEvent(new Event("change", { bubbles: true }));

    const style = document.documentElement.style;
    expect(document.documentElement.dataset["theme"]).toBe("dark");
    expect(style.getPropertyValue("--color-window-content-bg")).toBe(
      THEMES.dark.variables["--color-window-content-bg"],
    );
    expect(style.getPropertyValue("--color-text")).toBe(
      THEMES.dark.variables["--color-text"],
    );
    expect(
      JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? "{}"),
    ).toMatchObject({ theme: "dark", wallpaper: "auto" });
    // A fresh read (the reload path) keeps Dark; unknown ids still fall back.
    expect(loadSettings().theme).toBe("dark");
    expect(normalizeSettings({ theme: "neon" }).theme).toBe("beige");
  });

  it("switches to the Windows 3.11 skin live, stores it and clears its tokens when leaving", () => {
    const { root } = openSettings();
    const themeSelect = root.querySelector<HTMLSelectElement>(
      ".settings-theme-select",
    );
    expect(themeSelect).not.toBeNull();
    if (!themeSelect) {
      return;
    }

    themeSelect.value = "win311";
    themeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    const style = document.documentElement.style;
    const win = THEMES.win311;
    expect(document.documentElement.dataset["theme"]).toBe("win311");
    for (const [name, value] of Object.entries(win.variables)) {
      expect(style.getPropertyValue(name)).toBe(value);
    }
    expect(style.getPropertyValue("--win311-black")).toBe("#000000");
    expect(style.getPropertyValue("--win311-lightgray")).toBe("#c0c0c0");
    expect(style.getPropertyValue("--win311-bevel-raised")).toContain("inset");
    expect(style.getPropertyValue("--win311-titlebar-active-bg")).toBe(
      "var(--color-window-active-bg)",
    );
    expect(style.getPropertyValue("--win311-font")).toContain("MS Sans Serif");
    expect(style.getPropertyValue("--color-desktop-bg")).toBe("#008080");
    expect(style.getPropertyValue("--font-ui")).toBe("var(--win311-font)");
    expect(
      JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? "{}"),
    ).toMatchObject({ theme: "win311", wallpaper: "auto" });

    // Reload path: a fresh read restores the skin, and switching back to a
    // stock theme removes every win311-only token (including the UI font).
    expect(loadSettings().theme).toBe("win311");
    applyStoredSettings(document);
    expect(document.documentElement.dataset["theme"]).toBe("win311");
    themeSelect.value = "classic";
    themeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    expect(document.documentElement.dataset["theme"]).toBe("classic");
    for (const name of Object.keys(win.variables)) {
      if (!(name in THEMES.classic.variables)) {
        expect(style.getPropertyValue(name)).toBe("");
      }
    }
    expect(style.getPropertyValue("--color-desktop-bg")).toBe("#808080");
    expect(style.getPropertyValue("--win311-font")).toBe("");
  });

  it("defaults sounds and reduced motion to off and keeps stored flags", () => {
    const legacy = normalizeSettings({ theme: "dark" });
    expect(legacy.sounds).toBe(false);
    expect(legacy.reducedMotion).toBe(false);

    const stored = normalizeSettings({ sounds: true, reducedMotion: true });
    expect(stored).toMatchObject({ sounds: true, reducedMotion: true });

    applySettings(stored, document);
    expect(document.documentElement.dataset["reducedMotion"]).toBe("true");
    applySettings(DEFAULT_SETTINGS, document);
    expect(document.documentElement.dataset["reducedMotion"]).toBe("false");
  });

  it("defaults Program Manager to off and accepts only a stored boolean", () => {
    expect(loadSettings().programManager).toBe(false);
    expect(normalizeSettings({ programManager: true }).programManager).toBe(
      true,
    );
    expect(normalizeSettings({ programManager: "yes" }).programManager).toBe(
      false,
    );
    expect(normalizeSettings({}).programManager).toBe(false);
  });

  it("migrates legacy v1 settings to the current record", () => {
    localStorage.setItem(
      LEGACY_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        theme: "classic",
        wallpaper: "#123456",
        accent: "#abcdef",
        startMode: "gui",
        clock24: false,
        language: "ru",
      }),
    );

    const loaded = loadSettings();
    expect(loaded).toMatchObject({
      version: 3,
      theme: "classic",
      wallpaper: "#123456",
      accent: "#abcdef",
      startMode: "gui",
      clock24: false,
      language: "ru",
      pinnedApps: [],
      fileAssociations: { txt: "notepad", png: "paint" },
    });
    expect(
      JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? "{}"),
    ).toMatchObject({
      version: 3,
      theme: "classic",
    });
  });

  it("normalizes pinned apps and file associations", () => {
    const normalized = normalizeSettings({
      pinnedApps: ["notepad", "notepad", "bogus", "PAINT", 5],
      fileAssociations: {
        ".TXT": "paint",
        JPG: "paint",
        PNG: "bogus",
        "": "notepad",
        "a b": "notepad",
        exe: "fm",
      },
    });

    expect(normalized.pinnedApps).toEqual(["notepad", "paint"]);
    expect(normalized.fileAssociations).toEqual({
      txt: "paint",
      md: "notepad",
      markdown: "notepad",
      png: "paint",
      jpg: "paint",
      jpeg: "paint",
      webp: "media",
      gif: "media",
      mp3: "media",
      wav: "media",
      ogg: "media",
      mp4: "media",
      webm: "media",
      ogv: "media",
      exe: "fm",
    });
    expect(resolveFileApp("C:\\PIC.PNG", normalized)).toBe("paint");
    expect(resolveFileApp("C:\\PIC.JPG", normalized)).toBe("paint");
    expect(resolveFileApp("C:\\PIC.JPEG", normalized)).toBe("paint");
    expect(resolveFileApp("C:\\NOEXT", normalized)).toBe("notepad");
  });

  it("remembers a file association and still fires the changed event", () => {
    const received: unknown[] = [];
    const listener = (event: Event): void => {
      received.push((event as CustomEvent).detail);
    };
    window.addEventListener(SETTINGS_CHANGED_EVENT, listener);
    try {
      setFileAssociation(".PNG", "notepad");
      expect(loadSettings().fileAssociations["png"]).toBe("notepad");
      expect(resolveFileApp("C:\\PIC.PNG")).toBe("notepad");
    } finally {
      window.removeEventListener(SETTINGS_CHANGED_EVENT, listener);
    }
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      fileAssociations: { png: "notepad" },
    });
  });

  it("ignores malformed stored values and falls back to defaults", () => {
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        theme: "neon",
        wallpaper: "linear-gradient(red, blue)",
        accent: "not-a-color",
        startMode: "windows",
        clock24: "yes",
      }),
    );
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("restores appearance and start mode from localStorage at start-up", () => {
    saveSettings({
      ...DEFAULT_SETTINGS,
      theme: "classic",
      wallpaper: "#123456",
      accent: "#abcdef",
      startMode: "gui",
      clock24: false,
    });
    document.documentElement.removeAttribute("style");

    const restored = applyStoredSettings(document);

    expect(restored.startMode).toBe("gui");
    expect(restored.clock24).toBe(false);
    expect(
      document.documentElement.style.getPropertyValue("--color-desktop-bg"),
    ).toBe("#123456");
    expect(
      document.documentElement.style.getPropertyValue("--color-accent"),
    ).toBe("#abcdef");
    expect(document.documentElement.dataset["theme"]).toBe("classic");
    expect(shouldStartInGui()).toBe(true);
  });

  it("persists the start mode for the next launch", () => {
    changeSettings({ startMode: "gui" });
    expect(loadSettings().startMode).toBe("gui");
    expect(shouldStartInGui()).toBe(true);
    const stored = JSON.parse(
      localStorage.getItem(SETTINGS_STORAGE_KEY) ?? "{}",
    ) as Record<string, unknown>;
    expect(stored["startMode"]).toBe("gui");

    changeSettings({ startMode: "dos" });
    expect(loadSettings().startMode).toBe("dos");
    expect(shouldStartInGui()).toBe(false);
  });

  it("formats taskbar and Settings clocks in 24-hour and 12-hour styles", () => {
    const morning = new Date(2026, 0, 1, 9, 5, 0);
    const afternoon = new Date(2026, 0, 1, 15, 5, 6);
    expect(formatTaskbarClock(morning, true)).toBe("09:05");
    expect(formatTaskbarClock(afternoon, false)).toBe("03:05 PM");
    expect(formatSettingsDateTime(morning, true)).toBe(
      "Thursday, January 1, 2026 · 09:05:00",
    );
    expect(formatSettingsDateTime(afternoon, false)).toBe(
      "Thursday, January 1, 2026 · 03:05:06 PM",
    );
  });

  it("provides the documented shortcut list", () => {
    const allKeys = SHORTCUTS.flatMap((shortcut) => shortcut.keys);
    for (const key of [
      "F1",
      "Alt+Q",
      "Shift+Alt+Q",
      "Alt+W",
      "Alt+Tab",
      "Alt+F4",
      "Meta",
      "F2",
      "Ctrl+N",
      "Ctrl+O",
      "Ctrl+S",
      "Ctrl+F",
      "Ctrl+H",
      "Ctrl+Z",
      "Ctrl+Y",
      "Ctrl+Shift+C",
      "Ctrl+Shift+V",
    ]) {
      expect(allKeys).toContain(key);
    }
    expect(
      SHORTCUTS.filter((shortcut) => shortcut.note !== undefined).length,
    ).toBeGreaterThan(0);
  });

  it("restores the VFS factory seed through the reset helper", async () => {
    const vfs = new MemoryVfs();
    await vfs.writeFile("C:\\scratch.txt", "scratch");
    expect(await vfs.exists("C:\\scratch.txt")).toEqual({
      ok: true,
      value: true,
    });

    const result = await resetVfsToFactorySeed(vfs);

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await vfs.exists("C:\\scratch.txt")).toEqual({
      ok: true,
      value: false,
    });
    expect(await vfs.exists("C:\\AUTOEXEC.BAT")).toEqual({
      ok: true,
      value: true,
    });
    expect(await vfs.exists("C:\\DESKWEB\\DOCS\\README.TXT")).toEqual({
      ok: true,
      value: true,
    });
  });
});

describe("Settings app", () => {
  it("registers as a resizable Settings singleton with the gear icon", () => {
    const apps = new AppRegistryImpl();
    registerApps(apps);
    const definition = apps.get("settings");
    expect(definition).toMatchObject({
      id: "settings",
      title: "Settings",
      icon: "⚙️",
      singleton: true,
      resizable: true,
    });
  });

  it("applies theme, wallpaper, accent and start-mode controls immediately", () => {
    const { root } = openSettings();

    const themeSelect = root.querySelector<HTMLSelectElement>(
      ".settings-theme-select",
    );
    expect(themeSelect).not.toBeNull();
    if (!themeSelect) {
      return;
    }
    themeSelect.value = "classic";
    themeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    expect(loadSettings().theme).toBe("classic");
    expect(
      document.documentElement.style.getPropertyValue("--color-desktop-bg"),
    ).toBe("#808080");

    const wallpaper = root.querySelector<HTMLButtonElement>(
      '.settings-wallpaper[data-wallpaper="#008080"]',
    );
    expect(wallpaper).not.toBeNull();
    wallpaper?.click();
    expect(loadSettings().wallpaper).toBe("#008080");
    expect(
      document.documentElement.style.getPropertyValue("--color-desktop-bg"),
    ).toBe("#008080");

    const accent = root.querySelector<HTMLButtonElement>(
      '.settings-accent[data-accent="#ff0000"]',
    );
    expect(accent).not.toBeNull();
    accent?.click();
    expect(loadSettings().accent).toBe("#ff0000");
    expect(
      document.documentElement.style.getPropertyValue("--color-accent"),
    ).toBe("#ff0000");
    expect(
      document.documentElement.style.getPropertyValue(
        "--color-window-active-bg",
      ),
    ).toBe("#ff0000");

    const gui = root.querySelector<HTMLInputElement>(
      '.settings-start-mode[value="gui"]',
    );
    expect(gui).not.toBeNull();
    if (!gui) {
      return;
    }
    gui.checked = true;
    gui.dispatchEvent(new Event("change", { bubbles: true }));
    expect(loadSettings().startMode).toBe("gui");
    expect(shouldStartInGui()).toBe(true);

    const stored = JSON.parse(
      localStorage.getItem(SETTINGS_STORAGE_KEY) ?? "{}",
    ) as Record<string, unknown>;
    expect(stored["theme"]).toBe("classic");
    expect(stored["wallpaper"]).toBe("#008080");
    expect(stored["accent"]).toBe("#ff0000");
    expect(stored["startMode"]).toBe("gui");
  });

  it("shows the current sections, the live clock, shortcuts and in-window confirmations", async () => {
    const { root, vfs } = openSettings();

    const sections = Array.from(
      root.querySelectorAll<HTMLElement>("[data-settings-section]"),
      (section) => section.dataset["settingsSection"],
    );
    expect(sections).toEqual([
      "appearance",
      "win311",
      "system",
      "profiles",
      "desktops",
      "dapps",
      "data",
      "shortcuts",
    ]);

    expect(root.querySelectorAll(".settings-shortcut").length).toBe(
      SHORTCUTS.length,
    );
    const shortcutsText =
      root.querySelector(".settings-shortcuts")?.textContent ?? "";
    expect(shortcutsText).toContain("Ctrl+Shift+C");
    expect(shortcutsText).toContain("Alt+Tab");

    const clock = root.querySelector<HTMLElement>(".settings-clock");
    expect(clock?.textContent ?? "").toMatch(/\d{4}/);
    expect(clock?.textContent ?? "").toContain(":");

    const historyKey = "deskweb.shell.history";
    localStorage.setItem(historyKey, JSON.stringify(["dir"]));

    await vfs.writeFile("C:\\scratch.txt", "keep me");
    const vfsButton = root.querySelector<HTMLButtonElement>(
      ".settings-reset-vfs",
    );
    const vfsConfirm = root.querySelector<HTMLElement>(
      '.settings-confirm[data-confirm="vfs"]',
    );
    expect(vfsButton).not.toBeNull();
    expect(vfsConfirm).not.toBeNull();
    if (!vfsButton || !vfsConfirm) {
      return;
    }
    expect(vfsConfirm.hidden).toBe(true);
    vfsButton.click();
    expect(vfsConfirm.hidden).toBe(false);
    vfsConfirm
      .querySelector<HTMLButtonElement>(".settings-confirm-no")
      ?.click();
    expect(vfsConfirm.hidden).toBe(true);
    expect(await vfs.exists("C:\\scratch.txt")).toEqual({
      ok: true,
      value: true,
    });

    const reloadSpy = vi.fn();
    window.addEventListener(RELOAD_REQUEST_EVENT, reloadSpy);
    vfsButton.click();
    vfsConfirm
      .querySelector<HTMLButtonElement>(".settings-confirm-yes")
      ?.click();
    await vi.waitFor(async () => {
      expect(await vfs.exists("C:\\scratch.txt")).toEqual({
        ok: true,
        value: false,
      });
    });
    expect(await vfs.exists("C:\\AUTOEXEC.BAT")).toEqual({
      ok: true,
      value: true,
    });
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(historyKey)).toBe(JSON.stringify(["dir"]));
    window.removeEventListener(RELOAD_REQUEST_EVENT, reloadSpy);

    localStorage.setItem(
      WM_LAYOUT_STORAGE_KEY,
      JSON.stringify({ mode: "tiled", windows: [] }),
    );
    const layoutButton = root.querySelector<HTMLButtonElement>(
      ".settings-reset-layout",
    );
    const layoutConfirm = root.querySelector<HTMLElement>(
      '.settings-confirm[data-confirm="layout"]',
    );
    expect(layoutButton).not.toBeNull();
    expect(layoutConfirm).not.toBeNull();
    if (!layoutButton || !layoutConfirm) {
      return;
    }
    const layoutSpy = vi.fn();
    window.addEventListener(WM_RESET_LAYOUT_EVENT, layoutSpy);
    expect(layoutConfirm.hidden).toBe(true);
    layoutButton.click();
    expect(layoutConfirm.hidden).toBe(false);
    layoutConfirm
      .querySelector<HTMLButtonElement>(".settings-confirm-no")
      ?.click();
    expect(layoutConfirm.hidden).toBe(true);
    expect(localStorage.getItem(WM_LAYOUT_STORAGE_KEY)).not.toBeNull();

    layoutButton.click();
    layoutConfirm
      .querySelector<HTMLButtonElement>(".settings-confirm-yes")
      ?.click();
    expect(localStorage.getItem(WM_LAYOUT_STORAGE_KEY)).toBeNull();
    expect(layoutSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(historyKey)).toBe(JSON.stringify(["dir"]));
    window.removeEventListener(WM_RESET_LAYOUT_EVENT, layoutSpy);
  });
});

describe("Settings PWA installation", () => {
  it("enables the Install button only while the install prompt is deferred", async () => {
    installPrompt.attach();
    try {
      let promptCalls = 0;
      const event = new Event("beforeinstallprompt", { cancelable: true });
      Object.defineProperties(event, {
        prompt: {
          value: () => {
            promptCalls += 1;
            return Promise.resolve();
          },
        },
        userChoice: {
          value: Promise.resolve({ outcome: "accepted", platform: "web" }),
        },
      });
      window.dispatchEvent(event);

      const { root } = openSettings();
      const button = root.querySelector<HTMLButtonElement>(
        ".settings-install-button",
      );
      const status = root.querySelector<HTMLElement>(
        ".settings-install-status",
      );
      expect(button?.disabled).toBe(false);
      expect(status?.textContent).toContain("Install DeskWeb as a standalone");

      button?.click();
      await vi.waitFor(() => {
        expect(status?.textContent).toContain("Installation accepted");
      });
      expect(promptCalls).toBe(1);
      expect(button?.disabled).toBe(true);
    } finally {
      installPrompt.detach();
    }
  });

  it("explains the fallback when installation is unavailable", () => {
    const { root } = openSettings();
    const button = root.querySelector<HTMLButtonElement>(
      ".settings-install-button",
    );
    const status = root.querySelector<HTMLElement>(".settings-install-status");
    expect(button?.disabled).toBe(true);
    expect(status?.textContent).toContain(
      "Installation is not available in this browser",
    );
  });
});
