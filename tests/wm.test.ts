import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AppRegistryImpl,
  type AppContext,
  type AppDefinition,
  type AppInstance,
} from "../src/kernel/apps";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";
import { MemoryVfs } from "../src/vfs";
import {
  PINNABLE_APP_IDS,
  changeSettings,
  loadSettings,
} from "../src/settings/store";
import { hasPixelIcon } from "../src/ui/app-icons";
import { DESKTOP_SHORTCUTS_STORAGE_KEY } from "../src/wm/shortcuts";
import {
  createWindowManager,
  type WindowManagerImpl,
  type WindowState,
} from "../src/wm/wm";
import { MOBILE_WINDOW_MARGIN } from "../src/wm/layout";
import { TOAST_TTL_MS } from "../src/wm/toast";

interface AppCounters {
  created: number;
  disposed: number;
  focused: number;
  blurred: number;
  args: unknown[];
  languageChanges: number;
}

interface Environment {
  wm: WindowManagerImpl;
  apps: AppRegistryImpl;
  shell: Shell;
  root: HTMLElement;
  counters: Map<string, AppCounters>;
}

const environments: Environment[] = [];

const dummyIO: TerminalIO = {
  write: () => undefined,
  writeLine: () => undefined,
  clear: () => undefined,
  onLine: () => undefined,
};

function registerTestApps(
  apps: AppRegistryImpl,
  counters: Map<string, AppCounters>,
): void {
  const definitions: Array<{
    id: string;
    title: string;
    icon: string;
    defaultSize: { w: number; h: number };
    minSize?: { w: number; h: number };
    resizable?: boolean;
  }> = [
    {
      id: "notepad",
      get title() {
        return loadSettings().language === "ru" ? "Блокнот" : "Notepad";
      },
      icon: "📝",
      defaultSize: { w: 400, h: 300 },
      minSize: { w: 300, h: 200 },
    },
    {
      id: "calc",
      title: "Calculator",
      icon: "🧮",
      defaultSize: { w: 280, h: 300 },
    },
    {
      id: "fm",
      title: "File Manager",
      icon: "📁",
      defaultSize: { w: 500, h: 400 },
    },
    {
      id: "paint",
      title: "Paint",
      icon: "🎨",
      defaultSize: { w: 500, h: 420 },
    },
    {
      id: "terminal",
      title: "Terminal",
      icon: "⌨️",
      defaultSize: { w: 520, h: 360 },
    },
    {
      id: "about",
      title: "About",
      icon: "ℹ️",
      defaultSize: { w: 320, h: 220 },
    },
  ];

  for (const item of definitions) {
    const counter: AppCounters = {
      created: 0,
      disposed: 0,
      focused: 0,
      blurred: 0,
      args: [],
      languageChanges: 0,
    };
    counters.set(item.id, counter);
    const definition: AppDefinition = {
      id: item.id,
      get title() {
        return item.title;
      },
      icon: item.icon,
      defaultSize: item.defaultSize,
      minSize: item.minSize,
      resizable: item.resizable,
      singleton: true,
      create: (): AppInstance => {
        counter.created += 1;
        const root = document.createElement("div");
        root.className = `app-root app-${item.id}`;
        return {
          root,
          dispose: () => {
            counter.disposed += 1;
          },
          onFocus: () => {
            counter.focused += 1;
          },
          onBlur: () => {
            counter.blurred += 1;
          },
          onArgs: (args) => {
            counter.args.push(args);
          },
          onLanguageChange: () => {
            counter.languageChanges += 1;
          },
        };
      },
    };
    apps.register(definition);
  }
}

function setupEnvironment(): Environment {
  const apps = new AppRegistryImpl();
  const counters = new Map<string, AppCounters>();
  registerTestApps(apps, counters);
  const vfs = new MemoryVfs();
  const shell = new Shell({ vfs, io: dummyIO, apps, mode: "fullscreen" });
  const root = document.createElement("div");
  document.body.append(root);
  const wm = createWindowManager({ vfs, shell, apps });
  wm.mount(root);
  const environment: Environment = { wm, apps, shell, root, counters };
  environments.push(environment);
  return environment;
}

function windowElement(root: HTMLElement, id: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(
    `.wm-window[data-window-id="${id}"]`,
  );
  if (!element) {
    throw new Error(`Window ${id} is not in the DOM`);
  }
  return element;
}

function titlebar(root: HTMLElement, id: string): HTMLElement {
  const element = windowElement(root, id).querySelector<HTMLElement>(
    ".wm-titlebar",
  );
  if (!element) {
    throw new Error(`Window ${id} has no titlebar`);
  }
  return element;
}

function dispatchPointer(
  target: EventTarget,
  type: "pointerdown" | "pointermove" | "pointerup",
  clientX: number,
  clientY: number,
): void {
  target.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX,
      clientY,
    }),
  );
}

function dragWindow(
  root: HTMLElement,
  id: string,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): void {
  const bar = titlebar(root, id);
  dispatchPointer(bar, "pointerdown", fromX, fromY);
  dispatchPointer(document, "pointermove", toX, toY);
  dispatchPointer(document, "pointerup", toX, toY);
}

function resizeWindow(
  root: HTMLElement,
  id: string,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): void {
  const handle = windowElement(root, id).querySelector<HTMLElement>(
    ".wm-resize-handle",
  );
  if (!handle) {
    throw new Error(`Window ${id} has no resize handle`);
  }
  dispatchPointer(handle, "pointerdown", fromX, fromY);
  dispatchPointer(document, "pointermove", toX, toY);
  dispatchPointer(document, "pointerup", toX, toY);
}

function stateOf(wm: WindowManagerImpl, id: string): WindowState {
  const state = wm.getState(id);
  if (!state) {
    throw new Error(`Window ${id} has no state`);
  }
  return state;
}

function pressKey(
  key: string,
  options: KeyboardEventInit = {},
  target: EventTarget = document,
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  target.dispatchEvent(event);
  return event;
}

function releaseKey(key: string, target: EventTarget = document): void {
  target.dispatchEvent(
    new KeyboardEvent("keyup", { key, bubbles: true, cancelable: true }),
  );
}

function contextClick(target: EventTarget, clientX = 100, clientY = 100): void {
  target.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX,
      clientY,
    }),
  );
}

function menuLabels(root: HTMLElement): Array<string | null> {
  return Array.from(
    root.querySelectorAll<HTMLElement>(".context-menu-item"),
    (item) => item.textContent,
  );
}

function focusedWindowId(wm: WindowManagerImpl): string | undefined {
  return wm.list().find((info) => info.focused)?.id;
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});

