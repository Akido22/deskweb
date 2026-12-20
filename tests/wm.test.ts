import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AppRegistryImpl,
  type AppDefinition,
  type AppInstance,
} from "../src/kernel/apps";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";
import { MemoryVfs } from "../src/vfs";
import {
  createWindowManager,
  type WindowManagerImpl,
  type WindowState,
} from "../src/wm/wm";

interface AppCounters {
  created: number;
  disposed: number;
  focused: number;
  blurred: number;
  args: unknown[];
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
      title: "Notepad",
      icon: "📝",
      defaultSize: { w: 400, h: 300 },
      minSize: { w: 300, h: 200 },
    },
    { id: "calc", title: "Calculator", icon: "🧮", defaultSize: { w: 280, h: 300 } },
    { id: "fm", title: "File Manager", icon: "📁", defaultSize: { w: 500, h: 400 } },
    { id: "paint", title: "Paint", icon: "🎨", defaultSize: { w: 500, h: 420 } },
    { id: "terminal", title: "Terminal", icon: "⌨️", defaultSize: { w: 520, h: 360 } },
    { id: "about", title: "About", icon: "ℹ️", defaultSize: { w: 320, h: 220 } },
  ];

  for (const item of definitions) {
    const counter: AppCounters = {
      created: 0,
      disposed: 0,
      focused: 0,
      blurred: 0,
      args: [],
    };
    counters.set(item.id, counter);
    const definition: AppDefinition = {
      id: item.id,
      title: item.title,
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

  it("close removes the window and its taskbar button and disposes the app", () => {
    const env = setupEnvironment();
    const handle = env.wm.open("notepad");
    env.wm.close(handle.id);
    expect(env.wm.getState(handle.id)).toBeUndefined();
    expect(env.root.querySelector(`[data-window-id="${handle.id}"]`)).toBeNull();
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
    expect(a).toMatchObject({ x: 0, y: 0, w: Math.floor(area.w / 2), h: area.h });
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
    expect(element.querySelector<HTMLButtonElement>(".wm-btn-max")?.hidden).toBe(
      true,
    );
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

describe("WindowManager chrome", () => {
  it("Start menu opens and closes; shutdown closes all windows and calls requestExit", () => {
    const env = setupEnvironment();
    let exits = 0;
    env.shell.context.requestExit = () => {
      exits += 1;
    };
    env.wm.open("notepad");
    env.wm.open("calc");

    const startButton = env.root.querySelector<HTMLButtonElement>(
      ".taskbar-start",
    );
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
    const startButton = env.root.querySelector<HTMLButtonElement>(
      ".taskbar-start",
    );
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
});
