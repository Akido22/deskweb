import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settingsApp } from "../src/apps/settings";
import {
  DappRuntime,
  clearActiveDappRuntime,
  setActiveDappRuntime,
} from "../src/dapps";
import type { AppContext, AppInstance, WindowHandle } from "../src/kernel/apps";
import { AppRegistryImpl } from "../src/kernel/apps";
import { createAppServices } from "../src/kernel/services";
import { MemoryVfs } from "../src/vfs";

const encoder = new TextEncoder();
let dbSequence = 0;
let createdDbs: string[] = [];
let runtimes: DappRuntime[] = [];
let instances: AppInstance[] = [];

function nextDbName(): string {
  dbSequence += 1;
  return `deskweb-dapp-ui-test-${dbSequence}`;
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

function makeDappJson(
  id = "notes-plus",
  version = "1.0.0",
  title = "Notes Plus",
  permissions = ["vfs.read", "network"],
): string {
  return JSON.stringify({
    schema: "deskweb.dapp",
    version: 1,
    manifest: {
      id,
      title,
      version,
      icon: "📝",
      permissions,
      entry: "app/index.html",
    },
    files: {
      "app/index.html": "<!doctype html><p>Notes</p>",
    },
  });
}

async function openRuntime(): Promise<DappRuntime> {
  const dbName = nextDbName();
  createdDbs.push(dbName);
  const runtime = await DappRuntime.open({
    apps: new AppRegistryImpl(),
    vfs: new MemoryVfs(),
    dbName,
    document,
    window,
  });
  runtimes.push(runtime);
  setActiveDappRuntime(runtime);
  return runtime;
}

function openSettingsUi(): {
  ctx: AppContext;
  root: HTMLElement;
  confirm: ReturnType<typeof vi.fn>;
} {
  const services = createAppServices("settings", { storage: localStorage });
  const confirm = vi.fn(async () => true);
  const windowHandle: WindowHandle = {
    id: "win-settings",
    setTitle: () => undefined,
    close: () => undefined,
    minimize: () => undefined,
    maximize: () => undefined,
    restore: () => undefined,
    focus: () => undefined,
    getSize: () => ({ w: 600, h: 540 }),
  };
  const ctx: AppContext = {
    vfs: new MemoryVfs(),
    shell: {} as AppContext["shell"],
    apps: new AppRegistryImpl(),
    window: windowHandle,
    ...services,
    dialogs: { ...services.dialogs, confirm },
  };
  const instance = settingsApp.create(ctx);
  document.body.append(instance.root);
  instances.push(instance);
  return { ctx, root: instance.root, confirm };
}

function clickCheckbox(checkbox: HTMLInputElement, checked: boolean): void {
  checkbox.checked = checked;
  checkbox.dispatchEvent(new Event("change", { bubbles: true }));
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  createdDbs = [];
  runtimes = [];
  instances = [];
});