afterEach(() => {
  for (const environment of environments.splice(0)) {
    environment.wm.dispose();
    environment.root.remove();
  }
  document.body.replaceChildren();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("WindowManager windows", () => {
  it("open creates a window in list() and in the taskbar", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    expect(windowElement(env.root, handle.id)).toBeTruthy();
    expect(env.wm.list()).toEqual([
      expect.objectContaining({
        id: handle.id,
        appId: "notepad",
        title: "Notepad",
        focused: true,
      }),
    ]);
    const buttons = env.root.querySelectorAll(".taskbar-window-button");
    expect(buttons).toHaveLength(1);
    expect(
      env.root.querySelector(
        `.taskbar-window-button[data-window-id="${handle.id}"]`,
      ),
    ).not.toBeNull();
  });

  it("passes host services to each application context", () => {
    const env = setupEnvironment();
    let captured: AppContext | null = null;
    env.apps.register({
      id: "service-probe",
      title: "Service probe",
      icon: "?",
      defaultSize: { w: 200, h: 150 },
      storageNamespace: "deskweb.probe.",
      create: (ctx) => {
        captured = ctx;
        return { root: document.createElement("div") };
      },
    });
    env.wm.open("service-probe");
    expect(captured).not.toBeNull();
    const ctx = captured as AppContext | null;
    if (!ctx) {
      return;
    }
    ctx.storage.set("key", { value: 1 });
    expect(localStorage.getItem("deskweb.probe.key")).toBe('{"value":1}');
    expect(typeof ctx.settings.update).toBe("function");
    expect(typeof ctx.dialogs.confirm).toBe("function");
    expect(typeof ctx.bus.emit).toBe("function");
  });

  it("close removes the window and its taskbar button and disposes the app", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    env.wm.close(handle.id);
    expect(env.wm.getState(handle.id)).toBeUndefined();
    expect(
      env.root.querySelector(`[data-window-id="${handle.id}"]`),
    ).toBeNull();
    expect(
      env.root.querySelector(
        `.taskbar-window-button[data-window-id="${handle.id}"]`,
      ),
    ).toBeNull();
    expect(env.counters.get("notepad")?.disposed).toBe(1);
    env.wm.close(handle.id);
    env.wm.focus(handle.id);
  });

  it("focus brings a window to the top of the z-order", () => {
    const env = setupEnvironment();
    const first = env.wm.open("notepad");
    const second = env.wm.open("calc");
    env.wm.focus(first.id);
    const firstState = stateOf(env.wm, first.id);
    const secondState = stateOf(env.wm, second.id);
    expect(firstState.z).toBeGreaterThan(secondState.z);
    expect(windowElement(env.root, first.id).style.zIndex).toBe(
      String(1000 + firstState.z),
    );
    expect(env.wm.list().find((info) => info.focused)?.id).toBe(first.id);
    expect(env.counters.get("notepad")?.focused).toBeGreaterThan(0);
    expect(env.counters.get("calc")?.blurred).toBeGreaterThan(0);
  });

  it("singleton open focuses the existing window instead of creating a second", () => {
    const env = setupEnvironment();
    const first = env.wm.open("notepad");
    const second = env.wm.open("notepad");
    expect(second.id).toBe(first.id);
    expect(env.wm.list()).toHaveLength(1);
    expect(env.counters.get("notepad")?.created).toBe(1);
  });

  it("passes open arguments to new and existing singleton instances", () => {
    const env = setupEnvironment();
    const first = env.wm.open("notepad", { path: "C:\\a.txt" });
    const second = env.wm.open("notepad", { path: "C:\\b.txt" });
    expect(second.id).toBe(first.id);
    expect(env.counters.get("notepad")?.args).toEqual([
      { path: "C:\\a.txt" },
      { path: "C:\\b.txt" },
    ]);
  });

  it("minimize hides the window but keeps its taskbar button; clicking the button restores it", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    handle.minimize();
    expect(stateOf(env.wm, handle.id).minimized).toBe(true);
    expect(windowElement(env.root, handle.id).hidden).toBe(true);
    const button = env.root.querySelector<HTMLButtonElement>(
      `.taskbar-window-button[data-window-id="${handle.id}"]`,
    );
    expect(button).not.toBeNull();
    button?.click();
    expect(stateOf(env.wm, handle.id).minimized).toBe(false);
    expect(windowElement(env.root, handle.id).hidden).toBe(false);
    expect(env.wm.list()[0]?.focused).toBe(true);
  });

  it("maximize fills the work area and restore returns the previous rectangle", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    const initial = stateOf(env.wm, handle.id);
    const area = env.wm.getWorkArea();
    handle.maximize();
    const maximized = stateOf(env.wm, handle.id);
    expect(maximized.maximized).toBe(true);
    expect(maximized).toMatchObject({
      x: 0,
      y: 0,
      w: area.w,
      h: area.h,
    });
    handle.restore();
    const restored = stateOf(env.wm, handle.id);
    expect(restored.maximized).toBe(false);
    expect(restored).toMatchObject({
      x: initial.x,
      y: initial.y,
      w: initial.w,
      h: initial.h,
    });
  });

  it("setTitle updates the window title, state, list and taskbar", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    handle.setTitle("Notes.txt");
    expect(stateOf(env.wm, handle.id).title).toBe("Notes.txt");
    expect(env.wm.list()[0]?.title).toBe("Notes.txt");
    expect(
      windowElement(env.root, handle.id).querySelector(".wm-title")
        ?.textContent,
    ).toBe("Notes.txt");
    expect(
      env.root.querySelector(
        `.taskbar-window-button[data-window-id="${handle.id}"] .taskbar-window-title`,
      )?.textContent,
    ).toBe("Notes.txt");
  });
});

describe("WindowManager drag and resize", () => {
  it("drags a window with the titlebar and clamps it to the desktop", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    const before = stateOf(env.wm, handle.id);
    dragWindow(env.root, handle.id, 100, 100, 150, 130);
    const moved = stateOf(env.wm, handle.id);
    expect(moved.x).toBe(before.x + 50);
    expect(moved.y).toBe(before.y + 30);

    dragWindow(env.root, handle.id, 100, 100, -10000, -10000);
    expect(stateOf(env.wm, handle.id)).toMatchObject({ x: 0, y: 0 });

    const area = env.wm.getWorkArea();
    dragWindow(env.root, handle.id, 100, 100, 10000, 10000);
    const clamped = stateOf(env.wm, handle.id);
    expect(clamped.x).toBe(area.w - clamped.w);
    expect(clamped.y).toBe(area.h - clamped.h);
  });

  it("resize respects the application minSize", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    resizeWindow(env.root, handle.id, 100, 100, -500, -500);
    const state = stateOf(env.wm, handle.id);
    expect(state.w).toBe(300);
    expect(state.h).toBe(200);
  });

  it("ignores drag and resize when the window is maximized", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    handle.maximize();
    const maximized = stateOf(env.wm, handle.id);
    dragWindow(env.root, handle.id, 100, 100, 180, 160);
    resizeWindow(env.root, handle.id, 100, 100, 160, 160);
    expect(stateOf(env.wm, handle.id)).toMatchObject({
      x: maximized.x,
      y: maximized.y,
      w: maximized.w,
      h: maximized.h,
    });
  });
});

describe("WindowManager responsive layout", () => {
  it("fits new windows inside a narrow touch viewport", () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(390);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(800);
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    const area = env.wm.getWorkArea();
    expect(area).toEqual({ w: 390, h: 768 });
    expect(stateOf(env.wm, handle.id)).toMatchObject({
      x: MOBILE_WINDOW_MARGIN,
      y: MOBILE_WINDOW_MARGIN,
      w: area.w - MOBILE_WINDOW_MARGIN * 2,
      h: area.h - MOBILE_WINDOW_MARGIN * 2,
    });

    dragWindow(env.root, handle.id, 100, 100, 10000, 10000);
    const clamped = stateOf(env.wm, handle.id);
    expect(clamped.x).toBe(area.w - clamped.w);
    expect(clamped.y).toBe(area.h - clamped.h);
  });
});

describe("WindowManager modes", () => {
  it("tiled mode lays out two windows as two columns", () => {
    const env = setupEnvironment();
    const first = env.wm.open("notepad");
    const second = env.wm.open("calc");
    env.wm.setMode("tiled");
    const area = env.wm.getWorkArea();
    const a = stateOf(env.wm, first.id);
    const b = stateOf(env.wm, second.id);
    expect(env.wm.getMode()).toBe("tiled");
    expect(a).toMatchObject({
      x: 0,
      y: 0,
      w: Math.floor(area.w / 2),
      h: area.h,
    });
    expect(b).toMatchObject({
      x: Math.floor(area.w / 2),
      y: 0,
      w: area.w - Math.floor(area.w / 2),
      h: area.h,
    });

    const third = env.wm.open("fm");
    const c = stateOf(env.wm, third.id);
    expect(c.w).toBe(Math.floor(area.w / 2));
    expect(c.h).toBe(Math.floor(area.h / 2));
    expect(c.y).toBe(Math.floor(area.h / 2));
  });

  it("tiled mode hides maximize and resize controls and ignores pointer gestures", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    env.wm.open("calc");
    env.wm.setMode("tiled");
    const element = windowElement(env.root, handle.id);
    expect(
      element.querySelector<HTMLButtonElement>(".wm-btn-max")?.hidden,
    ).toBe(true);
    expect(
      element.querySelector<HTMLElement>(".wm-resize-handle")?.hidden,
    ).toBe(true);

    const before = stateOf(env.wm, handle.id);
    dragWindow(env.root, handle.id, 100, 100, 220, 180);
    resizeWindow(env.root, handle.id, 100, 100, 220, 180);
    expect(stateOf(env.wm, handle.id)).toMatchObject({
      x: before.x,
      y: before.y,
      w: before.w,
      h: before.h,
    });
  });

  it("switching back to floating restores the previous floating rectangles", () => {
    const env = setupEnvironment();
    const first = env.wm.open("notepad");
    const second = env.wm.open("calc");
    dragWindow(env.root, first.id, 100, 100, 160, 140);
    const before = {
      first: stateOf(env.wm, first.id),
      second: stateOf(env.wm, second.id),
    };
    env.wm.setMode("tiled");
    env.wm.setMode("floating");
    expect(stateOf(env.wm, first.id)).toMatchObject({
      x: before.first.x,
      y: before.first.y,
      w: before.first.w,
      h: before.first.h,
    });
    expect(stateOf(env.wm, second.id)).toMatchObject({
      x: before.second.x,
      y: before.second.y,
      w: before.second.w,
      h: before.second.h,
    });
    expect(env.wm.getMode()).toBe("floating");
  });
});

