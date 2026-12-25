import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerApps } from "../src/apps";
import {
  AppRegistryImpl,
  type AppContext,
  type AppInstance,
  type SystemApi,
  type SystemWindow,
  type WindowHandle,
} from "../src/kernel/apps";
import { WINDOW_CHANGE_EVENT, kernelBus } from "../src/kernel/bus";
import { createAppServices } from "../src/kernel/services";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";
import {
  downloadVfsBackup,
  readBackupFile,
  restoreVfsFromBackup,
} from "../src/settings/backup";
import { buildCalendarMonth, shiftMonth } from "../src/settings/calendar";
import { changeSettings } from "../src/settings/store";
import { IndexedDbVfs, MemoryVfs, RECYCLE_ROOT_PATH } from "../src/vfs";
import {
  clearRecycleBin,
  loadRecycleItems,
  moveToRecycle,
  restoreAllFromRecycle,
  restoreFromRecycle,
} from "../src/vfs/recycle";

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

function createContext(system?: SystemApi): {
  ctx: AppContext;
  vfs: MemoryVfs;
} {
  const apps = new AppRegistryImpl();
  registerApps(apps);
  const vfs = new MemoryVfs();
  const shell = new Shell({ vfs, io: dummyIO, apps, mode: "windowed" });
  return {
    ctx: {
      vfs,
      shell,
      apps,
      window: handle,
      system,
      ...createAppServices("test", { storage: localStorage }),
    },
    vfs,
  };
}

