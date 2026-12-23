import { beforeEach, describe, expect, it } from "vitest";
import { registerApps } from "../src/apps";
import { AppRegistryImpl, type AppContext } from "../src/kernel/apps";
import { EventBus } from "../src/kernel/bus";
import { createAppServices } from "../src/kernel/services";
import { MemoryVfs } from "../src/vfs";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";

const dummyIO: TerminalIO = {
  write: () => undefined,
  writeLine: () => undefined,
  clear: () => undefined,
  onLine: () => undefined,
};

const windowHandle = {
  id: "win-1",
  setTitle: () => undefined,
  close: () => undefined,
  minimize: () => undefined,
  maximize: () => undefined,
  restore: () => undefined,
  focus: () => undefined,
  getSize: () => ({ w: 540, h: 380 }),
};

function createContext(): { ctx: AppContext; bus: EventBus; vfs: MemoryVfs } {
  const apps = new AppRegistryImpl();
  registerApps(apps);
  const vfs = new MemoryVfs();
  const shell = new Shell({ vfs, io: dummyIO, apps, mode: "windowed" });
  const bus = new EventBus();
  return {
    ctx: {
      vfs,
      shell,
      apps,
      window: windowHandle,
      ...createAppServices("search", { storage: localStorage, bus }),
    },
    bus,
    vfs,
  };
}

async function waitForSearch(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 140));
  await Promise.resolve();
}

describe("global search app", () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
  });

  it("finds VFS files and opens the selected one", async () => {
    const { ctx, bus, vfs } = createContext();
    await vfs.writeFile("C:\\ALPHA.TXT", "alpha");
    const events: Array<{ event: string; payload: unknown }> = [];
    bus.on("file:open", (payload) =>
      events.push({ event: "file:open", payload }),
    );
    const definition = ctx.apps.get("search");
    if (!definition) {
      throw new Error("Search app is not registered");
    }
    const instance = definition.create(ctx);
    document.body.append(instance.root);
    const input =
      instance.root.querySelector<HTMLInputElement>(".search-input");
    if (!input) {
      throw new Error("Search input missing");
    }
    input.value = "alpha";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await waitForSearch();

    const file = instance.root.querySelector<HTMLButtonElement>(
      '.search-result[data-kind="file"]',
    );
    expect(file?.textContent).toContain("ALPHA.TXT");
    file?.click();
    expect(events).toContainEqual({
      event: "file:open",
      payload: { path: "c:\\ALPHA.TXT" },
    });
    instance.dispose?.();
    instance.root.remove();
  });

  it("finds shell commands and inserts the selected command into Terminal", async () => {
    const { ctx, bus } = createContext();
    const events: unknown[] = [];
    bus.on("app:open", (payload) => events.push(payload));
    const definition = ctx.apps.get("search");
    if (!definition) {
      throw new Error("Search app is not registered");
    }
    const instance = definition.create(ctx);
    const input =
      instance.root.querySelector<HTMLInputElement>(".search-input");
    if (!input) {
      throw new Error("Search input missing");
    }
    input.value = "find";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await waitForSearch();
    const command = instance.root.querySelector<HTMLButtonElement>(
      '.search-result[data-kind="command"]',
    );
    expect(command?.textContent).toContain("find");
    command?.click();
    expect(events).toContainEqual({ appId: "terminal", args: ["find"] });
    instance.dispose?.();
    instance.root.remove();
  });

  it("finds applications and supports keyboard selection", async () => {
    const { ctx, bus } = createContext();
    const events: unknown[] = [];
    bus.on("app:open", (payload) => events.push(payload));
    const definition = ctx.apps.get("search");
    if (!definition) {
      throw new Error("Search app is not registered");
    }
    const instance = definition.create(ctx);
    const input =
      instance.root.querySelector<HTMLInputElement>(".search-input");
    if (!input) {
      throw new Error("Search input missing");
    }
    input.value = "calculator";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await waitForSearch();
    const app = instance.root.querySelector<HTMLButtonElement>(
      '.search-result[data-kind="app"]',
    );
    expect(app?.textContent).toContain("Calculator");
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(events).toContainEqual({ appId: "calc", args: [] });
    instance.dispose?.();
    instance.root.remove();
  });
});