describe("WindowManager persistence", () => {
  it("saveLayout/restoreLayout round-trips windows, positions, sizes and mode", async () => {
    const env = setupEnvironment();
    const first = env.wm.open("notepad");
    const second = env.wm.open("calc");
    dragWindow(env.root, first.id, 100, 100, 160, 140);
    resizeWindow(env.root, second.id, 100, 100, 140, 130);
    const savedFirst = stateOf(env.wm, first.id);
    const savedSecond = stateOf(env.wm, second.id);

    expect((await env.wm.saveLayout()).ok).toBe(true);
    env.wm.open("paint");
    expect(env.wm.list()).toHaveLength(3);

    expect((await env.wm.restoreLayout()).ok).toBe(true);
    const restored = env.wm.list();
    expect(restored.map((info) => info.appId)).toEqual(["notepad", "calc"]);
    expect(restored).toHaveLength(2);
    expect(env.wm.getMode()).toBe("floating");
    expect(stateOf(env.wm, restored[0]?.id ?? "")).toMatchObject({
      x: savedFirst.x,
      y: savedFirst.y,
      w: savedFirst.w,
      h: savedFirst.h,
    });
    expect(stateOf(env.wm, restored[1]?.id ?? "")).toMatchObject({
      x: savedSecond.x,
      y: savedSecond.y,
      w: savedSecond.w,
      h: savedSecond.h,
    });
  });

  it("round-trips the tiled mode", async () => {
    const env = setupEnvironment();
    env.wm.open("notepad");
    env.wm.open("calc");
    env.wm.setMode("tiled");
    expect((await env.wm.saveLayout()).ok).toBe(true);
    expect((await env.wm.restoreLayout()).ok).toBe(true);
    expect(env.wm.getMode()).toBe("tiled");
    expect(env.wm.list()).toHaveLength(2);
  });

  it("ignores broken JSON without throwing", async () => {
    const env = setupEnvironment();
    env.wm.open("notepad");
    localStorage.setItem("deskweb.wm.layout", "{not valid json");
    const result = await env.wm.restoreLayout();
    expect(result.ok).toBe(true);
    expect(env.wm.list()).toHaveLength(0);
  });

  it("skips saved windows whose application is not registered", async () => {
    const env = setupEnvironment();
    localStorage.setItem(
      "deskweb.wm.layout",
      JSON.stringify({
        mode: "floating",
        windows: [
          {
            appId: "missing-app",
            x: 10,
            y: 10,
            w: 200,
            h: 150,
            minimized: false,
            maximized: false,
            z: 0,
          },
          {
            appId: "notepad",
            x: 20,
            y: 30,
            w: 400,
            h: 300,
            minimized: false,
            maximized: false,
            z: 1,
          },
        ],
      }),
    );
    await env.wm.restoreLayout();
    expect(env.wm.list().map((info) => info.appId)).toEqual(["notepad"]);
  });
});

describe("WindowManager virtual desktops", () => {
  it("keeps windows per desktop and switches from the taskbar", () => {
    const env = setupEnvironment();
    const first = env.wm.open("notepad");
    const second = env.wm.createDesktop("Work");
    if (!second) {
      throw new Error("Desktop was not created");
    }
    expect(env.wm.listDesktops().map((desktop) => desktop.name)).toEqual([
      "Desktop 1",
      "Work",
    ]);

    expect(env.wm.switchDesktop(second.id)).toBe(true);
    expect(env.wm.getActiveDesktopId()).toBe(second.id);
    expect(env.wm.list()).toHaveLength(0);
    expect(windowElement(env.root, first.id).hidden).toBe(true);
    expect(env.root.querySelectorAll(".taskbar-window-button")).toHaveLength(0);

    const third = env.wm.open("calc");
    expect(env.wm.list().map((info) => info.appId)).toEqual(["calc"]);
    expect(env.root.querySelectorAll(".taskbar-window-button")).toHaveLength(1);
    expect(
      env.root
        .querySelector<HTMLElement>(`[data-desktop-id="${second.id}"]`)
        ?.classList.contains("taskbar-desktop-active"),
    ).toBe(true);

    env.root
      .querySelector<HTMLButtonElement>(
        `.taskbar-desktop-button[data-desktop-id="desktop-1"]`,
      )
      ?.click();
    expect(env.wm.getActiveDesktopId()).toBe("desktop-1");
    expect(env.wm.list().map((info) => info.appId)).toEqual(["notepad"]);
    expect(windowElement(env.root, first.id).hidden).toBe(false);
    expect(windowElement(env.root, third.id).hidden).toBe(true);
  });

  it("renames and deletes desktops, keeping at least the default one", () => {
    const env = setupEnvironment();
    const extra = env.wm.createDesktop("Second");
    if (!extra) {
      throw new Error("Desktop was not created");
    }
    expect(env.wm.renameDesktop(extra.id, "Renamed")).toBe(true);
    expect(env.wm.listDesktops()[1]?.name).toBe("Renamed");
    expect(env.wm.deleteDesktop("desktop-1")).toBe(false);
    expect(env.wm.deleteDesktop(extra.id)).toBe(true);
    expect(env.wm.listDesktops()).toHaveLength(1);
    expect(env.wm.getActiveDesktopId()).toBe("desktop-1");
  });

  it("stores per-desktop wallpaper in the layout and applies it on switch", async () => {
    const env = setupEnvironment();
    const extra = env.wm.createDesktop("Studio");
    if (!extra) {
      throw new Error("Desktop was not created");
    }
    expect(env.wm.setDesktopWallpaper(extra.id, "#336699")).toBe(true);
    expect(env.wm.setDesktopWallpaper(extra.id, "not-a-color")).toBe(false);
    env.wm.switchDesktop(extra.id);
    const desktopEl = env.root.querySelector<HTMLElement>(".wm-desktop");
    if (!desktopEl) {
      throw new Error("Desktop element is missing");
    }
    expect(desktopEl.style.backgroundColor).toMatch(
      /#336699|rgb\(51, 102, 153\)/i,
    );

    expect((await env.wm.saveLayout()).ok).toBe(true);
    expect((await env.wm.restoreLayout()).ok).toBe(true);
    expect(env.wm.getActiveDesktopId()).toBe(extra.id);
    expect(
      env.wm.listDesktops().find((desktop) => desktop.id === extra.id)
        ?.wallpaper,
    ).toBe("#336699");
    expect(desktopEl.style.backgroundColor).toMatch(
      /#336699|rgb\(51, 102, 153\)/i,
    );

    env.wm.switchDesktop("desktop-1");
    expect(desktopEl.style.backgroundColor).toBe("");
    expect(env.wm.setDesktopWallpaper(extra.id, null)).toBe(true);
    expect(
      env.wm.listDesktops().find((desktop) => desktop.id === extra.id)
        ?.wallpaper,
    ).toBeUndefined();
  });

  it("applies the compact taskbar preference live from settings", () => {
    const env = setupEnvironment();
    const taskbar = env.root.querySelector<HTMLElement>(".wm-taskbar");
    if (!taskbar) {
      throw new Error("Taskbar element is missing");
    }
    expect(taskbar.classList.contains("wm-taskbar-compact")).toBe(false);
    changeSettings({ compactTaskbar: true });
    expect(loadSettings().compactTaskbar).toBe(true);
    expect(taskbar.classList.contains("wm-taskbar-compact")).toBe(true);
    changeSettings({ compactTaskbar: false });
    expect(taskbar.classList.contains("wm-taskbar-compact")).toBe(false);
  });

  it("switches desktops with Ctrl+Alt+ArrowRight", () => {
    const env = setupEnvironment();
    const extra = env.wm.createDesktop("Second");
    if (!extra) {
      throw new Error("Desktop was not created");
    }
    pressKey("ArrowRight", { ctrlKey: true, altKey: true });
    expect(env.wm.getActiveDesktopId()).toBe(extra.id);
    pressKey("ArrowLeft", { ctrlKey: true, altKey: true });
    expect(env.wm.getActiveDesktopId()).toBe("desktop-1");
  });

  it("restores desktops, window arguments and the active desktop", async () => {
    const env = setupEnvironment();
    env.wm.open("notepad", { path: "C:\\a.txt" });
    const extra = env.wm.createDesktop("Second");
    if (!extra) {
      throw new Error("Desktop was not created");
    }
    env.wm.switchDesktop(extra.id);
    env.wm.open("calc", { path: "C:\\b.txt" });
    expect((await env.wm.saveLayout()).ok).toBe(true);

    expect((await env.wm.restoreLayout()).ok).toBe(true);
    expect(env.wm.getActiveDesktopId()).toBe(extra.id);
    expect(env.wm.list().map((info) => info.appId)).toEqual(["calc"]);
    expect(env.wm.listDesktops()).toHaveLength(2);
    expect(env.wm.list()[0]?.desktopId).toBe(extra.id);

    env.wm.switchDesktop("desktop-1");
    expect(env.wm.list().map((info) => info.appId)).toEqual(["notepad"]);
    expect(env.counters.get("notepad")?.args).toContainEqual({
      path: "C:\\a.txt",
    });
    expect(env.counters.get("calc")?.args).toContainEqual({
      path: "C:\\b.txt",
    });
  });

  it("skips restoring windows when session restore is disabled", async () => {
    const env = setupEnvironment();
    env.wm.open("notepad");
    expect((await env.wm.saveLayout()).ok).toBe(true);
    changeSettings({ restoreSession: false });
    expect((await env.wm.restoreLayout()).ok).toBe(true);
    expect(env.wm.list()).toHaveLength(0);
  });
});