function createApp(ctx: AppContext, appId: string): AppInstance {
  const definition = ctx.apps.get(appId);
  if (!definition) {
    throw new Error(`App ${appId} is not registered`);
  }
  const instance = definition.create({
    ...ctx,
    ...createAppServices(appId, {
      storage: localStorage,
      storageNamespace: definition.storageNamespace,
    }),
  });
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

describe("Task Manager", () => {
  it("lists windows, reflects changes and ends the selected task", async () => {
    const windows: SystemWindow[] = [
      {
        id: "win-1",
        appId: "notepad",
        title: "Notepad",
        minimized: false,
        maximized: false,
        focused: true,
      },
      {
        id: "win-2",
        appId: "calc",
        title: "Calculator",
        minimized: true,
        maximized: false,
        focused: false,
      },
      {
        id: "win-3",
        appId: "paint",
        title: "Paint",
        minimized: false,
        maximized: true,
        focused: false,
      },
    ];
    const closed: string[] = [];
    const system: SystemApi = {
      listWindows: () => windows,
      closeWindow: (windowId: string) => {
        closed.push(windowId);
        const index = windows.findIndex((item) => item.id === windowId);
        if (index >= 0) {
          windows.splice(index, 1);
        }
      },
    };
    const { ctx } = createContext(system);
    const instance = createApp(ctx, "taskmgr");
    await tick();

    const rows =
      instance.root.querySelectorAll<HTMLTableRowElement>(".taskmgr-row");
    expect(rows).toHaveLength(3);
    expect(
      instance.root.querySelector<HTMLElement>(".taskmgr-summary")?.textContent,
    ).toContain("3 open windows");
    expect(rows[0]?.querySelector(".taskmgr-state")?.textContent).toBe(
      "Focused",
    );
    expect(rows[1]?.querySelector(".taskmgr-state")?.textContent).toBe(
      "Minimized",
    );
    expect(rows[2]?.querySelector(".taskmgr-state")?.textContent).toBe(
      "Maximized",
    );

    const endTask =
      instance.root.querySelector<HTMLButtonElement>(".taskmgr-end");
    expect(endTask?.disabled).toBe(true);
    const calcRow = instance.root.querySelector<HTMLTableRowElement>(
      '.taskmgr-row[data-app-id="calc"]',
    );
    calcRow?.click();
    expect(endTask?.disabled).toBe(false);
    endTask?.click();
    await tick();
    expect(closed).toEqual(["win-2"]);
    expect(instance.root.querySelectorAll(".taskmgr-row")).toHaveLength(2);

    windows.push({
      id: "win-9",
      appId: "clock",
      title: "Clock",
      minimized: false,
      maximized: false,
      focused: false,
    });
    instance.root.querySelector<HTMLButtonElement>(".taskmgr-refresh")?.click();
    expect(
      instance.root.querySelector('.taskmgr-row[data-window-id="win-9"]'),
    ).not.toBeNull();

    windows.splice(
      windows.findIndex((item) => item.id === "win-9"),
      1,
    );
    kernelBus.emit(WINDOW_CHANGE_EVENT);
    expect(
      instance.root.querySelector('.taskmgr-row[data-window-id="win-9"]'),
    ).toBeNull();
  });

  it("reports a missing system API without scraping the DOM", async () => {
    const { ctx } = createContext();
    const instance = createApp(ctx, "taskmgr");
    await tick();
    expect(instance.root.querySelectorAll(".taskmgr-row")).toHaveLength(0);
    expect(
      instance.root.querySelector<HTMLElement>(".taskmgr-empty")?.hidden,
    ).toBe(false);
    expect(
      instance.root.querySelector<HTMLElement>(".taskmgr-status")?.textContent,
    ).toContain("unavailable");
  });
});

describe("Clock / Calendar", () => {
  it("shows a live clock, current date and navigable month grid", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 16, 10, 36));
    const { ctx } = createContext();
    const instance = createApp(ctx, "clock");
    const root = instance.root;

    expect(root.querySelector(".clock-time")?.textContent).toBe("16:10:36");
    expect(root.querySelector(".clock-date")?.textContent).toContain(
      "December 22, 2026",
    );
    expect(root.querySelector(".clock-month")?.textContent).toBe(
      "December 2026",
    );
    expect(root.querySelectorAll(".clock-day")).toHaveLength(42);
    expect(root.querySelector(".clock-day-today")?.textContent).toBe("22");
    expect(
      root.querySelector<HTMLElement>(".clock-day-today")?.dataset["date"],
    ).toBe("2026-12-22");

    root.querySelector<HTMLButtonElement>(".clock-next")?.click();
    expect(root.querySelector(".clock-month")?.textContent).toBe(
      "January 2027",
    );
    expect(root.querySelector(".clock-day-today")).toBeNull();
    root.querySelector<HTMLButtonElement>(".clock-prev")?.click();
    expect(root.querySelector(".clock-month")?.textContent).toBe(
      "December 2026",
    );
    root.querySelector<HTMLButtonElement>(".clock-prev")?.click();
    expect(root.querySelector(".clock-month")?.textContent).toBe(
      "November 2026",
    );
    root.querySelector<HTMLButtonElement>(".clock-today")?.click();
    expect(root.querySelector(".clock-month")?.textContent).toBe(
      "December 2026",
    );
    expect(root.querySelector(".clock-day-today")?.textContent).toBe("22");

    await vi.advanceTimersByTimeAsync(1000);
    expect(root.querySelector(".clock-time")?.textContent).toBe("16:10:37");
    changeSettings({ clock24: false });
    expect(root.querySelector(".clock-time")?.textContent).toBe("04:10:37 PM");
  });

  it("creates, persists, edits and deletes calendar events", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 16, 10, 36));
    const { ctx } = createContext();
    const instance = createApp(ctx, "clock");
    const root = instance.root;
    expect(root.querySelector(".clock-day-has-events")).toBeNull();

    root.querySelector<HTMLButtonElement>(".clock-event-add")?.click();
    const form = root.querySelector<HTMLFormElement>(".clock-event-form");
    expect(form?.hidden).toBe(false);
    const submit = (): void => {
      form?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    };
    submit();
    expect(root.querySelector<HTMLElement>(".clock-event-error")?.hidden).toBe(
      false,
    );

    const title = root.querySelector<HTMLInputElement>(".clock-event-title");
    const date = root.querySelector<HTMLInputElement>(".clock-event-date");
    const time = root.querySelector<HTMLInputElement>(".clock-event-time");
    const note = root.querySelector<HTMLTextAreaElement>(".clock-event-note");
    if (!title || !date || !time || !note) {
      throw new Error("Clock event form missing");
    }
    title.value = "Dentist";
    date.value = "2026-12-24";
    time.value = "10:30";
    note.value = "Bring insurance";
    submit();
    expect(form?.hidden).toBe(true);
    expect(root.querySelectorAll(".clock-event")).toHaveLength(1);
    expect(root.querySelector(".clock-event-open")?.textContent).toContain(
      "Dentist",
    );
    expect(root.querySelector(".clock-event-open")?.textContent).toContain(
      "10:30",
    );
    const marker = root.querySelector<HTMLElement>(
      '.clock-day[data-date="2026-12-24"]',
    );
    expect(marker?.classList.contains("clock-day-has-events")).toBe(true);
    expect(marker?.dataset["events"]).toBe("1");

    const stored = JSON.parse(
      localStorage.getItem("deskweb.app.clock.calendarEvents") ?? "{}",
    ) as { version?: number; events?: Array<Record<string, unknown>> };
    expect(stored.version).toBe(1);
    expect(stored.events?.[0]).toMatchObject({
      title: "Dentist",
      date: "2026-12-24",
      time: "10:30",
      note: "Bring insurance",
    });

    // A fresh instance (as after a reload) reads the same profile storage.
    const reloaded = createApp(ctx, "clock");
    const second = reloaded.root;
    expect(second.querySelectorAll(".clock-event")).toHaveLength(1);
    expect(second.querySelector(".clock-event-open")?.textContent).toContain(
      "Dentist",
    );
    second.querySelector<HTMLButtonElement>(".clock-event-open")?.click();
    const editTitle =
      second.querySelector<HTMLInputElement>(".clock-event-title");
    const editTime =
      second.querySelector<HTMLInputElement>(".clock-event-time");
    if (!editTitle || !editTime) {
      throw new Error("Clock edit form missing");
    }
    expect(editTitle.value).toBe("Dentist");
    editTitle.value = "Dentist (moved)";
    editTime.value = "11:00";
    second
      .querySelector<HTMLFormElement>(".clock-event-form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(second.querySelector(".clock-event-open")?.textContent).toContain(
      "Dentist (moved)",
    );
    expect(second.querySelector(".clock-event-open")?.textContent).toContain(
      "11:00",
    );

    second.querySelector<HTMLButtonElement>(".clock-event-delete")?.click();
    await vi.advanceTimersByTimeAsync(0);
    second.querySelector<HTMLButtonElement>(".clock-dialog-ok")?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(second.querySelectorAll(".clock-event")).toHaveLength(0);
    expect(
      second.querySelector<HTMLElement>(".clock-events-empty")?.hidden,
    ).toBe(false);
    const storedAfter = JSON.parse(
      localStorage.getItem("deskweb.app.clock.calendarEvents") ?? "{}",
    ) as { events?: unknown[] };
    expect(storedAfter.events).toEqual([]);
  });

  it("filters upcoming events, migrates a legacy array and localizes the UI", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 16, 10, 36));
    const { ctx } = createContext();
    localStorage.setItem(
      "deskweb.app.clock.calendarEvents",
      JSON.stringify([
        {
          id: "past",
          title: "Old event",
          date: "2026-01-01",
          time: "",
          note: "",
        },
        {
          id: "future",
          title: "Future event",
          date: "2027-01-05",
          time: "09:00",
          note: "Later",
        },
      ]),
    );
    const instance = createApp(ctx, "clock");
    const root = instance.root;
    expect(root.querySelectorAll(".clock-event")).toHaveLength(1);
    expect(root.querySelector(".clock-event-open")?.textContent).toContain(
      "Future event",
    );
    changeSettings({ language: "ru" });
    instance.onLanguageChange?.();
    expect(root.querySelector(".clock-events-title")?.textContent).toBe(
      "События",
    );
    expect(
      root.querySelector<HTMLButtonElement>(".clock-event-add")?.textContent,
    ).toBe("Добавить событие");
    expect(
      root.querySelector(".clock-event-open")?.getAttribute("aria-label"),
    ).toContain("Изменить");
  });

  it("builds six-week month grids and shifts across year boundaries", () => {
    const month = buildCalendarMonth(2026, 11, new Date(2026, 11, 22));
    expect(month.label).toBe("December 2026");
    expect(month.days).toHaveLength(42);
    expect(month.days.filter((day) => day.inMonth)).toHaveLength(31);
    expect(month.days.filter((day) => day.today)).toHaveLength(1);
    expect(month.days.find((day) => day.today)?.day).toBe(22);
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 });
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, month: 11 });
  });
});

