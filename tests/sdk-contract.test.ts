import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AppContext, type WindowHandle } from "../src/sdk";
import { AppRegistryImpl } from "../src/kernel/apps";
import {
  SDK_MAJOR_VERSION,
  SDK_VERSION,
  clearExternalApps,
  DAPP_RPC_METHODS,
  ensureDeskWebGlobal,
  getDappPermissionBridge,
  installExternalDappPackages,
  installExternalApps,
  listExternalApps,
  loadSandboxApp,
  parseDappManifest,
  parseDappPackage,
  registerExternalApp,
} from "../src/sdk";
import {
  DappRuntime,
  clearActiveDappRuntime,
  setActiveDappRuntime,
} from "../src/dapps";
import { MemoryVfs } from "../src/vfs";
import { createAppServices } from "../src/kernel/services";
import type { AlertDialogOptions, AppDialogs } from "../src/kernel/services";
import type { AppDefinition } from "../src/kernel/apps";
import {
  loadSettings,
  registerKnownAppIds,
  setFileAssociation,
} from "../src/settings/store";

const SDK_V1_SURFACE = [
  "SDK_MAJOR_VERSION",
  "SDK_VERSION",
  "clearExternalApps",
  "defineApp",
  "ensureDeskWebGlobal",
  "installExternalApps",
  "listExternalApps",
  "registerExternalApp",
];
const SDK_V1_1_ADDITIONS = [
  "DAPP_RPC_METHODS",
  "DappSdkError",
  "getDappPermissionBridge",
  "installExternalDappPackages",
  "loadSandboxApp",
  "parseDappManifest",
  "parseDappPackage",
];
const RUNTIME_SURFACE = [...SDK_V1_SURFACE, ...SDK_V1_1_ADDITIONS].sort();