describe("WindowManager chrome", () => {
  it("Start menu opens and closes; shutdown closes all windows and calls requestExit", () => {
    const env = setupEnvironment();
    let exits = 0;
    env.shell.context.requestExit = () => {
      exits += 1;
    };
    env.wm.open("notepad");
    env.wm.open("calc");

    const startButton =
      env.root.querySelector<HTMLButtonElement>(".taskbar-start");
    startButton?.click();
    const menu = env.root.querySelector<HTMLElement>(".start-menu");
    expect(menu?.hidden).toBe(false);
    const shutdown = env.root.querySelector<HTMLButtonElement>(
      '.start-menu-item[data-action="shutdown"]',
    );
    shutdown?.click();

    expect(env.wm.list()).toHaveLength(0);
    expect(env.root.querySelectorAll(".taskbar-window-button")).toHaveLength(0);
    expect(env.root.querySelector<HTMLElement>("#wm")?.hidden).toBe(true);
    expect(exits).toBe(1);
  });

  it("Start menu toggles floating and tiled mode and shows the current label", () => {
    const env = setupEnvironment();
    const startButton =
      env.root.querySelector<HTMLButtonElement>(".taskbar-start");
    startButton?.click();
    const modeButton = env.root.querySelector<HTMLButtonElement>(
      '.start-menu-item[data-action="mode"]',
    );
    expect(modeButton?.textContent).toBe("Window mode: Floating");
    modeButton?.click();
    expect(env.wm.getMode()).toBe("tiled");
    expect(env.root.querySelector<HTMLElement>(".start-menu")?.hidden).toBe(
      true,
    );
    startButton?.click();
    const reopenedModeButton = env.root.querySelector<HTMLButtonElement>(
      '.start-menu-item[data-action="mode"]',
    );
    expect(reopenedModeButton?.textContent).toBe("Window mode: Tiled");
  });

  it("filters Start menu items by label and keeps navigation on visible items", () => {
    const env = setupEnvironment();
    env.root.querySelector<HTMLButtonElement>(".taskbar-start")?.click();
    const search =
      env.root.querySelector<HTMLInputElement>(".start-menu-search");
    const notepad = env.root.querySelector<HTMLButtonElement>(
      '.start-menu-item[data-app-id="notepad"]',
    );
    const calc = env.root.querySelector<HTMLButtonElement>(
      '.start-menu-item[data-app-id="calc"]',
    );
    if (!search || !notepad || !calc) {
      throw new Error("Start menu search or items are missing");
    }
    expect(search.getAttribute("aria-label")).toBe("Search apps and actions");
    expect(search.placeholder).toBe("Search apps and actions");

    notepad.focus();
    pressKey("c", {}, notepad);
    expect(document.activeElement).toBe(search);
    expect(search.value).toBe("c");
    expect(notepad.hidden).toBe(true);
    expect(calc.hidden).toBe(false);

    search.value = "calc";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    search.focus();
    pressKey("ArrowDown", {}, search);
    expect(document.activeElement).toBe(calc);
    pressKey("ArrowDown", {}, calc);
    expect(document.activeElement).toBe(calc);

    search.value = "no-such-app";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(
      env.root.querySelector<HTMLElement>(".start-menu-empty")?.hidden,
    ).toBe(false);
    search.value = "";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(
      env.root.querySelector<HTMLElement>(".start-menu-empty")?.hidden,
    ).toBe(true);
  });

  it("pins and unpins apps from the Start menu and renders them on the taskbar", () => {
    const env = setupEnvironment();
    const pinnedEl = env.root.querySelector<HTMLElement>(".taskbar-pinned");
    expect(pinnedEl?.hidden).toBe(true);
    env.root.querySelector<HTMLButtonElement>(".taskbar-start")?.click();
    const notepadItem = env.root.querySelector<HTMLButtonElement>(
      '.start-menu-item[data-app-id="notepad"]',
    );
    if (!notepadItem) {
      throw new Error("Notepad Start menu item is missing");
    }
    contextClick(notepadItem, 20, 20);
    const pin = env.root.querySelector<HTMLButtonElement>(
      '.context-menu-item[data-action="toggle-pin"]',
    );
    expect(pin?.textContent).toBe("Pin to taskbar");
    pin?.click();
    expect(loadSettings().pinnedApps).toEqual(["notepad"]);
    const pinned = env.root.querySelector<HTMLButtonElement>(
      '.taskbar-pinned-button[data-app-id="notepad"]',
    );
    expect(pinned?.title).toBe("Notepad");
    expect(pinned?.getAttribute("aria-label")).toBe("Open Notepad");
    expect(pinnedEl?.hidden).toBe(false);
    pinned?.click();
    expect(env.wm.list().map((info) => info.appId)).toEqual(["notepad"]);

    env.root.querySelector<HTMLButtonElement>(".taskbar-start")?.click();
    contextClick(notepadItem, 20, 20);
    const unpin = env.root.querySelector<HTMLButtonElement>(
      '.context-menu-item[data-action="toggle-pin"]',
    );
    expect(unpin?.textContent).toBe("Unpin from taskbar");
    unpin?.click();
    expect(loadSettings().pinnedApps).toEqual([]);
    expect(env.root.querySelector(".taskbar-pinned-button")).toBeNull();
    expect(pinnedEl?.hidden).toBe(true);

    changeSettings({ pinnedApps: ["calc"] });
    expect(
      env.root.querySelector('.taskbar-pinned-button[data-app-id="calc"]'),
    ).not.toBeNull();
  });

  it("desktop icons select, clear selection, and open on double click", () => {
    const env = setupEnvironment();
    const icon = env.root.querySelector<HTMLElement>(
      '.desktop-icon[data-app-id="notepad"]',
    );
    icon?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(icon?.classList.contains("desktop-icon-selected")).toBe(true);
    env.root
      .querySelector<HTMLElement>(".wm-desktop")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(icon?.classList.contains("desktop-icon-selected")).toBe(false);
    icon?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(env.wm.list().map((info) => info.appId)).toEqual(["notepad"]);
  });

  it("taskbar clock shows HH:MM and updates every 30 seconds", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 1, 9, 5, 0));
    const env = setupEnvironment();
    const clock = env.root.querySelector<HTMLElement>(".taskbar-clock");
    expect(clock?.textContent).toBe("09:05");
    vi.setSystemTime(new Date(2026, 0, 1, 9, 6, 0));
    vi.advanceTimersByTime(30_000);
    expect(clock?.textContent).toBe("09:06");
  });

  it("relabels chrome and open apps live after a language switch", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    const counter = env.counters.get("notepad");
    env.root.querySelector<HTMLButtonElement>(".taskbar-start")?.click();
    const startMenu = env.root.querySelector<HTMLElement>(".start-menu");
    expect(startMenu?.hidden).toBe(false);

    changeSettings({ language: "ru" });

    expect(startMenu?.hidden).toBe(false);
    expect(startMenu?.getAttribute("aria-label")).toBe("Меню «Пуск»");
    expect(env.wm.list()[0]?.title).toBe("Блокнот");
    expect(
      windowElement(env.root, handle.id).querySelector(".wm-title")
        ?.textContent,
    ).toBe("Блокнот");
    expect(
      env.root.querySelector(".taskbar-window-button .taskbar-window-title")
        ?.textContent,
    ).toBe("Блокнот");
    expect(
      env.root.querySelector('.start-menu-item[data-app-id="notepad"]')
        ?.textContent,
    ).toBe("Блокнот");
    expect(
      env.root.querySelector(
        '.desktop-icon[data-app-id="notepad"] .desktop-icon-label',
      )?.textContent,
    ).toBe("Блокнот");
    expect(counter?.languageChanges).toBe(1);
    expect(counter?.created).toBe(1);
    expect(counter?.disposed).toBe(0);
    expect(env.wm.list()).toHaveLength(1);
  });
});

describe("WindowManager keyboard shortcuts", () => {
  it("Alt+Q and Shift+Alt+Q cycle visible windows and show the switcher", () => {
    const env = setupEnvironment();
    const notepad = env.wm.open("notepad");
    const calc = env.wm.open("calc");
    const fm = env.wm.open("fm");
    const switcher = env.root.querySelector<HTMLElement>(".window-switcher");
    expect(switcher?.hidden).toBe(true);

    pressKey("q", { altKey: true });
    expect(focusedWindowId(env.wm)).toBe(calc.id);
    expect(switcher?.hidden).toBe(false);
    expect(
      env.root.querySelector(".window-switcher-item.window-switcher-active")
        ?.textContent,
    ).toBe("Calculator");

    pressKey("q", { altKey: true });
    expect(focusedWindowId(env.wm)).toBe(notepad.id);
    pressKey("q", { altKey: true });
    expect(focusedWindowId(env.wm)).toBe(fm.id);

    pressKey("Escape");
    expect(switcher?.hidden).toBe(true);
    expect(focusedWindowId(env.wm)).toBe(fm.id);
    releaseKey("Alt");

    pressKey("q", { altKey: true, shiftKey: true });
    expect(focusedWindowId(env.wm)).toBe(calc.id);
    releaseKey("Alt");
    expect(switcher?.hidden).toBe(true);
  });

  it("skips minimized windows while cycling", () => {
    const env = setupEnvironment();
    const notepad = env.wm.open("notepad");
    const calc = env.wm.open("calc");
    const fm = env.wm.open("fm");
    calc.minimize();

    pressKey("q", { altKey: true });
    expect(focusedWindowId(env.wm)).toBe(notepad.id);
    pressKey("q", { altKey: true });
    expect(focusedWindowId(env.wm)).toBe(fm.id);
    pressKey("q", { altKey: true });
    expect(focusedWindowId(env.wm)).toBe(notepad.id);
    releaseKey("Alt");
  });

  it("Alt+Tab switches, Alt+F4 closes the focused window and F1/Meta toggle Start", () => {
    const env = setupEnvironment();
    const notepad = env.wm.open("notepad");
    const calc = env.wm.open("calc");
    const startMenu = env.root.querySelector<HTMLElement>(".start-menu");

    pressKey("Tab", { altKey: true });
    expect(focusedWindowId(env.wm)).toBe(notepad.id);
    releaseKey("Alt");

    pressKey("Tab", { altKey: true, shiftKey: true });
    expect(focusedWindowId(env.wm)).toBe(calc.id);
    releaseKey("Alt");

    pressKey("F4", { altKey: true });
    expect(env.wm.list().map((info) => info.id)).toEqual([notepad.id]);
    expect(focusedWindowId(env.wm)).toBe(notepad.id);

    pressKey("F1");
    expect(startMenu?.hidden).toBe(false);
    pressKey("F1");
    expect(startMenu?.hidden).toBe(true);

    pressKey("Meta", { metaKey: true });
    expect(startMenu?.hidden).toBe(false);
    pressKey("Meta", { metaKey: true });
    expect(startMenu?.hidden).toBe(true);
  });

  it("ignores shortcuts while typing, but Escape still closes WM overlays", () => {
    const env = setupEnvironment();
    const notepad = env.wm.open("notepad");
    const calc = env.wm.open("calc");
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    const startMenu = env.root.querySelector<HTMLElement>(".start-menu");

    const altQ = pressKey("q", { altKey: true }, input);
    expect(altQ.defaultPrevented).toBe(false);
    expect(focusedWindowId(env.wm)).toBe(calc.id);

    const f1 = pressKey("F1", {}, input);
    expect(f1.defaultPrevented).toBe(false);
    expect(startMenu?.hidden).toBe(true);

    const altW = pressKey("w", { altKey: true }, input);
    expect(altW.defaultPrevented).toBe(false);
    expect(env.wm.list().map((info) => info.id)).toEqual([notepad.id, calc.id]);

    const escape = pressKey("Escape", {}, input);
    expect(escape.defaultPrevented).toBe(false);

    pressKey("F1");
    expect(startMenu?.hidden).toBe(false);
    input.focus();
    pressKey("Escape", {}, input);
    expect(startMenu?.hidden).toBe(true);
    input.remove();
  });
});

