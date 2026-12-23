import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventBus } from "../src/kernel/bus";
import { createAppServices } from "../src/kernel/services";
import {
  RELOAD_REQUEST_EVENT,
  WM_RESET_LAYOUT_EVENT,
  loadSettings,
} from "../src/settings/store";
import { WM_LAYOUT_STORAGE_KEY } from "../src/wm/layout";
import { MemoryVfs } from "../src/vfs";

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});

afterEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("AppContext storage service", () => {
  it("namespaces keys per application and round-trips JSON", () => {
    const services = createAppServices("notes", { storage: localStorage });
    services.storage.set("recent", ["c:\\a.txt", "c:\\b.txt"]);
    expect(localStorage.getItem("deskweb.app.notes.recent")).toBe(
      '["c:\\\\a.txt","c:\\\\b.txt"]',
    );
    expect(services.storage.get<string[]>("recent", [])).toEqual([
      "c:\\a.txt",
      "c:\\b.txt",
    ]);
    expect(services.storage.get("missing", { ok: true })).toEqual({
      ok: true,
    });
  });

  it("keeps an explicit legacy namespace and clears only its own keys", () => {
    localStorage.setItem("deskweb.other.value", "1");
    const services = createAppServices("notepad", {
      storage: localStorage,
      storageNamespace: "deskweb.notepad.",
    });
    services.storage.set("recent", ["c:\\a.txt"]);
    expect(localStorage.getItem("deskweb.notepad.recent")).not.toBeNull();
    expect(localStorage.getItem("deskweb.app.notepad.recent")).toBeNull();

    services.storage.clear();
    expect(localStorage.getItem("deskweb.notepad.recent")).toBeNull();
    expect(localStorage.getItem("deskweb.other.value")).toBe("1");
  });

  it("falls back to entries written during a storage failure", () => {
    const broken = {
      length: 0,
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => undefined,
      clear: () => undefined,
      key: () => null,
    } as unknown as Storage;
    const services = createAppServices("offline", { storage: broken });
    services.storage.set("draft", { text: "keep me" });
    expect(services.storage.get("draft", null)).toEqual({ text: "keep me" });
    services.storage.remove("draft");
    expect(services.storage.get("draft", null)).toBeNull();
  });

  it("uses an in-memory store when persistent storage is null", () => {
    const services = createAppServices("memory", { storage: null });
    services.storage.set("count", 2);
    expect(services.storage.get("count", 0)).toBe(2);
    expect(localStorage.getItem("deskweb.app.memory.count")).toBeNull();
  });

  it("returns the fallback for damaged JSON", () => {
    localStorage.setItem("deskweb.app.broken.value", "{not json");
    const services = createAppServices("broken", { storage: localStorage });
    expect(services.storage.get("value", "fallback")).toBe("fallback");
  });
});