afterEach(async () => {
  for (const instance of instances.splice(0)) {
    instance.dispose?.();
    instance.root.remove();
  }
  clearActiveDappRuntime();
  for (const runtime of runtimes.splice(0)) {
    runtime.dispose();
  }
  for (const dbName of createdDbs.splice(0)) {
    await deleteDatabase(dbName);
  }
  document.body.replaceChildren();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Settings .dapp management UI", () => {
  it("installs from URL, manages permissions/enabled state and deletes the app", async () => {
    const runtime = await openRuntime();
    const { root, confirm } = openSettingsUi();
    expect(
      root.querySelector('[data-settings-section="dapps"]'),
    ).not.toBeNull();
    expect(root.querySelector(".settings-dapps-empty")?.textContent).toContain(
      "No applications installed yet",
    );

    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () =>
        encoder.encode(makeDappJson()).slice().buffer as ArrayBuffer,
    }));
    vi.stubGlobal("fetch", fetchMock);
    const urlInput = root.querySelector<HTMLInputElement>(
      ".settings-dapps-url",
    );
    expect(urlInput).not.toBeNull();
    urlInput!.value = "https://example.test/notes.dapp";
    root
      .querySelector<HTMLButtonElement>(".settings-dapps-url-button")
      ?.click();
    await vi.waitFor(() => {
      expect(
        root.querySelector('.settings-dapp[data-app-id="notes-plus"]'),
      ).not.toBeNull();
    });
    expect(fetchMock).toHaveBeenCalledWith("https://example.test/notes.dapp", {
      credentials: "omit",
    });
    expect(runtime.registry.get("notes-plus")?.manifest.version).toBe("1.0.0");

    const permission = (name: string): HTMLInputElement | null =>
      root.querySelector<HTMLInputElement>(
        `.settings-dapp[data-app-id="notes-plus"] .settings-dapp-permission-checkbox[data-permission="${name}"]`,
      );
    expect(permission("vfs.read")?.checked).toBe(false);
    expect(permission("network")?.checked).toBe(false);
    clickCheckbox(permission("network")!, true);
    await vi.waitFor(() => {
      expect(runtime.permissions.isGranted("notes-plus", "network")).toBe(true);
    });
    clickCheckbox(permission("network")!, false);
    await vi.waitFor(() => {
      expect(runtime.permissions.isGranted("notes-plus", "network")).toBe(
        false,
      );
    });

    root.querySelector<HTMLButtonElement>(".settings-dapps-toggle")?.click();
    await vi.waitFor(() => {
      expect(runtime.registry.isEnabled("notes-plus")).toBe(false);
    });
    expect(root.querySelector(".settings-dapps-disabled-note")).not.toBeNull();
    expect(root.querySelector(".settings-dapps-open")).toBeNull();

    root.querySelector<HTMLButtonElement>(".settings-dapps-toggle")?.click();
    await vi.waitFor(() => {
      expect(runtime.registry.isEnabled("notes-plus")).toBe(true);
    });
    expect(root.querySelector(".settings-dapps-open")).not.toBeNull();

    root.querySelector<HTMLButtonElement>(".settings-dapps-delete")?.click();
    await vi.waitFor(() => {
      expect(runtime.registry.get("notes-plus")).toBeUndefined();
    });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(
      root.querySelector('.settings-dapp[data-app-id="notes-plus"]'),
    ).toBeNull();
    expect(root.querySelector(".settings-dapps-empty")?.textContent).toContain(
      "No applications installed yet",
    );
  });

  it("installs from a local file and switches the new UI text to Russian", async () => {
    const runtime = await openRuntime();
    const { ctx, root } = openSettingsUi();
    ctx.settings.update({ language: "ru" });
    await vi.waitFor(() => {
      expect(
        root.querySelector('[data-settings-section="dapps"] .settings-heading')
          ?.textContent,
      ).toBe("Приложения");
    });
    expect(root.querySelector(".settings-dapps-file-button")?.textContent).toBe(
      "Выбрать файл...",
    );

    const fileInput = root.querySelector<HTMLInputElement>(
      ".settings-dapps-file",
    );
    expect(fileInput).not.toBeNull();
    const payload = encoder
      .encode(makeDappJson("file-app", "2.0.0", "File App", []))
      .slice().buffer as ArrayBuffer;
    Object.defineProperty(fileInput!, "files", {
      configurable: true,
      value: [
        {
          name: "file-app.dapp",
          arrayBuffer: async () => payload,
        },
      ],
    });
    fileInput!.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => {
      expect(
        root.querySelector('.settings-dapp[data-app-id="file-app"]'),
      ).not.toBeNull();
    });
    expect(runtime.registry.get("file-app")?.manifest.title).toBe("File App");
    expect(
      root.querySelector(".settings-dapp-permissions-empty")?.textContent,
    ).toBe("Разрешения не запрошены.");
  });
});