describe("WindowManager snapping", () => {
  it("shows a preview and snaps to the left/right half or maximizes at the top", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    const area = env.wm.getWorkArea();
    const half = Math.floor(area.w / 2);
    const preview = env.root.querySelector<HTMLElement>(".wm-snap-preview");

    dispatchPointer(titlebar(env.root, handle.id), "pointerdown", 100, 100);
    dispatchPointer(document, "pointermove", 5, 200);
    expect(preview?.hidden).toBe(false);
    expect(preview?.dataset["side"]).toBe("left");
    dispatchPointer(document, "pointerup", 5, 200);
    expect(preview?.hidden).toBe(true);
    expect(stateOf(env.wm, handle.id)).toMatchObject({
      x: 0,
      y: 0,
      w: half,
      h: area.h,
      maximized: false,
    });
    expect(env.root.querySelector(".wm-toast")?.textContent).toBe(
      "Window snapped: left",
    );

    dragWindow(env.root, handle.id, 100, 100, 300, 300);
    expect(stateOf(env.wm, handle.id)).toMatchObject({
      x: 200,
      y: 0,
      maximized: false,
    });

    dragWindow(env.root, handle.id, 100, 100, area.w - 5, 200);
    expect(stateOf(env.wm, handle.id)).toMatchObject({
      x: half,
      y: 0,
      w: area.w - half,
      h: area.h,
      maximized: false,
    });

    dragWindow(env.root, handle.id, 100, 100, 300, 3);
    expect(stateOf(env.wm, handle.id)).toMatchObject({
      x: 0,
      y: 0,
      w: area.w,
      h: area.h,
      maximized: true,
    });
    expect(stateOf(env.wm, handle.id).prev).toBeDefined();
    expect(env.root.querySelector(".wm-toast:last-child")?.textContent).toBe(
      "Window snapped: top",
    );
  });

  it("does not snap or show a preview in tiled mode", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    env.wm.open("calc");
    env.wm.setMode("tiled");
    const before = stateOf(env.wm, handle.id);
    dragWindow(env.root, handle.id, 100, 100, 5, 3);
    expect(
      env.root.querySelector<HTMLElement>(".wm-snap-preview")?.hidden,
    ).toBe(true);
    expect(stateOf(env.wm, handle.id)).toMatchObject({
      x: before.x,
      y: before.y,
      w: before.w,
      h: before.h,
    });
  });
});

describe("WindowManager taskbar context menus", () => {
  it("shows state-aware window actions and applies them", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    const button = env.root.querySelector<HTMLButtonElement>(
      `.taskbar-window-button[data-window-id="${handle.id}"]`,
    );
    if (!button) {
      throw new Error("taskbar button is missing");
    }
    const menu = env.root.querySelector<HTMLElement>(".context-menu");

    contextClick(button);
    expect(menu?.hidden).toBe(false);
    expect(menuLabels(env.root)).toEqual(["Minimize", "Maximize", "Close"]);

    env.root
      .querySelector<HTMLButtonElement>(
        '.context-menu-item[data-action="window-toggle-maximize"]',
      )
      ?.click();
    expect(menu?.hidden).toBe(true);
    expect(stateOf(env.wm, handle.id).maximized).toBe(true);

    contextClick(button);
    expect(menuLabels(env.root)).toEqual(["Minimize", "Restore", "Close"]);
    env.root
      .querySelector<HTMLButtonElement>(
        '.context-menu-item[data-action="window-toggle-maximize"]',
      )
      ?.click();
    expect(stateOf(env.wm, handle.id).maximized).toBe(false);

    contextClick(button);
    env.root
      .querySelector<HTMLButtonElement>(
        '.context-menu-item[data-action="window-toggle-minimize"]',
      )
      ?.click();
    expect(stateOf(env.wm, handle.id).minimized).toBe(true);
    expect(windowElement(env.root, handle.id).hidden).toBe(true);

    contextClick(button);
    expect(menuLabels(env.root)).toEqual(["Restore", "Maximize", "Close"]);
    env.root
      .querySelector<HTMLButtonElement>(
        '.context-menu-item[data-action="window-toggle-minimize"]',
      )
      ?.click();
    expect(stateOf(env.wm, handle.id).minimized).toBe(false);
    expect(focusedWindowId(env.wm)).toBe(handle.id);
  });

  it("shows the taskbar background menu, clamps it to the viewport, and closes on outside click or Escape", () => {
    const env = setupEnvironment();
    env.wm.open("notepad");
    env.wm.open("calc");
    const windowsEl = env.root.querySelector<HTMLElement>(".taskbar-windows");
    if (!windowsEl) {
      throw new Error("taskbar windows container is missing");
    }
    const menu = env.root.querySelector<HTMLElement>(".context-menu");
    if (!menu) {
      throw new Error("context menu is missing");
    }
    Object.defineProperty(menu, "offsetWidth", {
      configurable: true,
      value: 200,
    });
    Object.defineProperty(menu, "offsetHeight", {
      configurable: true,
      value: 100,
    });

    contextClick(windowsEl, window.innerWidth - 5, window.innerHeight - 5);
    expect(menu.hidden).toBe(false);
    expect(menu.style.left).toBe(`${window.innerWidth - 200}px`);
    expect(menu.style.top).toBe(`${window.innerHeight - 100}px`);
    expect(menuLabels(env.root)).toEqual([
      "Minimize all windows",
      "Restore all windows",
      "Window mode: Floating",
      "Shut down",
    ]);

    env.root
      .querySelector<HTMLButtonElement>(
        '.context-menu-item[data-action="toggle-mode"]',
      )
      ?.click();
    expect(env.wm.getMode()).toBe("tiled");
    expect(menu.hidden).toBe(true);

    contextClick(windowsEl);
    expect(menuLabels(env.root)).toContain("Window mode: Tiled");
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(menu.hidden).toBe(true);

    contextClick(windowsEl);
    expect(menu.hidden).toBe(false);
    pressKey("Escape");
    expect(menu.hidden).toBe(true);

    contextClick(windowsEl);
    document.body.click();
    expect(menu.hidden).toBe(true);
    expect(env.wm.list()).toHaveLength(2);
  });

  it("minimizes and restores all windows from the taskbar background menu", () => {
    const env = setupEnvironment();
    const notepad = env.wm.open("notepad");
    const calc = env.wm.open("calc");
    notepad.minimize();
    const windowsEl = env.root.querySelector<HTMLElement>(".taskbar-windows");
    if (!windowsEl) {
      throw new Error("taskbar windows container is missing");
    }

    contextClick(windowsEl);
    env.root
      .querySelector<HTMLButtonElement>(
        '.context-menu-item[data-action="minimize-all"]',
      )
      ?.click();
    expect(stateOf(env.wm, notepad.id).minimized).toBe(true);
    expect(stateOf(env.wm, calc.id).minimized).toBe(true);

    contextClick(windowsEl);
    env.root
      .querySelector<HTMLButtonElement>(
        '.context-menu-item[data-action="restore-all"]',
      )
      ?.click();
    expect(stateOf(env.wm, notepad.id).minimized).toBe(false);
    expect(stateOf(env.wm, calc.id).minimized).toBe(false);
  });
});