describe("Recycle Bin service", () => {
  it("moves files into the hidden service folder and restores them", async () => {
    const vfs = new MemoryVfs();
    await vfs.writeFile("C:\\REPORT.TXT", "hello");

    const moved = await moveToRecycle(vfs, "C:\\REPORT.TXT");
    expect(moved.ok).toBe(true);
    expect((await vfs.stat("C:\\REPORT.TXT")).ok).toBe(false);
    expect((await vfs.readFile("C:\\REPORT.TXT")).ok).toBe(false);
    const rootEntries = await vfs.ls("c:\\");
    expect(rootEntries.ok).toBe(true);
    if (rootEntries.ok) {
      expect(
        rootEntries.value.some(
          (entry) => entry.name.toLowerCase() === ".deskweb-recycle",
        ),
      ).toBe(false);
    }
    const items = await loadRecycleItems(vfs);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "REPORT.TXT",
      originalPath: "C:\\REPORT.TXT",
      type: "file",
    });

    const restored = await restoreFromRecycle(vfs, items[0]?.id ?? "");
    expect(restored.ok).toBe(true);
    expect(await vfs.readFile("C:\\REPORT.TXT")).toMatchObject({
      ok: true,
      value: "hello",
    });
    expect(await loadRecycleItems(vfs)).toHaveLength(0);
  });

  it("recycles folders with their contents", async () => {
    const vfs = new MemoryVfs();
    await vfs.mkdir("C:\\FOLDER");
    await vfs.mkdir("C:\\FOLDER\\NESTED");
    await vfs.writeFile("C:\\FOLDER\\A.TXT", "a");
    await vfs.writeFile("C:\\FOLDER\\NESTED\\B.TXT", "b");

    const moved = await moveToRecycle(vfs, "C:\\FOLDER");
    expect(moved.ok).toBe(true);
    expect((await vfs.stat("C:\\FOLDER")).ok).toBe(false);
    const items = await loadRecycleItems(vfs);
    expect(items[0]?.type).toBe("dir");

    const restored = await restoreAllFromRecycle(vfs);
    expect(restored.restored).toHaveLength(1);
    expect(await vfs.readFile("C:\\FOLDER\\A.TXT")).toMatchObject({
      ok: true,
      value: "a",
    });
    expect(await vfs.readFile("C:\\FOLDER\\NESTED\\B.TXT")).toMatchObject({
      ok: true,
      value: "b",
    });
  });

  it("keeps the item in the bin when the destination conflicts or the parent is gone", async () => {
    const vfs = new MemoryVfs();
    await vfs.writeFile("C:\\CONFLICT.TXT", "old");
    await moveToRecycle(vfs, "C:\\CONFLICT.TXT");
    await vfs.writeFile("C:\\CONFLICT.TXT", "new");
    let items = await loadRecycleItems(vfs);
    const conflict = await restoreFromRecycle(vfs, items[0]?.id ?? "");
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) {
      expect(conflict.error.code).toBe("E_ALREADY_EXISTS");
    }
    expect(await loadRecycleItems(vfs)).toHaveLength(1);
    expect(await vfs.readFile("C:\\CONFLICT.TXT")).toMatchObject({
      ok: true,
      value: "new",
    });

    await vfs.mkdir("C:\\GONE");
    await vfs.writeFile("C:\\GONE\\CHILD.TXT", "child");
    await moveToRecycle(vfs, "C:\\GONE\\CHILD.TXT");
    await vfs.rm("C:\\GONE", { recursive: true });
    items = await loadRecycleItems(vfs);
    const child = items.find((item) => item.name === "CHILD.TXT");
    const missingParent = await restoreFromRecycle(vfs, child?.id ?? "");
    expect(missingParent.ok).toBe(false);
    if (!missingParent.ok) {
      expect(missingParent.error.code).toBe("E_NOT_FOUND");
    }
    expect(
      (await loadRecycleItems(vfs)).some((item) => item.name === "CHILD.TXT"),
    ).toBe(true);
  });

  it("empties the bin and persists items through IndexedDB", async () => {
    const vfs = new MemoryVfs();
    await vfs.writeFile("C:\\ONE.TXT", "1");
    await vfs.writeFile("C:\\TWO.TXT", "2");
    await moveToRecycle(vfs, "C:\\ONE.TXT");
    await moveToRecycle(vfs, "C:\\TWO.TXT");
    expect(await loadRecycleItems(vfs)).toHaveLength(2);
    expect((await clearRecycleBin(vfs)).ok).toBe(true);
    expect(await loadRecycleItems(vfs)).toHaveLength(0);
    expect(await vfs.exists(RECYCLE_ROOT_PATH)).toMatchObject({
      ok: true,
      value: false,
    });

    const dbName = `recycle-${Date.now()}-${Math.random()}`;
    const first = await IndexedDbVfs.create({ dbName, debounceMs: 0 });
    await first.writeFile("C:\\PERSIST.TXT", "persisted");
    expect((await moveToRecycle(first, "C:\\PERSIST.TXT")).ok).toBe(true);
    await first.dispose();
    const second = await IndexedDbVfs.create({ dbName, debounceMs: 0 });
    try {
      const items = await loadRecycleItems(second);
      expect(items).toHaveLength(1);
      expect(items[0]?.name).toBe("PERSIST.TXT");
    } finally {
      await second.dispose();
    }
  });
});