describe("AppContext settings service", () => {
  it("updates settings, persists them and notifies subscribers", () => {
    const services = createAppServices("settings", { storage: localStorage });
    const listener = vi.fn();
    const unsubscribe = services.settings.subscribe(listener);

    const next = services.settings.update({ clock24: false });
    expect(next.clock24).toBe(false);
    expect(loadSettings(localStorage).clock24).toBe(false);
    expect(services.settings.get().clock24).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    services.settings.update({ clock24: true });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("changes file associations through the settings service", () => {
    const services = createAppServices("fm", { storage: localStorage });
    const next = services.settings.setFileAssociation("txt", "notepad");
    expect(next.fileAssociations["txt"]).toBe("notepad");
    expect(services.settings.get().fileAssociations["txt"]).toBe("notepad");
  });

  it("clears the window layout and emits the reset event", () => {
    localStorage.setItem(WM_LAYOUT_STORAGE_KEY, "{}");
    const services = createAppServices("settings", { storage: localStorage });
    const listener = vi.fn();
    window.addEventListener(WM_RESET_LAYOUT_EVENT, listener);
    try {
      services.settings.resetWindowLayout();
    } finally {
      window.removeEventListener(WM_RESET_LAYOUT_EVENT, listener);
    }
    expect(localStorage.getItem(WM_LAYOUT_STORAGE_KEY)).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("requests a host reload through the service", () => {
    const services = createAppServices("settings", { storage: localStorage });
    const listener = vi.fn();
    window.addEventListener(RELOAD_REQUEST_EVENT, listener);
    try {
      services.settings.requestReload();
    } finally {
      window.removeEventListener(RELOAD_REQUEST_EVENT, listener);
    }
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("AppContext dialogs service", () => {
  it("resolves confirm with the clicked choice", async () => {
    const services = createAppServices("dialogs", { storage: localStorage });
    const pending = services.dialogs.confirm({
      title: "Unsaved changes",
      message: "Discard?",
    });
    const overlay = document.querySelector<HTMLElement>(
      ".deskweb-dialog-overlay",
    );
    expect(overlay).not.toBeNull();
    expect(overlay?.textContent).toContain("Unsaved changes");
    expect(overlay?.textContent).toContain("Discard?");
    overlay?.querySelector<HTMLButtonElement>(".deskweb-dialog-ok")?.click();
    await expect(pending).resolves.toBe(true);
    expect(document.querySelector(".deskweb-dialog-overlay")).toBeNull();
  });

  it("cancels on Escape and returns false", async () => {
    const services = createAppServices("dialogs", { storage: localStorage });
    const pending = services.dialogs.confirm({ message: "Continue?" });
    const dialog = document.querySelector<HTMLElement>(".deskweb-dialog");
    dialog?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await expect(pending).resolves.toBe(false);
  });

  it("resolves alert with OK and hides the cancel button", async () => {
    const services = createAppServices("dialogs", { storage: localStorage });
    const pending = services.dialogs.alert({ message: "Done" });
    expect(document.querySelector(".deskweb-dialog-cancel")).toBeNull();
    document.querySelector<HTMLButtonElement>(".deskweb-dialog-ok")?.click();
    await expect(pending).resolves.toBeUndefined();
  });

  it("returns the prompt value and null on cancel", async () => {
    const services = createAppServices("dialogs", { storage: localStorage });
    const accepted = services.dialogs.prompt({
      message: "Name",
      defaultValue: "old",
    });
    const input = document.querySelector<HTMLInputElement>(
      ".deskweb-dialog-input",
    );
    expect(input?.value).toBe("old");
    if (input) {
      input.value = "new";
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    }
    await expect(accepted).resolves.toBe("new");

    const declined = services.dialogs.prompt({ message: "Name" });
    document
      .querySelector<HTMLButtonElement>(".deskweb-dialog-cancel")
      ?.click();
    await expect(declined).resolves.toBeNull();
  });

  it("opens files through the host VFS browser", async () => {
    const vfs = new MemoryVfs();
    await vfs.mkdir("C:\\DOCS");
    await vfs.writeFile("C:\\DOCS\\A.TXT", "a");
    const services = createAppServices("dialogs", {
      storage: localStorage,
      vfs,
    });
    const pending = services.dialogs.openFile({ startPath: "C:\\DOCS" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const entry = document.querySelector<HTMLButtonElement>(
      '.deskweb-file-dialog-entry[data-name="A.TXT"]',
    );
    expect(entry).not.toBeNull();
    entry?.click();
    document.querySelector<HTMLButtonElement>(".deskweb-dialog-ok")?.click();
    await expect(pending).resolves.toBe("c:\\docs\\A.TXT");
  });

  it("saves to a typed path and rejects an empty one", async () => {
    const vfs = new MemoryVfs();
    const services = createAppServices("dialogs", {
      storage: localStorage,
      vfs,
    });
    const pending = services.dialogs.saveFile({ startPath: "C:\\" });
    const input = document.querySelector<HTMLInputElement>(
      ".deskweb-dialog-input",
    );
    if (!input) {
      throw new Error("File dialog input missing");
    }
    input.value = "";
    document.querySelector<HTMLButtonElement>(".deskweb-dialog-ok")?.click();
    await Promise.resolve();
    expect(
      document.querySelector<HTMLElement>(".deskweb-dialog-error")?.textContent,
    ).toContain("Enter a file path");
    input.value = "C:\\NEW.TXT";
    document.querySelector<HTMLButtonElement>(".deskweb-dialog-ok")?.click();
    await expect(pending).resolves.toBe("C:\\NEW.TXT");
  });
});

describe("AppContext bus service", () => {
  it("publishes events through the provided bus", () => {
    const bus = new EventBus();
    const services = createAppServices("events", { storage: null, bus });
    const listener = vi.fn();
    const off = services.bus.on("demo:ping", listener);
    services.bus.emit("demo:ping", { value: 1 });
    expect(listener).toHaveBeenCalledWith({ value: 1 });
    off();
    services.bus.emit("demo:ping", { value: 2 });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