describe("WindowManager minimize all and toasts", () => {
  it("minimize-all restores only the windows it minimized", () => {
    const env = setupEnvironment();
    const notepad = env.wm.open("notepad");
    const calc = env.wm.open("calc");
    const fm = env.wm.open("fm");
    calc.minimize();
    const button = env.root.querySelector<HTMLButtonElement>(
      ".taskbar-minimize-all",
    );
    expect(button?.title).toBe("Minimize all windows");
    expect(button?.getAttribute("aria-label")).toBe("Minimize all windows");

    button?.click();
    expect(stateOf(env.wm, notepad.id).minimized).toBe(true);
    expect(stateOf(env.wm, fm.id).minimized).toBe(true);
    expect(stateOf(env.wm, calc.id).minimized).toBe(true);
    expect(button?.title).toBe("Restore all windows");
    expect(env.root.querySelector(".wm-toast")?.textContent).toBe(
      "All windows minimized",
    );

    const paint = env.wm.open("paint");
    button?.click();
    expect(stateOf(env.wm, notepad.id).minimized).toBe(false);
    expect(stateOf(env.wm, fm.id).minimized).toBe(false);
    expect(stateOf(env.wm, calc.id).minimized).toBe(true);
    expect(stateOf(env.wm, paint.id).minimized).toBe(false);
    expect(button?.title).toBe("Minimize all windows");
    expect(env.root.querySelector(".wm-toast:last-child")?.textContent).toBe(
      "All windows restored",
    );
  });

  it("shows toasts in a polite live region and auto-hides them", () => {
    vi.useFakeTimers();
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    const stack = env.root.querySelector<HTMLElement>(".wm-toasts");
    expect(stack?.getAttribute("aria-live")).toBe("polite");
    expect(env.root.querySelectorAll(".wm-toast")).toHaveLength(0);

    dispatchPointer(titlebar(env.root, handle.id), "pointerdown", 100, 100);
    dispatchPointer(document, "pointermove", 5, 200);
    dispatchPointer(document, "pointerup", 5, 200);
    expect(env.root.querySelectorAll(".wm-toast")).toHaveLength(1);
    expect(env.root.querySelector(".wm-toast")?.textContent).toBe(
      "Window snapped: left",
    );

    vi.advanceTimersByTime(TOAST_TTL_MS);
    expect(env.root.querySelectorAll(".wm-toast")).toHaveLength(0);
  });
});

describe("WindowManager keyboard accessibility", () => {
  it("opens desktop icons with Enter and Space", () => {
    const env = setupEnvironment();
    const notepadIcon = env.root.querySelector<HTMLElement>(
      '.desktop-icon[data-app-id="notepad"]',
    );
    expect(notepadIcon).not.toBeNull();
    const enter = pressKey("Enter", {}, notepadIcon ?? document);
    expect(enter.defaultPrevented).toBe(true);
    expect(env.wm.list().map((info) => info.appId)).toEqual(["notepad"]);
    const notepadId = env.wm.list()[0]?.id;
    if (notepadId) {
      env.wm.close(notepadId);
    }

    const calcIcon = env.root.querySelector<HTMLElement>(
      '.desktop-icon[data-app-id="calc"]',
    );
    pressKey(" ", {}, calcIcon ?? document);
    expect(env.wm.list().map((info) => info.appId)).toEqual(["calc"]);
  });

  it("navigates the Start menu with arrow keys and restores focus on Escape", () => {
    const env = setupEnvironment();
    const start = env.root.querySelector<HTMLButtonElement>(".taskbar-start");
    const menu = env.root.querySelector<HTMLElement>(".start-menu");
    start?.click();

    const commands = env.root.querySelector<HTMLElement>(".start-menu-list");
    expect(menu?.getAttribute("role")).toBe("dialog");
    expect(menu?.getAttribute("aria-label")).toBe("Start menu");
    expect(commands?.getAttribute("role")).toBe("menu");
    expect(commands?.getAttribute("aria-label")).toBe("Start menu commands");
    expect(start?.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement?.getAttribute("role")).toBe("menuitem");
    expect(document.activeElement?.getAttribute("data-app-id")).toBe("notepad");

    pressKey("ArrowDown", {}, document.activeElement ?? document);
    expect(document.activeElement?.getAttribute("data-app-id")).toBe("calc");
    pressKey("ArrowUp", {}, document.activeElement ?? document);
    expect(document.activeElement?.getAttribute("data-app-id")).toBe("notepad");
    pressKey("End", {}, document.activeElement ?? document);
    expect(document.activeElement?.getAttribute("data-action")).toBe(
      "shutdown",
    );
    pressKey("Home", {}, document.activeElement ?? document);
    expect(document.activeElement?.getAttribute("data-app-id")).toBe("notepad");
    pressKey("ArrowUp", {}, document.activeElement ?? document);
    expect(document.activeElement?.getAttribute("data-action")).toBe(
      "shutdown",
    );

    pressKey("Escape");
    expect(menu?.hidden).toBe(true);
    expect(start?.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(start);
  });

  it("exposes windows as dialogs and labels taskbar and window controls", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    const element = windowElement(env.root, handle.id);
    expect(element.getAttribute("role")).toBe("dialog");
    expect(element.getAttribute("aria-modal")).toBe("false");
    expect(element.getAttribute("aria-label")).toBe("Notepad");

    const taskbarButton = env.root.querySelector<HTMLButtonElement>(
      `.taskbar-window-button[data-window-id="${handle.id}"]`,
    );
    expect(taskbarButton?.getAttribute("aria-label")).toBe("Notepad");
    expect(taskbarButton?.getAttribute("aria-pressed")).toBe("true");
    expect(
      env.root.querySelector(".taskbar-windows")?.getAttribute("aria-label"),
    ).toBe("Open windows");
    expect(
      env.root.querySelector(".taskbar-start")?.getAttribute("aria-haspopup"),
    ).toBe("menu");
    expect(
      element.querySelector(".wm-btn-close")?.getAttribute("aria-label"),
    ).toBe("Close");
    expect(
      element.querySelector(".wm-btn-min")?.getAttribute("aria-label"),
    ).toBe("Minimize");

    handle.setTitle("Notes");
    expect(element.getAttribute("aria-label")).toBe("Notes");
    expect(taskbarButton?.getAttribute("aria-label")).toBe("Notes");
  });

  it("moves keyboard focus into the activated window without stealing it", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    const element = windowElement(env.root, handle.id);
    expect(element.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(element);

    const control = document.createElement("button");
    control.textContent = "Inside";
    element.querySelector(".wm-content")?.append(control);
    control.focus();
    env.wm.focus(handle.id);
    expect(document.activeElement).toBe(control);
  });
});