describe("File Manager and Recycle Bin UI", () => {
  it("moves File Manager deletions to the bin and restores them from the app", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile("C:\\KEEP.TXT", "keep");
    const fileManager = createApp(ctx, "fm");
    await tick();

    fileManager.root
      .querySelector<HTMLButtonElement>('.fm-entry[data-name="KEEP.TXT"]')
      ?.click();
    fileManager.root.querySelector<HTMLButtonElement>(".fm-delete")?.click();
    fileManager.root
      .querySelector<HTMLButtonElement>(".deskweb-dialog-ok")
      ?.click();
    await tick();
    expect(await vfs.stat("C:\\KEEP.TXT")).toMatchObject({ ok: false });
    expect(await loadRecycleItems(vfs)).toHaveLength(1);
    expect(
      fileManager.root.querySelector<HTMLElement>(".fm-status")?.textContent,
    ).toContain("Recycle Bin");

    const recycle = createApp(ctx, "recycle");
    await tick();
    const row = recycle.root.querySelector<HTMLTableRowElement>(
      '.recycle-row[data-name="KEEP.TXT"]',
    );
    expect(row).not.toBeNull();
    expect(
      recycle.root.querySelector<HTMLElement>(".recycle-original")?.textContent,
    ).toMatch(/keep\.txt/i);
    row?.click();
    recycle.root.querySelector<HTMLButtonElement>(".recycle-restore")?.click();
    await tick();
    expect(await vfs.readFile("C:\\KEEP.TXT")).toMatchObject({
      ok: true,
      value: "keep",
    });
    expect(await loadRecycleItems(vfs)).toHaveLength(0);
    expect(
      recycle.root.querySelector<HTMLElement>(".recycle-empty-message")?.hidden,
    ).toBe(false);
  });

  it("asks for confirmation before empty and then empties the bin", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile("C:\\OLD.TXT", "old");
    await moveToRecycle(vfs, "C:\\OLD.TXT");
    const recycle = createApp(ctx, "recycle");
    await tick();
    recycle.root.querySelector<HTMLButtonElement>(".recycle-empty")?.click();
    const confirm = recycle.root.querySelector<HTMLElement>(".recycle-confirm");
    expect(confirm?.hidden).toBe(false);
    recycle.root
      .querySelector<HTMLButtonElement>(".recycle-empty-confirm")
      ?.click();
    await tick();
    expect(await loadRecycleItems(vfs)).toHaveLength(0);
    expect(confirm?.hidden).toBe(true);
    expect(
      recycle.root.querySelector<HTMLElement>(".recycle-empty-message")?.hidden,
    ).toBe(false);
  });
});

