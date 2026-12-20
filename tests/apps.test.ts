import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerApps } from "../src/apps";
import {
  AppRegistryImpl,
  type AppContext,
  type AppInstance,
  type WindowHandle,
} from "../src/kernel/apps";
import { FILE_OPEN_EVENT, kernelBus } from "../src/kernel/bus";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";
import { MemoryVfs } from "../src/vfs";

interface TestContext {
  ctx: AppContext;
  vfs: MemoryVfs;
  apps: AppRegistryImpl;
  handle: WindowHandle;
}

const instances: AppInstance[] = [];
const dummyIO: TerminalIO = {
  write: () => undefined,
  writeLine: () => undefined,
  clear: () => undefined,
  onLine: () => undefined,
};

const handle: WindowHandle = {
  id: "win-test",
  setTitle: () => undefined,
  close: () => undefined,
  minimize: () => undefined,
  maximize: () => undefined,
  restore: () => undefined,
  focus: () => undefined,
  getSize: () => ({ w: 400, h: 300 }),
};

function createContext(): TestContext {
  const apps = new AppRegistryImpl();
  registerApps(apps);
  const vfs = new MemoryVfs();
  const shell = new Shell({ vfs, io: dummyIO, apps, mode: "windowed" });
  return {
    ctx: { vfs, shell, apps, window: handle },
    vfs,
    apps,
    handle,
  };
}

function createInstance(ctx: AppContext, appId: string): AppInstance {
  const definition = ctx.apps.get(appId);
  if (!definition) {
    throw new Error(`App ${appId} is not registered`);
  }
  const instance = definition.create(ctx);
  document.body.append(instance.root);
  instances.push(instance);
  return instance;
}

function tick(ms = 0): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});

afterEach(() => {
  for (const instance of instances.splice(0)) {
    instance.dispose?.();
    instance.root.remove();
  }
  document.body.replaceChildren();
  localStorage.clear();
});

describe("application registration", () => {
  it("registers all six singleton applications", () => {
    const apps = new AppRegistryImpl();
    registerApps(apps);
    expect(apps.list().map((definition) => definition.id).sort()).toEqual([
      "about",
      "calc",
      "fm",
      "notepad",
      "paint",
      "terminal",
    ]);
    expect(apps.list().every((definition) => definition.singleton === true)).toBe(
      true,
    );
  });
});

describe("Terminal app", () => {
  it("hosts a working windowed shell", async () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "terminal");
    const input = instance.root.querySelector<HTMLInputElement>(".terminal-input");
    expect(input).not.toBeNull();
    if (!input) {
      return;
    }
    input.value = "echo terminal-ok";
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();
    expect(
      instance.root.querySelector(".terminal-output")?.textContent ?? "",
    ).toContain("terminal-ok");
  });
});

describe("Notepad app", () => {
  it("opens and saves files through the VFS", async () => {
    const { ctx, vfs } = createContext();
    const instance = createInstance(ctx, "notepad");
    const pathInput = instance.root.querySelector<HTMLInputElement>(
      ".notepad-path",
    );
    const editor = instance.root.querySelector<HTMLTextAreaElement>(
      ".notepad-editor",
    );
    const openButton = instance.root.querySelector<HTMLButtonElement>(
      ".notepad-open",
    );
    const saveButton = instance.root.querySelector<HTMLButtonElement>(
      ".notepad-save",
    );
    const status = instance.root.querySelector<HTMLElement>(".notepad-status");
    if (!pathInput || !editor || !openButton || !saveButton) {
      throw new Error("Notepad controls missing");
    }

    pathInput.value = "C:\\DESKWEB\\DOCS\\README.TXT";
    openButton.click();
    await tick();
    expect(editor.value).toBe("Welcome to DeskWeb 0.8 «Beige»");
    expect(status?.textContent).toContain("Opened");

    editor.value = "Changed text";
    pathInput.value = "C:\\note.txt";
    saveButton.click();
    await tick();
    expect(await vfs.readFile("C:\\note.txt")).toEqual({
      ok: true,
      value: "Changed text",
    });
    expect(status?.textContent).toContain("Saved");
  });

  it("opens a file passed through onArgs", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile("C:\\opened.txt", "opened by argument");
    const instance = createInstance(ctx, "notepad");
    instance.onArgs?.({ path: "C:\\opened.txt" });
    await tick();
    expect(
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor")?.value,
    ).toBe("opened by argument");
    expect(
      instance.root.querySelector<HTMLInputElement>(".notepad-path")?.value,
    ).toBe("C:\\opened.txt");
  });
});