function makeDefinition(overrides: Partial<AppDefinition> = {}): AppDefinition {
  return {
    id: "contract-app",
    title: "Contract App",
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

describe("App SDK v1.1 public surface", () => {
  it("keeps every v1 runtime export and adds only the 1.1 surface", async () => {
    const surface = Object.keys(await import("../src/sdk")).sort();
    expect(surface).toEqual(RUNTIME_SURFACE);
  });

  it("exposes SDK 1.1.0 without changing the major contract", () => {
    expect(SDK_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(SDK_MAJOR_VERSION).toBe(1);
    expect(SDK_VERSION).toBe("1.1.0");
  });

  it("publishes the SDK version and registration hook on window.DeskWeb", () => {
    ensureDeskWebGlobal(window);
    expect(window.DeskWeb?.version).toBe(SDK_VERSION);
    const definition = makeDefinition();
    expect(window.DeskWeb?.registerApp?.(definition)).toBe(definition);
    expect(window.DeskWeb?.apps).toEqual([definition]);

    const apps = new AppRegistryImpl();
    expect(installExternalApps(apps)).toBe(1);
    expect(apps.get("contract-app")).toBe(definition);
    expect(window.DeskWeb?.apps).toEqual([]);
  });

  it("keeps file-handler registration compatible with the public settings service", () => {
    registerKnownAppIds(["contract-app"]);
    setFileAssociation("contract", "contract-app");
    expect(loadSettings(localStorage).fileAssociations["contract"]).toBe(
      "contract-app",
    );
  });

  it("registers and runs examples/hello-sdk-app.ts through the public entry only", async () => {
    const source = readFileSync(
      join(process.cwd(), "examples", "hello-sdk-app.ts"),
      "utf8",
    );
    const imports = Array.from(
      source.matchAll(/from\s+"([^"]+)"/g),
      (match) => match[1],
    );
    expect(new Set(imports)).toEqual(new Set(["../src/sdk"]));

    clearExternalApps();
    const example = await import("../examples/hello-sdk-app");
    const definition = listExternalApps().find((app) => app.id === "hello-sdk");
    expect(definition).toBeDefined();
    expect(definition).toBe(example.helloSdkApp);
    expect(definition?.storageNamespace).toBe("deskweb.hello-sdk.");

    const registry = new AppRegistryImpl();
    expect(installExternalApps(registry)).toBe(1);
    expect(registry.get("hello-sdk")).toBe(definition);

    const services = createAppServices("hello-sdk", {
      storage: null,
      storageNamespace: definition?.storageNamespace,
    });
    const alert = vi.fn<(options: AlertDialogOptions) => Promise<void>>(
      async () => undefined,
    );
    const dialogs: AppDialogs = { ...services.dialogs, alert };
    const windowHandle: WindowHandle = {
      id: "contract-window",
      setTitle: () => undefined,
      close: () => undefined,
      minimize: () => undefined,
      maximize: () => undefined,
      restore: () => undefined,
      focus: () => undefined,
      getSize: () => ({ w: 320, h: 200 }),
    };
    const ctx: AppContext = {
      vfs: {} as AppContext["vfs"],
      shell: {} as AppContext["shell"],
      apps: registry,
      window: windowHandle,
      storage: services.storage,
      settings: services.settings,
      dialogs,
      bus: services.bus,
    };

    const instance = definition!.create(ctx);
    const button =
      instance.root.querySelector<HTMLButtonElement>(".sdk-hello-button");
    expect(button).not.toBeNull();
    button!.click();

    expect(services.storage.get("count", 0)).toBe(1);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0].message).toContain("#1");
    expect(
      instance.root.querySelector(".sdk-hello-counter")?.textContent,
    ).toContain("1");
    instance.dispose?.();
  });

  it("rejects definitions that violate the documented contract", () => {
    expect(() =>
      registerExternalApp(makeDefinition({ id: "Invalid Id" })),
    ).toThrow(/Invalid app id/);
    expect(() =>
      registerExternalApp(makeDefinition({ defaultSize: { w: -1, h: 10 } })),
    ).toThrow(/defaultSize/);
    expect(() =>
      registerExternalApp(makeDefinition({ storageNamespace: "deskweb.x" })),
    ).toThrow(/storageNamespace/);
    const definition = registerExternalApp(makeDefinition());
    expect(definition).toEqual(
      expect.objectContaining({
        id: "contract-app",
        title: "Contract App",
        icon: "★",
      }),
    );
  });

  it("parses the .dapp example, loads it into the sandbox runtime and bridges permissions", async () => {
    const exampleJson = readFileSync(
      join(process.cwd(), "examples", "sandbox-hello.dapp.json"),
      "utf8",
    );
    const packageSource = readFileSync(
      join(process.cwd(), "examples", "load-sandbox-app.ts"),
      "utf8",
    );
    expect(
      new Set(
        Array.from(
          packageSource.matchAll(/from\s+"([^"]+)"/g),
          (match) => match[1],
        ),
      ),
    ).toEqual(new Set(["../src/sdk"]));

    const parsed = JSON.parse(exampleJson) as {
      manifest: Record<string, unknown>;
      files: Record<string, unknown>;
    };
    const pkg = await parseDappPackage(exampleJson);
    expect(pkg.manifest.id).toBe("sandbox-hello");
    expect(parseDappManifest(parsed.manifest)).toEqual(pkg.manifest);
    expect(DAPP_RPC_METHODS).toContain("vfs.readFile");
    await expect(loadSandboxApp(pkg)).rejects.toMatchObject({
      name: "DappSdkError",
      code: "runtime-unavailable",
    });

    const dbName = `deskweb-sdk-contract-${Date.now()}-${Math.random()}`;
    const runtime = await DappRuntime.open({
      apps: new AppRegistryImpl(),
      vfs: new MemoryVfs(),
      dbName,
      document,
      window,
    });
    setActiveDappRuntime(runtime);
    try {
      const installed = await loadSandboxApp(pkg);
      expect(installed.id).toBe("sandbox-hello");
      expect(runtime.registry.get("sandbox-hello")?.enabled).toBe(true);

      const bridge = getDappPermissionBridge("sandbox-hello");
      expect(bridge).not.toBeNull();
      expect(bridge?.request()).toEqual(["vfs.read"]);
      expect(bridge?.isGranted("vfs.read")).toBe(false);
      expect(await bridge?.grant(["vfs.read"])).toEqual(["vfs.read"]);
      expect(bridge?.isGranted("vfs.read")).toBe(true);
      expect(await bridge?.revoke("vfs.read")).toBe(true);
      expect(bridge?.granted()).toEqual([]);

      ensureDeskWebGlobal(window);
      const second = {
        ...pkg,
        manifest: { ...pkg.manifest, id: "sandbox-hello-2" },
      };
      expect(window.DeskWeb?.registerPackage?.(second)).toBe(second);
      expect(window.DeskWeb?.packages).toHaveLength(1);
      expect(await installExternalDappPackages(window)).toBe(1);
      expect(window.DeskWeb?.packages).toEqual([]);
      expect(runtime.registry.get("sandbox-hello-2")?.manifest.title).toBe(
        "Sandbox Hello",
      );

      expect(() => parseDappManifest({ id: "Bad Id" })).toThrow();
      await expect(
        parseDappPackage(JSON.stringify({ ...parsed, schema: "other" })),
      ).rejects.toMatchObject({ name: "DappPackageError" });
    } finally {
      clearActiveDappRuntime(runtime);
      runtime.dispose();
      await new Promise<void>((resolve) => {
        const request = indexedDB.deleteDatabase(dbName);
        request.onsuccess = () => resolve();
        request.onerror = () => resolve();
        request.onblocked = () => resolve();
      });
    }
  });
});