describe("VFS backup and restore", () => {
  it("downloads the exported VFS JSON as deskweb-backup.json", async () => {
    const vfs = new MemoryVfs();
    await vfs.writeFile("C:\\KEEP.TXT", "keep");
    const createObjectURL = vi.fn((_blob: Blob) => "blob:mock");
    const revokeObjectURL = vi.fn();
    const urlStatics = URL as unknown as {
      createObjectURL?: (blob: Blob) => string;
      revokeObjectURL?: (url: string) => void;
    };
    const originalCreate = urlStatics.createObjectURL;
    const originalRevoke = urlStatics.revokeObjectURL;
    urlStatics.createObjectURL = createObjectURL;
    urlStatics.revokeObjectURL = revokeObjectURL;
    let downloadName = "";
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloadName = this.download;
      });
    try {
      const result = await downloadVfsBackup(vfs);
      expect(result.ok).toBe(true);
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(downloadName).toBe("deskweb-backup.json");
      await tick(5);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock");
      const blob = createObjectURL.mock.calls[0]?.[0];
      expect(blob).toBeInstanceOf(Blob);
      const json = await readBackupFile(blob as Blob);
      expect(json).toContain("KEEP.TXT");
      expect(JSON.parse(json)).toMatchObject({
        format: "deskweb.vfs",
        version: 3,
      });
    } finally {
      clickSpy.mockRestore();
      if (originalCreate) {
        urlStatics.createObjectURL = originalCreate;
      } else {
        delete urlStatics.createObjectURL;
      }
      if (originalRevoke) {
        urlStatics.revokeObjectURL = originalRevoke;
      } else {
        delete urlStatics.revokeObjectURL;
      }
    }
  });

  it("replaces the VFS from a backup and rejects invalid JSON", async () => {
    const vfs = new MemoryVfs();
    await vfs.writeFile("C:\\OLD.TXT", "old");
    const exported = await vfs.exportJson();
    expect(exported.ok).toBe(true);
    if (!exported.ok) {
      return;
    }
    await vfs.rm("C:\\OLD.TXT");
    await vfs.writeFile("C:\\NEW.TXT", "new");

    const restored = await restoreVfsFromBackup(vfs, exported.value);
    expect(restored.ok).toBe(true);
    expect(await vfs.readFile("C:\\OLD.TXT")).toMatchObject({
      ok: true,
      value: "old",
    });
    expect((await vfs.stat("C:\\NEW.TXT")).ok).toBe(false);

    const invalid = await restoreVfsFromBackup(vfs, "{not json");
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.message).toContain("Invalid VFS JSON");
    }
  });

  it("exposes backup controls in Settings → Data", async () => {
    const { ctx } = createContext();
    const settings = createApp(ctx, "settings");
    expect(
      settings.root.querySelector(".settings-backup-download"),
    ).not.toBeNull();
    expect(
      settings.root.querySelector(".settings-backup-restore"),
    ).not.toBeNull();
    const input = settings.root.querySelector<HTMLInputElement>(
      ".settings-backup-file",
    );
    expect(input?.type).toBe("file");
    expect(input?.accept).toContain(".json");
    const confirm = settings.root.querySelector<HTMLElement>(
      '.settings-confirm[data-confirm="backup"]',
    );
    expect(confirm?.hidden).toBe(true);
  });
});
