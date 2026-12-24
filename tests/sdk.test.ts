import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerBuiltinApps } from "../src/apps";
import { AppRegistryImpl, type AppDefinition } from "../src/kernel/apps";
import {
  clearExternalApps,
  ensureDeskWebGlobal,
  installExternalApps,
  listExternalApps,
  registerExternalApp,
} from "../src/sdk";
import { defineApp } from "../src/sdk/define";
import {
  loadSettings,
  registerKnownAppIds,
  setFileAssociation,
} from "../src/settings/store";
import { StartMenu } from "../src/wm/startmenu";

function makeDefinition(overrides: Partial<AppDefinition> = {}): AppDefinition {
  return {
    id: "hello",
    title: "Hello",
    icon: "★",
    defaultSize: { w: 320, h: 200 },
    create: () => ({ root: document.createElement("div") }),
    ...overrides,
  };
}

beforeEach(() => {
  clearExternalApps();
  delete window.DeskWeb;
  document.body.replaceChildren();
});

afterEach(() => {
  clearExternalApps();
  delete window.DeskWeb;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("defineApp", () => {
  it("accepts a valid definition and rejects malformed ones", () => {
    const definition = makeDefinition();
    expect(defineApp(definition)).toBe(definition);
    expect(() => defineApp(makeDefinition({ id: "Bad Id" }))).toThrow(
      /Invalid app id/,
    );
    expect(() => defineApp(makeDefinition({ title: "" }))).toThrow(
      /non-empty title/,
    );
    expect(() =>
      defineApp(makeDefinition({ defaultSize: { w: 0, h: 100 } })),
    ).toThrow(/defaultSize/);
    expect(() =>
      defineApp(
        makeDefinition({
          minSize: { w: 100, h: -1 },
        }),
      ),
    ).toThrow(/minSize/);
    expect(() =>
      defineApp(makeDefinition({ storageNamespace: "deskweb.hello" })),
    ).toThrow(/storageNamespace/);
    expect(() =>
      defineApp(
        makeDefinition({
          create: null as unknown as AppDefinition["create"],
        }),
      ),
    ).toThrow(/create\(ctx\)/);
  });
});

describe("external app registration", () => {
  it("registers and lists external applications", () => {
    const definition = registerExternalApp(makeDefinition({ id: "hello" }));
    expect(listExternalApps()).toEqual([definition]);
    expect(() => registerExternalApp(makeDefinition({ id: "hello" }))).toThrow(
      /already registered/,
    );
  });

  it("installs external apps after the built-ins", () => {
    const definition = registerExternalApp(makeDefinition({ id: "hello" }));
    const apps = new AppRegistryImpl();
    registerBuiltinApps(apps);
    expect(installExternalApps(apps)).toBe(1);
    expect(apps.get("hello")).toBe(definition);
    expect(apps.list()).toHaveLength(13);
  });

  it("lets built-in applications win on an id conflict", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    registerExternalApp(makeDefinition({ id: "notepad", title: "Shadow" }));
    const apps = new AppRegistryImpl();
    registerBuiltinApps(apps);
    expect(installExternalApps(apps)).toBe(0);
    expect(apps.get("notepad")?.title).toBe("Notepad");
    expect(warn).toHaveBeenCalled();
  });

  it("consumes the host-page queue and validates its entries", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const valid = makeDefinition({ id: "queued" });
    window.DeskWeb = {
      apps: [valid, { id: "Broken Id" }],
    };
    const apps = new AppRegistryImpl();
    expect(installExternalApps(apps)).toBe(1);
    expect(apps.get("queued")).toBe(valid);
    expect(window.DeskWeb.apps).toEqual([]);
    expect(warn).toHaveBeenCalled();
  });

  it("keeps the global hook idempotent", async () => {
    ensureDeskWebGlobal(window);
    const register = window.DeskWeb?.registerApp;
    ensureDeskWebGlobal(window);
    expect(window.DeskWeb?.registerApp).toBe(register);
    expect(Array.isArray(window.DeskWeb?.apps)).toBe(true);
  });

  it("shows external apps in the Start menu after the built-ins", () => {
    const opened: string[] = [];
    const menu = new StartMenu(document, {
      onOpenApp: (appId) => {
        opened.push(appId);
      },
      onToggleMode: () => undefined,
      onShutdown: () => undefined,
      getModeLabel: () => "Floating",
      getApps: () => [
        { id: "notepad", title: "Notepad" },
        { id: "hello", title: "Hello SDK" },
      ],
    });
    try {
      const ids = Array.from(
        menu.element.querySelectorAll<HTMLButtonElement>(".start-menu-item"),
      ).map((item) => item.dataset["appId"]);
      expect(ids).toContain("hello");
      expect(ids.indexOf("hello")).toBeGreaterThan(ids.indexOf("notepad"));
      menu.element
        .querySelector<HTMLButtonElement>('[data-app-id="hello"]')
        ?.click();
      expect(opened).toEqual(["hello"]);
    } finally {
      menu.dispose();
    }
  });

  it("rebuilds the Start menu application list after runtime registry changes", () => {
    const opened: string[] = [];
    let apps: Array<{ id: string; title: string }> = [
      { id: "notepad", title: "Notepad" },
    ];
    const menu = new StartMenu(document, {
      onOpenApp: (appId) => {
        opened.push(appId);
      },
      onToggleMode: () => undefined,
      onShutdown: () => undefined,
      getModeLabel: () => "Floating",
      getApps: () => apps,
    });
    try {
      expect(
        menu.element.querySelector('[data-app-id="sandbox-note"]'),
      ).toBeNull();
      apps = [...apps, { id: "sandbox-note", title: "Sandbox Note" }];
      menu.refreshApps();
      expect(
        menu.element.querySelectorAll('[data-app-id="sandbox-note"]'),
      ).toHaveLength(1);
      expect(
        Array.from(menu.element.querySelectorAll(".start-menu-item")).map(
          (item) => (item as HTMLElement).dataset["appId"],
        ),
      ).toContain("sandbox-note");
      menu.element
        .querySelector<HTMLButtonElement>('[data-app-id="sandbox-note"]')
        ?.click();
      expect(opened).toEqual(["sandbox-note"]);
    } finally {
      menu.dispose();
    }
  });

  it("accepts external apps as file handlers once registered", () => {
    registerKnownAppIds(["hello"]);
    setFileAssociation("sdk", "hello");
    expect(loadSettings(localStorage).fileAssociations["sdk"]).toBe("hello");
  });
});
