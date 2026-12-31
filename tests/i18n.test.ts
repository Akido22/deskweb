import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ENGLISH_TRANSLATIONS,
  RUSSIAN_TRANSLATIONS,
  getLanguage,
  setLanguage,
  t,
  translate,
} from "../src/i18n";
import { settingsApp } from "../src/apps/settings";
import { aboutApp } from "../src/apps/about";
import { notepadApp } from "../src/apps/notepad";
import {
  AppRegistryImpl,
  type AppContext,
  type WindowHandle,
} from "../src/kernel/apps";
import { createAppServices } from "../src/kernel/services";
import {
  SETTINGS_STORAGE_KEY,
  changeSettings,
  loadSettings,
  saveSettings,
  type DeskwebSettings,
} from "../src/settings/store";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";
import { formatVfsError } from "../src/shell/format";
import { MemoryVfs } from "../src/vfs";
import { StartMenu } from "../src/wm/startmenu";

const dummyIo: TerminalIO = {
  write: () => undefined,
  writeLine: () => undefined,
  clear: () => undefined,
  onLine: () => undefined,
};

const handle: WindowHandle = {
  id: "win-i18n",
  setTitle: () => undefined,
  close: () => undefined,
  minimize: () => undefined,
  maximize: () => undefined,
  restore: () => undefined,
  focus: () => undefined,
  getSize: () => ({ w: 600, h: 540 }),
};

function createContext(): AppContext {
  const apps = new AppRegistryImpl();
  const vfs = new MemoryVfs();
  const shell = new Shell({ vfs, io: dummyIo, apps, mode: "windowed" });
  return {
    vfs,
    shell,
    apps,
    window: handle,
    ...createAppServices("settings", { storage: localStorage }),
  };
}

function setStoredLanguage(language: "en" | "ru"): void {
  const settings: DeskwebSettings = {
    ...loadSettings(),
    language,
  };
  saveSettings(settings, localStorage);
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  document.documentElement.removeAttribute("lang");
});

afterEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  document.documentElement.removeAttribute("lang");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("i18n", () => {
  it("defaults to English and keeps the stock English strings", () => {
    expect(getLanguage()).toBe("en");
    expect(t("settings.title")).toBe("Settings");
    expect(t("start.shutdown")).toBe("Shutdown");
    expect(t("app.notepad.title")).toBe("Notepad");
  });

  it("interpolates parameters", () => {
    expect(t("taskmgr.ended", { title: "Notepad", id: "win-1" })).toBe(
      "Ended task Notepad (win-1).",
    );
  });

  it("falls back to English and then to the key for missing entries", () => {
    const ru = RUSSIAN_TRANSLATIONS as Record<string, string>;
    const saved = ru["settings.title"];
    delete ru["settings.title"];
    try {
      expect(translate("settings.title", undefined, "ru")).toBe("Settings");
      expect(translate("no.such.key", undefined, "ru")).toBe("no.such.key");
    } finally {
      ru["settings.title"] = saved;
    }
  });

  it("provides a Russian value for every English key", () => {
    for (const key of Object.keys(ENGLISH_TRANSLATIONS)) {
      expect(
        typeof RUSSIAN_TRANSLATIONS[key],
        `missing Russian translation for ${key}`,
      ).toBe("string");
    }
  });

  it("persists the language in settings and localStorage", () => {
    expect(setLanguage("ru", localStorage)).toBe("ru");
    expect(getLanguage(localStorage)).toBe("ru");
    expect(loadSettings(localStorage).language).toBe("ru");
    const stored: unknown = JSON.parse(
      localStorage.getItem(SETTINGS_STORAGE_KEY) ?? "{}",
    );
    expect(stored).toMatchObject({ language: "ru" });

    expect(setLanguage("en", localStorage)).toBe("en");
    expect(t("settings.title")).toBe("Settings");
  });

  it("applies the language and notifies the settings store", () => {
    changeSettings({ language: "ru" }, document, localStorage);
    expect(loadSettings(localStorage).language).toBe("ru");
    expect(document.documentElement.lang).toBe("ru");
    expect(t("settings.title")).toBe("Настройки");
  });

  it("localizes application titles", () => {
    expect(aboutApp.title).toBe("About");
    expect(notepadApp.title).toBe("Notepad");
    setStoredLanguage("ru");
    expect(aboutApp.title).toBe("О программе");
    expect(notepadApp.title).toBe("Блокнот");
    expect(settingsApp.title).toBe("Настройки");
  });

  it("shows Russian Settings strings after the language is stored", () => {
    setStoredLanguage("ru");
    const ctx = createContext();
    const instance = settingsApp.create(ctx);
    document.body.append(instance.root);
    try {
      expect(instance.root.querySelector(".settings-title")?.textContent).toBe(
        "Настройки",
      );
      const headings = Array.from(
        instance.root.querySelectorAll(".settings-heading"),
      ).map((heading) => heading.textContent);
      expect(headings).toEqual([
        "Оформление",
        "Windows 3.11",
        "Система",
        "Профили",
        "Рабочие столы",
        "Приложения",
        "Данные",
        "Горячие клавиши",
      ]);
      const languageSelect = instance.root.querySelector<HTMLSelectElement>(
        ".settings-language-select",
      );
      expect(languageSelect?.value).toBe("ru");
      expect(
        languageSelect?.querySelector<HTMLOptionElement>('option[value="ru"]')
          ?.textContent,
      ).toBe("Русский");
    } finally {
      instance.dispose?.();
      instance.root.remove();
    }
  });

  it("switching Settings language saves it and relabels the panel live", () => {
    const ctx = createContext();
    const instance = settingsApp.create(ctx);
    document.body.append(instance.root);
    try {
      const languageSelect = instance.root.querySelector<HTMLSelectElement>(
        ".settings-language-select",
      );
      expect(languageSelect).not.toBeNull();
      if (!languageSelect) {
        return;
      }
      languageSelect.value = "ru";
      languageSelect.dispatchEvent(new Event("change"));

      expect(loadSettings(localStorage).language).toBe("ru");
      expect(t("settings.title")).toBe("Настройки");
      expect(instance.root.querySelector(".settings-title")?.textContent).toBe(
        "Настройки",
      );
      expect(
        Array.from(instance.root.querySelectorAll(".settings-heading")).map(
          (heading) => heading.textContent,
        ),
      ).toEqual([
        "Оформление",
        "Windows 3.11",
        "Система",
        "Профили",
        "Рабочие столы",
        "Приложения",
        "Данные",
        "Горячие клавиши",
      ]);
      const rebuiltSelect = instance.root.querySelector<HTMLSelectElement>(
        ".settings-language-select",
      );
      expect(rebuiltSelect?.value).toBe("ru");
      expect(instance.root.querySelector(".settings-status")?.textContent).toBe(
        "Язык: Русский.",
      );
    } finally {
      instance.dispose?.();
      instance.root.remove();
    }
  });

  it("shows Russian Start menu labels", () => {
    setStoredLanguage("ru");
    const menu = new StartMenu(document, {
      onOpenApp: () => undefined,
      onToggleMode: () => undefined,
      onShutdown: () => undefined,
      getModeLabel: () => "Мозаика",
    });
    try {
      expect(menu.element.getAttribute("aria-label")).toBe("Меню «Пуск»");
      const notepad = menu.element.querySelector<HTMLButtonElement>(
        '[data-app-id="notepad"]',
      );
      expect(notepad?.textContent).toBe("Блокнот");
      expect(
        menu.element.querySelector<HTMLButtonElement>('[data-app-id="fm"]')
          ?.textContent,
      ).toBe("Проводник");
      expect(
        menu.element.querySelector<HTMLButtonElement>(
          '[data-action="shutdown"]',
        )?.textContent,
      ).toBe("Завершение работы");
    } finally {
      menu.dispose();
    }
  });

  it("localizes VFS errors and keeps English as the default", () => {
    expect(
      formatVfsError({
        code: "E_NOT_FOUND",
        message: "File not found",
        path: "c:\\missing.txt",
      }),
    ).toBe("File not found: c:\\missing.txt");
    expect(
      formatVfsError({
        code: "E_PATH_ESCAPE",
        message: "Cannot go above root",
      }),
    ).toBe("Cannot go above root");

    setStoredLanguage("ru");
    expect(
      formatVfsError({
        code: "E_NOT_FOUND",
        message: "File not found",
        path: "c:\\missing.txt",
      }),
    ).toBe("Файл не найден: c:\\missing.txt");
    expect(
      formatVfsError({
        code: "E_PATH_ESCAPE",
        message: "Cannot go above root",
      }),
    ).toBe("Нельзя подняться выше корня");
  });
});