describe("Calculator app", () => {
  it("performs the four arithmetic operations and C", () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "calc");
    const display = instance.root.querySelector<HTMLElement>(".calc-display");
    if (!display) {
      throw new Error("Calculator display missing");
    }
    const press = (key: string): void => {
      instance.root
        .querySelector<HTMLButtonElement>(`.calc-key[data-key="${key}"]`)
        ?.click();
    };

    press("1");
    press("2");
    press("+");
    press("7");
    press("=");
    expect(display.textContent).toBe("19");

    press("C");
    press("8");
    press("*");
    press("5");
    press("=");
    expect(display.textContent).toBe("40");

    press("C");
    press("9");
    press("/");
    press("0");
    press("=");
    expect(display.textContent).toBe("Error");
    press("C");
    expect(display.textContent).toBe("0");
  });
});

describe("File Manager app", () => {
  it("lists, creates, navigates and deletes folders", async () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "fm");
    await tick();

    const findEntry = (name: string): HTMLButtonElement | undefined =>
      instance.root.querySelector<HTMLButtonElement>(
        `.fm-entry[data-name="${name}"]`,
      ) ?? undefined;

    expect(findEntry("DESKWEB")).toBeDefined();
    const nameInput = instance.root.querySelector<HTMLInputElement>(
      ".fm-name-input",
    );
    const mkdirButton = instance.root.querySelector<HTMLButtonElement>(
      ".fm-mkdir",
    );
    if (!nameInput || !mkdirButton) {
      throw new Error("File Manager controls missing");
    }
    nameInput.value = "TESTDIR";
    mkdirButton.click();
    await tick();
    expect(findEntry("TESTDIR")).toBeDefined();

    findEntry("TESTDIR")?.dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true }),
    );
    await tick();
    expect(
      instance.root.querySelector<HTMLElement>(".fm-path")?.textContent,
    ).toBe("C:\\TESTDIR");

    instance.root.querySelector<HTMLButtonElement>(".fm-up")?.click();
    await tick();
    expect(
      instance.root.querySelector<HTMLElement>(".fm-path")?.textContent,
    ).toBe("C:\\");

    findEntry("TESTDIR")?.click();
    instance.root.querySelector<HTMLButtonElement>(".fm-delete")?.click();
    await tick();
    expect(findEntry("TESTDIR")).toBeUndefined();
  });

  it("previews file contents", async () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "fm");
    await tick();
    instance.root
      .querySelector<HTMLButtonElement>('.fm-entry[data-name="AUTOEXEC.BAT"]')
      ?.click();
    await tick();
    expect(
      instance.root.querySelector<HTMLElement>(".fm-preview")?.textContent,
    ).toContain("@echo off");
  });

  it("double-clicking a file requests that it be opened", async () => {
    const { ctx } = createContext();
    const received: unknown[] = [];
    const off = kernelBus.on(FILE_OPEN_EVENT, (payload) => {
      received.push(payload);
    });
    try {
      const instance = createInstance(ctx, "fm");
      await tick();
      instance.root
        .querySelector<HTMLButtonElement>(
          '.fm-entry[data-name="AUTOEXEC.BAT"]',
        )
        ?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      expect(received).toEqual([{ path: "c:\\autoexec.bat" }]);
    } finally {
      off();
    }
  });
});

describe("Paint app", () => {
  it("provides a 320×200 canvas and a 16-color palette", () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "paint");
    const canvas = instance.root.querySelector<HTMLCanvasElement>(
      ".paint-canvas",
    );
    expect(canvas?.width).toBe(320);
    expect(canvas?.height).toBe(200);
    const swatches = instance.root.querySelectorAll(".paint-swatch");
    expect(swatches).toHaveLength(16);
    const red = instance.root.querySelector<HTMLButtonElement>(
      '.paint-swatch[data-color="#ff0000"]',
    );
    red?.click();
    expect(red?.classList.contains("paint-swatch-active")).toBe(true);
  });
});

describe("About app", () => {
  it("shows version, description and README reference", () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "about");
    expect(instance.root.textContent).toContain("DeskWeb 0.8.0 «Beige»");
    expect(instance.root.textContent).toContain("README.TXT");
  });
});