describe("WindowManager Windows 3.11 window menus", () => {
  const menu = (root: HTMLElement): HTMLElement => {
    const element = root.querySelector<HTMLElement>(".wm-window-menu");
    if (!element) {
      throw new Error("Window menu popup is not in the DOM");
    }
    return element;
  };

  const menuItem = (root: HTMLElement, action: string): HTMLButtonElement => {
    const item = root.querySelector<HTMLButtonElement>(
      `.wm-window-menu .wm-window-menu-item[data-action="${action}"]`,
    );
    if (!item) {
      throw new Error(`Window menu item ${action} is missing`);
    }
    return item;
  };

  const menuActions = (root: HTMLElement): Array<string | undefined> =>
    Array.from(
      menu(root).querySelectorAll<HTMLButtonElement>(".wm-window-menu-item"),
      (item) => item.dataset["action"],
    );

  it("runs Restore, Minimize, Maximize, Close and Next as real window actions", () => {
    const env = setupEnvironment();
    const notes = env.wm.open("notepad");
    const calc = env.wm.open("calc");
    const fm = env.wm.open("fm");
    const trigger = windowElement(env.root, fm.id).querySelector<HTMLElement>(
      ".wm-system-button",
    );
    expect(trigger).not.toBeNull();
    if (!trigger) {
      return;
    }

    trigger.click();
    expect(menu(env.root).hidden).toBe(false);
    expect(menu(env.root).getAttribute("role")).toBe("menu");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(menuActions(env.root)).toEqual([
      "restore",
      "minimize",
      "maximize",
      "close",
      "next",
    ]);
    expect(menuItem(env.root, "restore").disabled).toBe(true);
    menuItem(env.root, "maximize").click();
    expect(stateOf(env.wm, fm.id).maximized).toBe(true);
    expect(menu(env.root).hidden).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    trigger.click();
    expect(menuItem(env.root, "restore").disabled).toBe(false);
    menuItem(env.root, "restore").click();
    expect(stateOf(env.wm, fm.id).maximized).toBe(false);

    trigger.click();
    menuItem(env.root, "next").click();
    expect(focusedWindowId(env.wm)).toBe(calc.id);

    const calcTrigger = windowElement(
      env.root,
      calc.id,
    ).querySelector<HTMLElement>(".wm-system-button");
    calcTrigger?.click();
    menuItem(env.root, "minimize").click();
    expect(stateOf(env.wm, calc.id).minimized).toBe(true);
    expect(focusedWindowId(env.wm)).toBe(fm.id);

    trigger.click();
    menuItem(env.root, "close").click();
    expect(env.wm.list().some((info) => info.id === fm.id)).toBe(false);
    expect(focusedWindowId(env.wm)).toBe(notes.id);
  });

  it("drives the Window menu from the keyboard and does not break titlebar drag", () => {
    const env = setupEnvironment();
    const notes = env.wm.open("notepad");
    const calc = env.wm.open("calc");
    const calcWindow = windowElement(env.root, calc.id);
    const windowTrigger = calcWindow.querySelector<HTMLButtonElement>(
      '.wm-menubar [data-window-menu-trigger="window"]',
    );
    expect(windowTrigger).not.toBeNull();
    if (!windowTrigger) {
      return;
    }

    windowTrigger.click();
    expect(menuActions(env.root)).toEqual([
      "next",
      "minimize-all",
      "restore-all",
      "toggle-mode",
      "close",
    ]);
    expect(menuItem(env.root, "restore-all").disabled).toBe(true);
    windowTrigger.click();
    expect(menu(env.root).hidden).toBe(true);

    pressKey("ArrowDown", {}, windowTrigger);
    expect(menu(env.root).hidden).toBe(false);
    expect(document.activeElement).toBe(menuItem(env.root, "next"));
    pressKey("ArrowDown", {}, document.activeElement ?? document);
    expect(document.activeElement).toBe(menuItem(env.root, "minimize-all"));
    pressKey("End", {}, document.activeElement ?? document);
    expect(document.activeElement).toBe(menuItem(env.root, "close"));
    pressKey("Escape");
    expect(menu(env.root).hidden).toBe(true);
    expect(windowTrigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(windowTrigger);

    windowTrigger.click();
    menuItem(env.root, "toggle-mode").click();
    expect(env.wm.getMode()).toBe("tiled");
    windowTrigger.click();
    expect(menuItem(env.root, "toggle-mode").textContent).toContain(
      "Float windows",
    );
    menuItem(env.root, "toggle-mode").click();
    expect(env.wm.getMode()).toBe("floating");

    windowTrigger.click();
    menuItem(env.root, "minimize-all").click();
    expect(stateOf(env.wm, notes.id).minimized).toBe(true);
    expect(stateOf(env.wm, calc.id).minimized).toBe(true);
    expect(document.activeElement).toBe(
      env.root.querySelector(".taskbar-start"),
    );

    env.root
      .querySelector<HTMLButtonElement>(
        `.taskbar-window-button[data-window-id="${calc.id}"]`,
      )
      ?.click();
    windowTrigger.click();
    expect(menuItem(env.root, "restore-all").disabled).toBe(false);
    menuItem(env.root, "restore-all").click();
    expect(stateOf(env.wm, notes.id).minimized).toBe(false);

    const before = stateOf(env.wm, calc.id);
    const systemButton =
      calcWindow.querySelector<HTMLElement>(".wm-system-button");
    if (systemButton) {
      dispatchPointer(systemButton, "pointerdown", 100, 100);
      dispatchPointer(document, "pointermove", 150, 140);
      dispatchPointer(document, "pointerup", 150, 140);
    }
    expect(stateOf(env.wm, calc.id)).toMatchObject({
      x: before.x,
      y: before.y,
    });
  });
});

describe("WindowManager pixel icons", () => {
  it("uses own SVG icons for built-ins and keeps the emoji fallback for unknown apps", () => {
    for (const appId of PINNABLE_APP_IDS) {
      expect(hasPixelIcon(appId)).toBe(true);
    }
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    const windowEl = windowElement(env.root, handle.id);
    expect(
      env.root.querySelector('.desktop-icon[data-app-id="notepad"] svg'),
    ).not.toBeNull();
    expect(
      env.root.querySelector('.start-menu-item[data-app-id="notepad"] svg'),
    ).not.toBeNull();
    expect(
      env.root.querySelector(
        `.taskbar-window-button[data-window-id="${handle.id}"] svg`,
      ),
    ).not.toBeNull();
    expect(
      windowEl.querySelector(".wm-title-icon svg")?.getAttribute("aria-hidden"),
    ).toBe("true");

    env.apps.register({
      id: "probe-icon",
      title: "Probe",
      icon: "🧩",
      defaultSize: { w: 240, h: 180 },
      create: () => ({ root: document.createElement("div") }),
    });
    env.wm.refreshApps();
    const probe = env.wm.open("probe-icon");
    const probeEl = windowElement(env.root, probe.id);
    expect(probeEl.querySelector(".wm-title-icon svg")).toBeNull();
    expect(probeEl.querySelector(".wm-title-icon")?.textContent).toBe("🧩");
    const startIcon = env.root.querySelector(
      '.start-menu-item[data-app-id="probe-icon"] .start-menu-item-icon',
    );
    expect(startIcon?.querySelector("svg")).toBeNull();
    expect(startIcon?.textContent).toBe("🧩");
    expect(
      env.root.querySelector(
        `.taskbar-window-button[data-window-id="${probe.id}"] .taskbar-window-icon`,
      )?.textContent,
    ).toBe("🧩");
  });
});

describe("WindowManager desktop shortcuts", () => {
  it("creates app/file shortcuts, persists them per profile and launches by keyboard", () => {
    const env = setupEnvironment();
    const startButton =
      env.root.querySelector<HTMLButtonElement>(".taskbar-start");
    startButton?.click();
    const startItem = env.root.querySelector<HTMLElement>(
      '.start-menu-item[data-app-id="notepad"]',
    );
    if (!startItem) {
      throw new Error("Notepad Start menu item is missing");
    }
    contextClick(startItem, 200, 200);
    const createAction = env.root.querySelector<HTMLButtonElement>(
      '.context-menu .context-menu-item[data-action="create-shortcut"]',
    );
    expect(createAction?.textContent).toBe("Create desktop shortcut");
    createAction?.click();

    const shortcut = env.root.querySelector<HTMLElement>(
      '.desktop-shortcut[data-kind="app"][data-target="notepad"]',
    );
    expect(shortcut).not.toBeNull();
    expect(shortcut?.getAttribute("role")).toBe("button");
    expect(shortcut?.getAttribute("aria-label")).toBe("Open Notepad");
    expect(shortcut?.tabIndex).toBe(0);
    expect(shortcut?.style.left).toBe("104px");
    expect(env.root.querySelector(".start-menu")?.hasAttribute("hidden")).toBe(
      true,
    );
    const stored = JSON.parse(
      localStorage.getItem(DESKTOP_SHORTCUTS_STORAGE_KEY) ?? "{}",
    ) as { version?: number; shortcuts?: Array<Record<string, unknown>> };
    expect(stored.version).toBe(1);
    expect(stored.shortcuts).toEqual([
      expect.objectContaining({
        id: "shortcut-1",
        kind: "app",
        target: "notepad",
        label: "Notepad",
        column: 1,
        row: 0,
      }),
    ]);
    if (shortcut) {
      pressKey("Enter", {}, shortcut);
    }
    expect(env.wm.list().map((info) => info.appId)).toEqual(["notepad"]);

    // A fresh WM instance simulates a reload of the same profile.
    env.wm.dispose();
    env.root.remove();
    const index = environments.indexOf(env);
    if (index >= 0) {
      environments.splice(index, 1);
    }
    const reloaded = setupEnvironment();
    const persisted = reloaded.root.querySelector<HTMLElement>(
      '.desktop-shortcut[data-kind="app"][data-target="notepad"]',
    );
    expect(persisted).not.toBeNull();
    persisted?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(reloaded.wm.list().map((info) => info.appId)).toEqual(["notepad"]);

    // Desktop context menu → modal form → file shortcut launched by association.
    const desktop = reloaded.root.querySelector<HTMLElement>(".wm-desktop");
    if (!desktop) {
      throw new Error("Desktop is missing");
    }
    contextClick(desktop, 500, 300);
    const newAction = reloaded.root.querySelector<HTMLButtonElement>(
      '.context-menu .context-menu-item[data-action="new-shortcut"]',
    );
    expect(newAction?.textContent).toBe("New shortcut...");
    newAction?.click();
    const overlay = reloaded.root.querySelector<HTMLElement>(
      ".desktop-shortcut-dialog-overlay",
    );
    expect(overlay?.hidden).toBe(false);
    expect(
      overlay?.querySelector(".desktop-shortcut-dialog")?.getAttribute("role"),
    ).toBe("dialog");
    const fileRadio = overlay?.querySelector<HTMLInputElement>(
      'input[data-role="type-file"]',
    );
    if (fileRadio) {
      fileRadio.checked = true;
      fileRadio.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const pathInput = overlay?.querySelector<HTMLInputElement>(
      ".desktop-shortcut-dialog-path",
    );
    if (pathInput) {
      pathInput.value = "C:\\DOCS\\README.TXT";
    }
    overlay
      ?.querySelector<HTMLFormElement>("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(overlay?.hidden).toBe(true);
    const fileShortcut = reloaded.root.querySelector<HTMLElement>(
      '.desktop-shortcut[data-kind="file"]',
    );
    expect(fileShortcut?.getAttribute("aria-label")).toBe("Open README.TXT");
    if (fileShortcut) {
      pressKey(" ", {}, fileShortcut);
    }
    expect(reloaded.counters.get("notepad")?.args.at(-1)).toEqual({
      path: "C:\\DOCS\\README.TXT",
    });
  });
});

describe("WindowManager Program Manager", () => {
  it("switches the shell, opens groups/apps, restores minimized icons and hides the taskbar", () => {
    const env = setupEnvironment();
    const beforeArea = env.wm.getWorkArea();
    env.wm.open("notepad");
    expect(env.root.querySelector<HTMLElement>(".wm-taskbar")?.hidden).toBe(
      false,
    );

    changeSettings({ programManager: true });
    expect(loadSettings().programManager).toBe(true);
    expect(
      env.root.querySelector("#wm")?.classList.contains("wm-program-manager"),
    ).toBe(true);
    expect(
      env.root.querySelector<HTMLElement>(".program-manager")?.hidden,
    ).toBe(false);
    expect(env.root.querySelector<HTMLElement>(".wm-taskbar")?.hidden).toBe(
      true,
    );
    expect(env.wm.getWorkArea().h).toBe(beforeArea.h + 32);

    // There is no Start menu in Program Manager mode.
    env.root.querySelector<HTMLButtonElement>(".taskbar-start")?.click();
    expect(env.root.querySelector<HTMLElement>(".start-menu")?.hidden).toBe(
      true,
    );

    const groups = Array.from(
      env.root.querySelectorAll<HTMLButtonElement>(".pm-group"),
    );
    expect(groups.map((group) => group.dataset["groupId"])).toEqual([
      "main",
      "accessories",
      "games",
    ]);
    const accessories = groups[1];
    if (!accessories) {
      throw new Error("Accessories group is missing");
    }
    expect(accessories.getAttribute("aria-label")).toBe(
      "Open group Accessories",
    );
    pressKey("Enter", {}, accessories);
    const groupWindow = env.root.querySelector<HTMLElement>(".pm-group-window");
    expect(groupWindow?.hidden).toBe(false);
    expect(groupWindow?.querySelector(".pm-group-title")?.textContent).toBe(
      "Accessories",
    );
    expect(accessories.getAttribute("aria-expanded")).toBe("true");
    const appButtons = Array.from(
      groupWindow?.querySelectorAll<HTMLButtonElement>(".pm-app") ?? [],
    );
    expect(appButtons.map((button) => button.dataset["appId"])).toEqual([
      "notepad",
      "paint",
    ]);
    const paintButton = appButtons[1];
    if (paintButton) {
      pressKey("Enter", {}, paintButton);
    }
    expect(env.wm.list().map((info) => info.appId)).toContain("paint");
    expect(focusedWindowId(env.wm)).toBe(
      env.wm.list().find((info) => info.appId === "paint")?.id,
    );
    const currentPaintButton = groupWindow?.querySelector<HTMLButtonElement>(
      '.pm-app[data-app-id="paint"]',
    );
    pressKey("Escape", {}, currentPaintButton ?? groupWindow ?? document);
    expect(groupWindow?.hidden).toBe(true);
    expect(document.activeElement).toBe(
      env.root.querySelector('.pm-group[data-group-id="accessories"]'),
    );

    const games = env.root.querySelector<HTMLButtonElement>(
      '.pm-group[data-group-id="games"]',
    );
    games?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(groupWindow?.querySelector(".pm-group-title")?.textContent).toBe(
      "Games",
    );
    const calcButton = groupWindow?.querySelector<HTMLButtonElement>(
      '.pm-app[data-app-id="calc"]',
    );
    calcButton?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const calc = env.wm.list().find((info) => info.appId === "calc");
    expect(calc?.focused).toBe(true);
    if (!calc) {
      return;
    }
    windowElement(env.root, calc.id)
      .querySelector<HTMLButtonElement>(".wm-btn-min")
      ?.click();
    const minimized = env.root.querySelector<HTMLButtonElement>(
      `.pm-minimized-app[data-window-id="${calc.id}"]`,
    );
    expect(minimized).not.toBeNull();
    expect(minimized?.getAttribute("aria-label")).toBe("Restore Calculator");
    expect(env.root.querySelector<HTMLElement>(".pm-minimized")?.hidden).toBe(
      false,
    );
    expect(windowElement(env.root, calc.id).hidden).toBe(true);

    minimized?.click();
    expect(stateOf(env.wm, calc.id).minimized).toBe(false);
    expect(
      env.root.querySelector(`.pm-minimized-app[data-window-id="${calc.id}"]`),
    ).toBeNull();
    expect(focusedWindowId(env.wm)).toBe(calc.id);

    changeSettings({ programManager: false });
    expect(
      env.root.querySelector("#wm")?.classList.contains("wm-program-manager"),
    ).toBe(false);
    expect(env.root.querySelector<HTMLElement>(".wm-taskbar")?.hidden).toBe(
      false,
    );
    expect(
      env.root.querySelector<HTMLElement>(".program-manager")?.hidden,
    ).toBe(true);
    expect(env.wm.getWorkArea().h).toBe(beforeArea.h);
  });
});

describe("WindowManager 1.4 accessibility", () => {
  it("focuses, navigates and restores focus for context menus with an accessible name", () => {
    const env = setupEnvironment();
    env.root.querySelector<HTMLButtonElement>(".taskbar-start")?.click();
    const calcItem = env.root.querySelector<HTMLButtonElement>(
      '.start-menu-item[data-app-id="calc"]',
    );
    if (!calcItem) {
      throw new Error("Calculator Start menu item is missing");
    }
    calcItem.focus();
    contextClick(calcItem, 200, 200);
    const menu = env.root.querySelector<HTMLElement>(".context-menu");
    const pin = env.root.querySelector<HTMLButtonElement>(
      '.context-menu-item[data-action="toggle-pin"]',
    );
    const create = env.root.querySelector<HTMLButtonElement>(
      '.context-menu-item[data-action="create-shortcut"]',
    );
    expect(menu?.hidden).toBe(false);
    expect(menu?.getAttribute("role")).toBe("menu");
    expect(menu?.getAttribute("aria-label")).toBe("Actions for Calculator");
    expect(document.activeElement).toBe(pin);
    pressKey("ArrowDown", {}, pin ?? document);
    expect(document.activeElement).toBe(create);
    pressKey("Home", {}, create ?? document);
    expect(document.activeElement).toBe(pin);
    pressKey("End", {}, pin ?? document);
    expect(document.activeElement).toBe(create);
    pressKey("Escape", {}, create ?? document);
    expect(menu?.hidden).toBe(true);
    expect(document.activeElement).toBe(calcItem);

    contextClick(calcItem, 200, 200);
    const reopenedPin = env.root.querySelector<HTMLButtonElement>(
      '.context-menu-item[data-action="toggle-pin"]',
    );
    const reopenedCreate = env.root.querySelector<HTMLButtonElement>(
      '.context-menu-item[data-action="create-shortcut"]',
    );
    expect(document.activeElement).toBe(reopenedPin);
    pressKey("ArrowDown", {}, document.activeElement ?? document);
    expect(document.activeElement).toBe(reopenedCreate);
    pressKey("Enter", {}, document.activeElement ?? document);
    expect(menu?.hidden).toBe(true);
    expect(env.root.querySelector(".start-menu")?.hasAttribute("hidden")).toBe(
      true,
    );
    expect(
      env.root.querySelector(
        '.desktop-shortcut[data-kind="app"][data-target="calc"]',
      ),
    ).not.toBeNull();
    expect(document.activeElement).toBe(
      env.root.querySelector(".taskbar-start"),
    );
  });

  it("traps Tab in the shortcut dialog and relabels it live", () => {
    const env = setupEnvironment();
    const desktop = env.root.querySelector<HTMLElement>(".wm-desktop");
    if (!desktop) {
      throw new Error("Desktop is missing");
    }
    contextClick(desktop, 500, 300);
    env.root
      .querySelector<HTMLButtonElement>(
        '.context-menu-item[data-action="new-shortcut"]',
      )
      ?.click();
    const overlay = env.root.querySelector<HTMLElement>(
      ".desktop-shortcut-dialog-overlay",
    );
    const dialog = overlay?.querySelector<HTMLElement>(
      ".desktop-shortcut-dialog",
    );
    expect(overlay?.hidden).toBe(false);
    expect(dialog?.getAttribute("role")).toBe("dialog");
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(
      env.root.querySelector(`#${dialog?.getAttribute("aria-labelledby")}`)
        ?.textContent,
    ).toBe("New shortcut");
    expect(document.activeElement).toBe(
      dialog?.querySelector(".desktop-shortcut-dialog-app"),
    );

    const createButton = dialog?.querySelector<HTMLButtonElement>(
      ".desktop-shortcut-dialog-create",
    );
    const firstFocusable = dialog?.querySelector<HTMLInputElement>(
      'input[data-role="type-app"]',
    );
    createButton?.focus();
    const forward = pressKey("Tab", {}, createButton ?? document);
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(firstFocusable);
    const backward = pressKey(
      "Tab",
      { shiftKey: true },
      firstFocusable ?? document,
    );
    expect(backward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(createButton);

    changeSettings({ language: "ru" });
    expect(overlay?.hidden).toBe(false);
    expect(
      dialog?.querySelector(".desktop-shortcut-dialog-title")?.textContent,
    ).toBe("Новый ярлык");
    expect(
      dialog?.querySelector(".desktop-shortcut-dialog-create")?.textContent,
    ).toBe("Создать");
    expect(
      dialog?.querySelector(".desktop-shortcut-dialog-cancel")?.textContent,
    ).toBe("Отмена");
    expect(
      dialog?.querySelector('label[for="desktop-shortcut-app"]')?.textContent,
    ).toBe("Приложение");
    pressKey("Escape", {}, document.activeElement ?? document);
    expect(overlay?.hidden).toBe(true);
  });
});
