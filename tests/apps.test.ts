import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerApps } from "../src/apps";
import {
  AppRegistryImpl,
  type AppContext,
  type AppInstance,
  type WindowHandle,
} from "../src/kernel/apps";
import { FILE_OPEN_EVENT, kernelBus } from "../src/kernel/bus";
import { createAppServices } from "../src/kernel/services";
import { setLanguage, t } from "../src/i18n";
import { loadSettings } from "../src/settings/store";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";
import { MemoryVfs } from "../src/vfs";
import { DESKWEB_FILE_DRAG_TYPE } from "../src/kernel/file-drag";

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
    ctx: {
      vfs,
      shell,
      apps,
      window: handle,
      ...createAppServices("test", { storage: localStorage }),
    },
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  localStorage.clear();
});

describe("application registration", () => {
  it("registers all twelve singleton applications", () => {
    const apps = new AppRegistryImpl();
    registerApps(apps);
    expect(
      apps
        .list()
        .map((definition) => definition.id)
        .sort(),
    ).toEqual([
      "about",
      "calc",
      "clock",
      "fm",
      "media",
      "notepad",
      "paint",
      "recycle",
      "search",
      "settings",
      "taskmgr",
      "terminal",
    ]);
    expect(
      apps.list().every((definition) => definition.singleton === true),
    ).toBe(true);
  });
});

describe("Terminal app", () => {
  it("hosts a working windowed shell", async () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "terminal");
    const input =
      instance.root.querySelector<HTMLInputElement>(".terminal-input");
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
    const pathInput =
      instance.root.querySelector<HTMLInputElement>(".notepad-path");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const openButton =
      instance.root.querySelector<HTMLButtonElement>(".notepad-open");
    const saveButton =
      instance.root.querySelector<HTMLButtonElement>(".notepad-save");
    const status = instance.root.querySelector<HTMLElement>(".notepad-status");
    if (!pathInput || !editor || !openButton || !saveButton) {
      throw new Error("Notepad controls missing");
    }

    pathInput.value = "C:\\DESKWEB\\DOCS\\README.TXT";
    openButton.click();
    await tick();
    instance.root
      .querySelector<HTMLButtonElement>(".notepad-dialog-ok")
      ?.click();
    await tick();
    expect(editor.value).toBe("Welcome to DeskWeb 0.13.0 «Beige»");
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
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor")
        ?.value,
    ).toBe("opened by argument");
    expect(
      instance.root.querySelector<HTMLInputElement>(".notepad-path")?.value,
    ).toBe("C:\\opened.txt");
  });

  it("opens New documents in tabs and keeps per-tab dirty state", async () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const pathInput =
      instance.root.querySelector<HTMLInputElement>(".notepad-path");
    const newButton =
      instance.root.querySelector<HTMLButtonElement>(".notepad-new");
    if (!editor || !pathInput || !newButton) {
      throw new Error("Notepad New controls missing");
    }
    editor.value = "unsaved one";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    expect(instance.root.dataset.dirty).toBe("true");

    newButton.click();
    expect(editor.value).toBe("");
    expect(pathInput.value).toBe("C:\\UNTITLED.TXT");
    expect(instance.root.querySelectorAll(".notepad-tab")).toHaveLength(2);
    expect(instance.root.dataset.dirty).toBe("false");

    editor.value = "second tab text";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    expect(instance.root.dataset.dirty).toBe("true");

    const firstTab = instance.root.querySelector<HTMLElement>(
      '.notepad-tab[data-tab-id="tab-1"]',
    );
    firstTab?.click();
    expect(editor.value).toBe("unsaved one");
    expect(pathInput.value).toBe("C:\\DESKWEB\\DOCS\\README.TXT");
    expect(instance.root.dataset.dirty).toBe("true");
    expect(
      instance.root.querySelectorAll(".notepad-tab.is-dirty"),
    ).toHaveLength(2);
  });

  it("keeps undo and redo history per tab", async () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const newButton =
      instance.root.querySelector<HTMLButtonElement>(".notepad-new");
    if (!editor || !newButton) {
      throw new Error("Notepad controls missing");
    }
    const type = (value: string): void => {
      editor.value = value;
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const press = (key: string, extra = {}): void => {
      editor.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
          ...extra,
        }),
      );
    };

    type("alpha");
    type("alpha beta");
    newButton.click();
    type("other");
    press("z");
    expect(editor.value).toBe("");
    press("y");
    expect(editor.value).toBe("other");

    instance.root
      .querySelector<HTMLElement>('.notepad-tab[data-tab-id="tab-1"]')
      ?.click();
    expect(editor.value).toBe("alpha beta");
    press("z");
    expect(editor.value).toBe("alpha");
    press("z");
    expect(editor.value).toBe("");
    press("y");
    expect(editor.value).toBe("alpha");

    // Switching away and back keeps the second tab's own redo stack.
    instance.root
      .querySelector<HTMLElement>('.notepad-tab[data-tab-id="tab-2"]')
      ?.click();
    expect(editor.value).toBe("other");
  });

  it("opens another file in a tab without discarding the modified one", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile("C:\\first.txt", "first document");
    await vfs.writeFile("C:\\second.txt", "second document");
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const pathInput =
      instance.root.querySelector<HTMLInputElement>(".notepad-path");
    const openButton =
      instance.root.querySelector<HTMLButtonElement>(".notepad-open");
    if (!editor || !pathInput || !openButton) {
      throw new Error("Notepad Open controls missing");
    }
    const clickDialog = async (selector: string): Promise<void> => {
      await tick();
      instance.root.querySelector<HTMLButtonElement>(selector)?.click();
      await tick();
    };

    pathInput.value = "C:\\first.txt";
    openButton.click();
    await clickDialog(".notepad-dialog-ok");
    expect(editor.value).toBe("first document");

    editor.value = "unsaved edit";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    pathInput.value = "C:\\second.txt";
    openButton.click();
    await clickDialog(".notepad-dialog-ok");
    expect(instance.root.querySelector(".notepad-dialog-overlay")).toBeNull();
    expect(editor.value).toBe("second document");
    expect(instance.root.querySelectorAll(".notepad-tab")).toHaveLength(2);
    expect(instance.root.dataset.dirty).toBe("false");

    instance.root
      .querySelector<HTMLElement>('.notepad-tab[data-tab-id="tab-1"]')
      ?.click();
    expect(editor.value).toBe("unsaved edit");
    expect(instance.root.dataset.dirty).toBe("true");
  });

  it("confirms before closing a dirty tab and keeps clean tabs instant", async () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const newButton =
      instance.root.querySelector<HTMLButtonElement>(".notepad-new");
    if (!editor || !newButton) {
      throw new Error("Notepad controls missing");
    }
    editor.value = "keep me";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    newButton.click();
    // Close the clean second tab immediately.
    instance.root
      .querySelector<HTMLButtonElement>(
        '.notepad-tab[data-tab-id="tab-2"] .notepad-tab-close',
      )
      ?.click();
    expect(instance.root.querySelectorAll(".notepad-tab")).toHaveLength(1);
    expect(editor.value).toBe("keep me");

    // Closing the dirty last tab asks first.
    instance.root
      .querySelector<HTMLButtonElement>(
        '.notepad-tab[data-tab-id="tab-1"] .notepad-tab-close',
      )
      ?.click();
    await tick();
    const overlay = instance.root.querySelector<HTMLElement>(
      ".notepad-dialog-overlay",
    );
    expect(overlay?.hidden).toBe(false);
    expect(
      instance.root.querySelector(".notepad-dialog-message")?.textContent,
    ).toContain("README.TXT");
    instance.root
      .querySelector<HTMLButtonElement>(".notepad-dialog-cancel")
      ?.click();
    await tick();
    expect(editor.value).toBe("keep me");
    expect(instance.root.querySelectorAll(".notepad-tab")).toHaveLength(1);

    instance.root
      .querySelector<HTMLButtonElement>(
        '.notepad-tab[data-tab-id="tab-1"] .notepad-tab-close',
      )
      ?.click();
    await tick();
    instance.root
      .querySelector<HTMLButtonElement>(".notepad-dialog-ok")
      ?.click();
    await tick();
    expect(editor.value).toBe("");
    expect(instance.root.dataset.dirty).toBe("false");
    expect(instance.root.querySelectorAll(".notepad-tab")).toHaveLength(1);
  });

  it("reflects the active tab in the window title", async () => {
    const { ctx, vfs } = createContext();
    const titles: string[] = [];
    ctx.window = {
      ...ctx.window,
      setTitle: (title: string) => {
        titles.push(title);
      },
    };
    await vfs.writeFile("C:\\NOTES.TXT", "hello");
    const instance = createInstance(ctx, "notepad");
    expect(titles[titles.length - 1]).toBe("Notepad");
    instance.onArgs?.("C:\\NOTES.TXT");
    await tick();
    expect(titles[titles.length - 1]).toBe("NOTES.TXT - Notepad");
    instance.root.querySelector<HTMLButtonElement>(".notepad-new")?.click();
    expect(titles[titles.length - 1]).toBe("UNTITLED.TXT - Notepad");
    instance.root
      .querySelector<HTMLElement>('.notepad-tab[data-tab-id="tab-1"]')
      ?.click();
    expect(titles[titles.length - 1]).toBe("NOTES.TXT - Notepad");
  });

  it("previews Markdown without rewriting the source", async () => {
    const { ctx, vfs } = createContext();
    const source = "# Hello\n\n**bold** <script>alert(1)</script>";
    await vfs.writeFile("C:\\NOTES.MD", source);
    const instance = createInstance(ctx, "notepad");
    instance.onArgs?.("C:\\NOTES.MD");
    await tick();
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const editorArea = instance.root.querySelector<HTMLElement>(
      ".notepad-editor-area",
    );
    const preview =
      instance.root.querySelector<HTMLElement>(".notepad-preview");
    const sourceButton = instance.root.querySelector<HTMLButtonElement>(
      ".notepad-view-source",
    );
    const previewButton = instance.root.querySelector<HTMLButtonElement>(
      ".notepad-view-preview",
    );
    if (!editor || !editorArea || !preview || !sourceButton || !previewButton) {
      throw new Error("Notepad Markdown controls missing");
    }
    expect(sourceButton.hidden).toBe(false);
    expect(previewButton.hidden).toBe(false);
    expect(preview.hidden).toBe(true);

    previewButton.click();
    expect(preview.hidden).toBe(false);
    expect(editorArea.hidden).toBe(true);
    expect(preview.querySelector("h1")?.textContent).toBe("Hello");
    expect(preview.querySelector("strong")?.textContent).toBe("bold");
    expect(preview.querySelector("script")).toBeNull();
    expect(preview.textContent).toContain("<script>alert(1)</script>");

    sourceButton.click();
    expect(preview.hidden).toBe(true);
    expect(editorArea.hidden).toBe(false);
    expect(editor.value).toBe(source);
  });

  it("hides the Markdown toggle for plain text documents", () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "notepad");
    expect(
      instance.root.querySelector<HTMLButtonElement>(".notepad-view-preview")
        ?.hidden,
    ).toBe(true);
  });

  it("searches files by scope, skips binaries and opens a match at its line", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile(
      "C:\\DESKWEB\\DOCS\\FOUND.TXT",
      "first line\nneedle in this folder\nlast line",
    );
    await vfs.writeFile("C:\\OTHER.TXT", "needle elsewhere");
    await vfs.writeFile("C:\\BINARY.DAT", "needle\u0000with nul");
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const fifButton = instance.root.querySelector<HTMLButtonElement>(
      ".notepad-find-in-files",
    );
    if (!editor || !fifButton) {
      throw new Error("Notepad Find in Files controls missing");
    }
    fifButton.click();
    const panel = instance.root.querySelector<HTMLElement>(".notepad-fif");
    const query =
      instance.root.querySelector<HTMLInputElement>(".notepad-fif-query");
    const scope =
      instance.root.querySelector<HTMLSelectElement>(".notepad-fif-scope");
    const searchButton = instance.root.querySelector<HTMLButtonElement>(
      ".notepad-fif-search",
    );
    const status = instance.root.querySelector<HTMLElement>(
      ".notepad-fif-status",
    );
    if (!panel || !query || !scope || !searchButton || !status) {
      throw new Error("Notepad Find in Files panel missing");
    }
    expect(panel.hidden).toBe(false);
    query.value = "needle";
    searchButton.click();
    await tick();
    let results = instance.root.querySelectorAll<HTMLButtonElement>(
      ".notepad-fif-result",
    );
    expect(results).toHaveLength(1);
    expect(results[0].textContent).toContain(
      "FOUND.TXT:2: needle in this folder",
    );
    expect(status.textContent).toContain("Found 1");

    scope.value = "root";
    searchButton.click();
    await tick();
    results = instance.root.querySelectorAll<HTMLButtonElement>(
      ".notepad-fif-result",
    );
    const texts = Array.from(results, (button) => button.textContent ?? "");
    expect(
      texts.some((text) => text.includes("OTHER.TXT:1: needle elsewhere")),
    ).toBe(true);
    expect(texts.some((text) => text.includes("BINARY.DAT"))).toBe(false);

    const other = Array.from(results).find(
      (button) => button.dataset.path?.toLowerCase() === "c:\\other.txt",
    );
    other?.click();
    await tick();
    expect(editor.value).toBe("needle elsewhere");
    expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toBe(
      "needle elsewhere",
    );
    expect(
      instance.root.querySelector<HTMLElement>(".notepad-status")?.textContent,
    ).toContain("line 1");
  });

  it("caps Find in Files results and can be cancelled", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile(
      "C:\\MANY.TXT",
      Array.from({ length: 205 }, (_, index) => `needle ${index + 1}`).join(
        "\n",
      ),
    );
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    if (!editor) {
      throw new Error("Notepad editor missing");
    }
    instance.root
      .querySelector<HTMLButtonElement>(".notepad-find-in-files")
      ?.click();
    const query =
      instance.root.querySelector<HTMLInputElement>(".notepad-fif-query");
    const scope =
      instance.root.querySelector<HTMLSelectElement>(".notepad-fif-scope");
    const searchButton = instance.root.querySelector<HTMLButtonElement>(
      ".notepad-fif-search",
    );
    const cancelButton = instance.root.querySelector<HTMLButtonElement>(
      ".notepad-fif-cancel",
    );
    const status = instance.root.querySelector<HTMLElement>(
      ".notepad-fif-status",
    );
    if (!query || !scope || !searchButton || !cancelButton || !status) {
      throw new Error("Notepad Find in Files controls missing");
    }
    query.value = "needle";
    scope.value = "root";
    searchButton.click();
    await tick();
    expect(instance.root.querySelectorAll(".notepad-fif-result")).toHaveLength(
      200,
    );
    expect(status.textContent).toContain("Showing first 200");

    // Cancelling while a search is pending leaves the previous results alone
    // and reports the cancellation.
    query.value = "needle";
    searchButton.click();
    cancelButton.click();
    await tick();
    expect(status.textContent).toContain("Search cancelled");
  });

  it("reports an empty Find in Files query", async () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "notepad");
    instance.root
      .querySelector<HTMLButtonElement>(".notepad-find-in-files")
      ?.click();
    const query =
      instance.root.querySelector<HTMLInputElement>(".notepad-fif-query");
    instance.root
      .querySelector<HTMLButtonElement>(".notepad-fif-search")
      ?.click();
    expect(
      instance.root.querySelector<HTMLElement>(".notepad-fif-status")
        ?.textContent,
    ).toContain("Search text is empty");
    expect(query).not.toBeNull();
  });

  it("saves a document to a new path through the Save As dialog", async () => {
    const { ctx, vfs } = createContext();
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const saveAs =
      instance.root.querySelector<HTMLButtonElement>(".notepad-save-as");
    if (!editor || !saveAs) {
      throw new Error("Notepad Save As controls missing");
    }
    editor.value = "saved as body";
    editor.dispatchEvent(new Event("input", { bubbles: true }));

    saveAs.click();
    await tick();
    const overlay = instance.root.querySelector<HTMLElement>(
      ".notepad-dialog-overlay",
    );
    const dialogInput = instance.root.querySelector<HTMLInputElement>(
      ".notepad-dialog-input",
    );
    const dialogOk =
      instance.root.querySelector<HTMLButtonElement>(".notepad-dialog-ok");
    const dialogError = instance.root.querySelector<HTMLElement>(
      ".notepad-dialog-error",
    );
    if (!overlay || !dialogInput || !dialogOk) {
      throw new Error("Notepad Save As dialog missing");
    }
    expect(overlay.hidden).toBe(false);
    dialogInput.value = "";
    dialogOk.click();
    await tick();
    expect(dialogError?.textContent).toContain("Enter a file path");
    expect(overlay.hidden).toBe(false);

    dialogInput.value = "C:\\saved-as.txt";
    dialogOk.click();
    await tick();
    expect(await vfs.readFile("C:\\saved-as.txt")).toEqual({
      ok: true,
      value: "saved as body",
    });
    expect(instance.root.querySelector(".notepad-dialog-overlay")).toBeNull();
    expect(
      instance.root.querySelector<HTMLInputElement>(".notepad-path")?.value,
    ).toBe("C:\\saved-as.txt");
    expect(
      instance.root.querySelector(".notepad-dirty")?.hasAttribute("hidden"),
    ).toBe(true);
    expect(
      instance.root.querySelector<HTMLElement>(".notepad-status")?.textContent,
    ).toContain("Saved");
  });

  it("marks the buffer as modified and clears the marker after saving", async () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const pathInput =
      instance.root.querySelector<HTMLInputElement>(".notepad-path");
    const saveButton =
      instance.root.querySelector<HTMLButtonElement>(".notepad-save");
    const dirtyBadge =
      instance.root.querySelector<HTMLElement>(".notepad-dirty");
    if (!editor || !pathInput || !saveButton || !dirtyBadge) {
      throw new Error("Notepad dirty-state controls missing");
    }
    expect(dirtyBadge.hidden).toBe(true);
    editor.value = "changed";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    expect(dirtyBadge.hidden).toBe(false);
    expect(instance.root.dataset.dirty).toBe("true");

    pathInput.value = "C:\\dirty.txt";
    saveButton.click();
    await tick();
    expect(dirtyBadge.hidden).toBe(true);
    expect(instance.root.dataset.dirty).toBe("false");
  });

  it("finds and replaces text, including Replace All", () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const findToggle = instance.root.querySelector<HTMLButtonElement>(
      ".notepad-find-toggle",
    );
    const findInput = instance.root.querySelector<HTMLInputElement>(
      ".notepad-find-input",
    );
    const replaceInput = instance.root.querySelector<HTMLInputElement>(
      ".notepad-replace-input",
    );
    const findNext =
      instance.root.querySelector<HTMLButtonElement>(".notepad-find-next");
    const replaceOne = instance.root.querySelector<HTMLButtonElement>(
      ".notepad-replace-one",
    );
    const replaceAll = instance.root.querySelector<HTMLButtonElement>(
      ".notepad-replace-all",
    );
    const status = instance.root.querySelector<HTMLElement>(".notepad-status");
    if (
      !editor ||
      !findToggle ||
      !findInput ||
      !replaceInput ||
      !findNext ||
      !replaceOne ||
      !replaceAll ||
      !status
    ) {
      throw new Error("Notepad search controls missing");
    }
    editor.value = "alpha beta alpha";
    editor.dispatchEvent(new Event("input", { bubbles: true }));

    findToggle.click();
    expect(
      instance.root.querySelector<HTMLElement>(".notepad-search")?.hidden,
    ).toBe(false);
    findInput.value = "alpha";
    findNext.click();
    expect(editor.selectionStart).toBe(0);
    expect(editor.selectionEnd).toBe(5);
    findNext.click();
    expect(editor.selectionStart).toBe(11);

    replaceInput.value = "gamma";
    replaceOne.click();
    expect(editor.value).toBe("alpha beta gamma");
    replaceAll.click();
    expect(editor.value).toBe("gamma beta gamma");
    expect(status.textContent).toContain("Replaced 1 occurrence");

    findInput.value = "";
    findNext.click();
    expect(status.textContent).toContain("Search text is empty");
    findInput.value = "missing";
    findNext.click();
    expect(status.textContent).toContain("Not found");
  });

  it("toggles word wrap and keeps line numbers in sync with edits", () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const wrap = instance.root.querySelector<HTMLInputElement>(".notepad-wrap");
    const gutter = instance.root.querySelector<HTMLElement>(".notepad-lines");
    const status = instance.root.querySelector<HTMLElement>(".notepad-status");
    if (!editor || !wrap || !gutter || !status) {
      throw new Error("Notepad wrap controls missing");
    }
    expect(wrap.checked).toBe(true);
    expect(editor.wrap).toBe("soft");

    wrap.checked = false;
    wrap.dispatchEvent(new Event("change", { bubbles: true }));
    expect(editor.wrap).toBe("off");
    expect(status.textContent).toContain("Word wrap off");

    editor.value = "one\ntwo\nthree";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    expect(gutter.dataset.lines).toBe("3");
    expect(gutter.dataset.rows).toBe("3");
    expect(gutter.textContent).toContain("1");
    expect(gutter.textContent).toContain("3");
    editor.value = "one\ntwo\nthree\nfour";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    expect(gutter.dataset.lines).toBe("4");

    wrap.checked = true;
    wrap.dispatchEvent(new Event("change", { bubbles: true }));
    expect(editor.wrap).toBe("soft");
    expect(status.textContent).toContain("Word wrap on");
  });

  it("persists recent files and reports missing entries", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile("C:\\opened.txt", "recent");
    const first = createInstance(ctx, "notepad");
    first.onArgs?.({ path: "C:\\opened.txt" });
    await tick();

    const stored: unknown = JSON.parse(
      localStorage.getItem("deskweb.notepad.recent") ?? "[]",
    );
    expect(Array.isArray(stored)).toBe(true);
    if (Array.isArray(stored)) {
      expect(stored).toContain("c:\\opened.txt");
    }

    const second = createInstance(ctx, "notepad");
    const values = Array.from(
      second.root.querySelectorAll<HTMLOptionElement>(".notepad-recent option"),
    ).map((option) => option.value);
    expect(values).toContain("c:\\opened.txt");

    localStorage.setItem(
      "deskweb.notepad.recent",
      JSON.stringify(["c:\\missing.txt"]),
    );
    const third = createInstance(ctx, "notepad");
    const select =
      third.root.querySelector<HTMLSelectElement>(".notepad-recent");
    const editor =
      third.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const status = third.root.querySelector<HTMLElement>(".notepad-status");
    if (!select || !editor || !status) {
      throw new Error("Notepad recent controls missing");
    }
    select.value = "c:\\missing.txt";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
    expect(status.textContent).toContain("File not found");
    expect(editor.value).toBe("");
  });

  it("caps recent files at eight entries", async () => {
    const { ctx, vfs } = createContext();
    for (let index = 0; index < 10; index += 1) {
      await vfs.writeFile(`C:\\recent${index}.txt`, String(index));
    }
    const instance = createInstance(ctx, "notepad");
    for (let index = 0; index < 10; index += 1) {
      instance.onArgs?.({ path: `C:\\recent${index}.txt` });
      await tick();
    }
    const stored: unknown = JSON.parse(
      localStorage.getItem("deskweb.notepad.recent") ?? "[]",
    );
    expect(Array.isArray(stored) ? stored.length : -1).toBe(8);
  });

  it("handles Ctrl+S, Ctrl+N, Ctrl+F and Ctrl+O shortcuts inside the window", async () => {
    const { ctx, vfs } = createContext();
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const pathInput =
      instance.root.querySelector<HTMLInputElement>(".notepad-path");
    const findInput = instance.root.querySelector<HTMLInputElement>(
      ".notepad-find-input",
    );
    if (!editor || !pathInput || !findInput) {
      throw new Error("Notepad shortcut controls missing");
    }
    const press = (target: HTMLElement, key: string, extra = {}): void => {
      target.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
          ...extra,
        }),
      );
    };

    editor.value = "hotkey body";
    pathInput.value = "C:\\hotkey.txt";
    press(editor, "s");
    await tick();
    expect(await vfs.readFile("C:\\hotkey.txt")).toEqual({
      ok: true,
      value: "hotkey body",
    });

    press(editor, "f");
    expect(
      instance.root.querySelector<HTMLElement>(".notepad-search")?.hidden,
    ).toBe(false);
    expect(document.activeElement).toBe(findInput);

    press(findInput, "n");
    expect(editor.value).toBe("");
    expect(pathInput.value).toBe("C:\\UNTITLED.TXT");
    press(editor, "o");
    expect(
      instance.root.querySelector<HTMLElement>(".notepad-dialog-overlay"),
    ).not.toBeNull();

    const outside = document.createElement("div");
    document.body.append(outside);
    editor.value = "keep me";
    press(outside, "n");
    expect(editor.value).toBe("keep me");
    outside.remove();
  });
});

describe("file drag and drop", () => {
  function fileTransfer(path: string): {
    types: string[];
    getData(type: string): string;
    setData(type: string, value: string): void;
    dropEffect?: string;
    effectAllowed?: string;
  } {
    const data = new Map<string, string>([
      [DESKWEB_FILE_DRAG_TYPE, path],
      ["text/plain", path],
    ]);
    return {
      types: [DESKWEB_FILE_DRAG_TYPE],
      getData: (type) => data.get(type) ?? "",
      setData: (type, value) => {
        data.set(type, value);
      },
    };
  }

  function dragEvent(
    type: "dragover" | "drop",
    path: string,
  ): Event & { dataTransfer: ReturnType<typeof fileTransfer> } {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", {
      value: fileTransfer(path),
    });
    return event as Event & { dataTransfer: ReturnType<typeof fileTransfer> };
  }

  it("opens a file dropped from File Manager in Notepad", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile("C:\\DROP.TXT", "dropped text");
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    if (!editor) {
      throw new Error("Notepad editor missing");
    }
    instance.root.dispatchEvent(dragEvent("dragover", "C:\\DROP.TXT"));
    const drop = dragEvent("drop", "C:\\DROP.TXT");
    instance.root.dispatchEvent(drop);
    await tick();
    expect(drop.defaultPrevented).toBe(true);
    expect(editor.value).toBe("dropped text");
  });

  it("opens a dropped file in Paint and rejects non-PNG content", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile("C:\\BROKEN.PNG", "not an image");
    const instance = createInstance(ctx, "paint");
    const status = instance.root.querySelector<HTMLElement>(".paint-status");
    instance.root.dispatchEvent(dragEvent("drop", "C:\\BROKEN.PNG"));
    await tick();
    expect(status?.textContent).toContain("Invalid image");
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
    const nameInput =
      instance.root.querySelector<HTMLInputElement>(".fm-name-input");
    const mkdirButton =
      instance.root.querySelector<HTMLButtonElement>(".fm-mkdir");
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
    instance.root
      .querySelector<HTMLButtonElement>(".deskweb-dialog-ok")
      ?.click();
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
        .querySelector<HTMLButtonElement>('.fm-entry[data-name="AUTOEXEC.BAT"]')
        ?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      expect(received).toEqual([{ path: "c:\\autoexec.bat" }]);
    } finally {
      off();
    }
  });

  it("opens a file with a chosen app and remembers the association", async () => {
    const { ctx } = createContext();
    await ctx.vfs.writeBinary("C:\\PIC.PNG", TEST_PNG_BYTES, {
      mime: "image/png",
    });
    const received: unknown[] = [];
    const off = kernelBus.on(FILE_OPEN_EVENT, (payload) => {
      received.push(payload);
    });
    try {
      const instance = createInstance(ctx, "fm");
      await tick();
      const row = instance.root.querySelector<HTMLButtonElement>(
        '.fm-entry[data-name="PIC.PNG"]',
      );
      row?.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: 5,
          clientY: 5,
        }),
      );
      const menu = instance.root.querySelector<HTMLElement>(".fm-menu");
      Array.from(
        menu?.querySelectorAll<HTMLButtonElement>(".fm-menu-item") ?? [],
      )
        .find((item) => item.textContent === "Open With...")
        ?.click();
      await tick();
      expect(
        instance.root.querySelector<HTMLElement>(".fm-dialog-overlay")?.hidden,
      ).toBe(false);
      const select =
        instance.root.querySelector<HTMLSelectElement>(".fm-dialog-app");
      const remember = instance.root.querySelector<HTMLInputElement>(
        ".fm-dialog-remember-check",
      );
      if (!select || !remember) {
        throw new Error("Open With controls missing");
      }
      select.value = "notepad";
      remember.checked = true;
      instance.root.querySelector<HTMLButtonElement>(".fm-dialog-ok")?.click();
      await tick();
      expect(received).toEqual([{ path: "c:\\pic.png", appId: "notepad" }]);
      expect(loadSettings().fileAssociations["png"]).toBe("notepad");
    } finally {
      off();
    }
  });

  it("imports a host file into the current folder without overwriting", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile("C:\\notes.txt", "existing");
    const instance = createInstance(ctx, "fm");
    await tick();

    const input =
      instance.root.querySelector<HTMLInputElement>(".fm-import-input");
    if (!input) {
      throw new Error("File Manager import input missing");
    }
    const file = new File(["new content"], "notes.txt", {
      type: "text/plain",
    });
    Object.defineProperty(file, "text", {
      configurable: true,
      value: () => Promise.resolve("new content"),
    });
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [file],
    });
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();

    expect(await vfs.readFile("C:\\notes.txt")).toEqual({
      ok: true,
      value: "existing",
    });
    expect(await vfs.readFile("C:\\notes-1.txt")).toEqual({
      ok: true,
      value: "new content",
    });
    expect(
      instance.root.querySelector<HTMLElement>(".fm-status")?.textContent,
    ).toBe("Imported 1 file(s)");
    expect(
      instance.root.querySelector('.fm-entry[data-name="notes-1.txt"]'),
    ).not.toBeNull();
  });

  it("navigates from the address bar and breadcrumbs", async () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "fm");
    await tick();

    const address =
      instance.root.querySelector<HTMLInputElement>(".fm-address");
    if (!address) {
      throw new Error("File Manager address bar missing");
    }
    address.value = "C:\\DESKWEB\\DOCS";
    address.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();
    expect(
      instance.root.querySelector<HTMLElement>(".fm-path")?.textContent,
    ).toBe("C:\\DESKWEB\\DOCS");
    expect(
      Array.from(
        instance.root.querySelectorAll<HTMLButtonElement>(".fm-crumb"),
      ).map((crumb) => crumb.textContent),
    ).toEqual(["C:", "DESKWEB", "DOCS"]);

    instance.root.querySelector<HTMLButtonElement>(".fm-crumb")?.click();
    await tick();
    expect(
      instance.root.querySelector<HTMLElement>(".fm-path")?.textContent,
    ).toBe("C:\\");
  });

  it("creates an empty file and renames it with F2", async () => {
    const { ctx, vfs } = createContext();
    const instance = createInstance(ctx, "fm");
    await tick();

    const nameInput =
      instance.root.querySelector<HTMLInputElement>(".fm-name-input");
    const newFileButton =
      instance.root.querySelector<HTMLButtonElement>(".fm-new-file");
    const status = instance.root.querySelector<HTMLElement>(".fm-status");
    if (!nameInput || !newFileButton) {
      throw new Error("File Manager controls missing");
    }

    nameInput.value = "NOTES.TXT";
    newFileButton.click();
    await tick();
    expect(await vfs.readFile("C:\\NOTES.TXT")).toEqual({
      ok: true,
      value: "",
    });
    expect(
      instance.root.querySelector('.fm-entry[data-name="NOTES.TXT"]'),
    ).not.toBeNull();
    expect(status?.textContent).toContain("Created");

    nameInput.value = "NOTES.TXT";
    newFileButton.click();
    await tick();
    expect(status?.textContent).toContain("already exists");

    nameInput.value = "";
    newFileButton.click();
    expect(status?.textContent).toBe("Enter a file name");

    const row = instance.root.querySelector<HTMLButtonElement>(
      '.fm-entry[data-name="NOTES.TXT"]',
    );
    row?.click();
    row?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "F2",
        bubbles: true,
        cancelable: true,
      }),
    );
    const dialogOverlay =
      instance.root.querySelector<HTMLElement>(".fm-dialog-overlay");
    const dialogInput =
      instance.root.querySelector<HTMLInputElement>(".fm-dialog-input");
    if (!dialogOverlay || !dialogInput) {
      throw new Error("Rename dialog missing");
    }
    expect(dialogOverlay.hidden).toBe(false);
    expect(dialogInput.value).toBe("NOTES.TXT");

    dialogInput.value = "";
    instance.root.querySelector<HTMLButtonElement>(".fm-dialog-ok")?.click();
    await tick();
    expect(dialogOverlay.hidden).toBe(false);
    expect(status?.textContent).toBe("Enter a new name");

    dialogInput.value = "BAD\\NAME";
    instance.root.querySelector<HTMLButtonElement>(".fm-dialog-ok")?.click();
    await tick();
    expect(dialogOverlay.hidden).toBe(false);
    expect(status?.textContent).toContain("Invalid name");

    dialogInput.value = "RENAMED.TXT";
    instance.root.querySelector<HTMLButtonElement>(".fm-dialog-ok")?.click();
    await tick();
    expect(dialogOverlay.hidden).toBe(true);
    expect(
      instance.root.querySelector('.fm-entry[data-name="NOTES.TXT"]'),
    ).toBeNull();
    expect(
      instance.root.querySelector('.fm-entry[data-name="RENAMED.TXT"]'),
    ).not.toBeNull();
    expect(await vfs.readFile("C:\\RENAMED.TXT")).toEqual({
      ok: true,
      value: "",
    });
    expect(status?.textContent).toContain("Renamed");
  });

  it("copies, cuts and pastes files between folders", async () => {
    const { ctx, vfs } = createContext();
    await vfs.mkdir("C:\\ONE");
    await vfs.mkdir("C:\\TWO");
    await vfs.writeFile("C:\\ONE\\SAMPLE.TXT", "sample");
    await vfs.writeFile("C:\\TWO\\MOVE.TXT", "move");
    const instance = createInstance(ctx, "fm");
    await tick();

    const status = instance.root.querySelector<HTMLElement>(".fm-status");
    const openFolder = async (name: string): Promise<void> => {
      instance.root
        .querySelector<HTMLButtonElement>(`.fm-entry[data-name="${name}"]`)
        ?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      await tick();
    };

    await openFolder("ONE");
    instance.root
      .querySelector<HTMLButtonElement>('.fm-entry[data-name="SAMPLE.TXT"]')
      ?.click();
    instance.root.querySelector<HTMLButtonElement>(".fm-copy")?.click();
    expect(status?.textContent).toContain("Copied SAMPLE.TXT");

    instance.root.querySelector<HTMLButtonElement>(".fm-up")?.click();
    await tick();
    await openFolder("TWO");
    instance.root.querySelector<HTMLButtonElement>(".fm-paste")?.click();
    await tick();
    expect(await vfs.readFile("C:\\TWO\\SAMPLE.TXT")).toEqual({
      ok: true,
      value: "sample",
    });
    expect(status?.textContent).toContain("Copied SAMPLE.TXT");

    instance.root
      .querySelector<HTMLButtonElement>('.fm-entry[data-name="MOVE.TXT"]')
      ?.click();
    instance.root.querySelector<HTMLButtonElement>(".fm-cut")?.click();
    expect(status?.textContent).toContain("Cut MOVE.TXT");

    instance.root.querySelector<HTMLButtonElement>(".fm-up")?.click();
    await tick();
    await openFolder("ONE");
    instance.root.querySelector<HTMLButtonElement>(".fm-paste")?.click();
    await tick();
    expect(await vfs.readFile("C:\\ONE\\MOVE.TXT")).toEqual({
      ok: true,
      value: "move",
    });
    expect(await vfs.stat("C:\\TWO\\MOVE.TXT")).toMatchObject({
      ok: false,
    });
    expect(status?.textContent).toContain("Moved MOVE.TXT");
  });

  it("asks for confirmation before deleting and cancels on Escape", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile("C:\\KEEP.TXT", "keep");
    const instance = createInstance(ctx, "fm");
    await tick();

    const row = instance.root.querySelector<HTMLButtonElement>(
      '.fm-entry[data-name="KEEP.TXT"]',
    );
    const status = instance.root.querySelector<HTMLElement>(".fm-status");
    row?.click();
    instance.root.querySelector<HTMLButtonElement>(".fm-delete")?.click();
    const dialogBox =
      instance.root.querySelector<HTMLElement>(".deskweb-dialog");
    const dialogOverlay = instance.root.querySelector<HTMLElement>(
      ".deskweb-dialog-overlay",
    );
    if (!dialogBox || !dialogOverlay) {
      throw new Error("Delete dialog missing");
    }
    expect(dialogOverlay.hidden).toBe(false);
    expect(
      instance.root.querySelector<HTMLElement>(".deskweb-dialog-message")
        ?.textContent,
    ).toContain("KEEP.TXT");

    dialogBox.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();
    expect(instance.root.querySelector(".deskweb-dialog-overlay")).toBeNull();
    expect(status?.textContent).toBe("Delete cancelled");
    expect(await vfs.stat("C:\\KEEP.TXT")).toMatchObject({ ok: true });
    expect(
      instance.root.querySelector('.fm-entry[data-name="KEEP.TXT"]'),
    ).not.toBeNull();

    instance.root.querySelector<HTMLButtonElement>(".fm-delete")?.click();
    instance.root
      .querySelector<HTMLButtonElement>(".deskweb-dialog-ok")
      ?.click();
    await tick();
    expect(await vfs.stat("C:\\KEEP.TXT")).toMatchObject({ ok: false });
    expect(
      instance.root.querySelector('.fm-entry[data-name="KEEP.TXT"]'),
    ).toBeNull();
  });

  it("previews PNG files as images and reports invalid images", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeBinary("C:\\PIC.PNG", TEST_PNG_BYTES, {
      mime: "image/png",
    });
    await vfs.writeBinary("C:\\PIC.JPG", TEST_JPEG_BYTES, {
      mime: "image/jpeg",
    });
    await vfs.writeFile("C:\\BROKEN.PNG", "not an image");
    const createObjectURL = vi.fn(() => "blob:test-pic");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    const instance = createInstance(ctx, "fm");
    await tick();

    instance.root
      .querySelector<HTMLButtonElement>('.fm-entry[data-name="PIC.PNG"]')
      ?.click();
    await tick();
    const image = instance.root.querySelector<HTMLImageElement>(
      ".fm-preview img.fm-preview-image",
    );
    expect(image?.getAttribute("src")).toBe("blob:test-pic");
    expect(
      instance.root.querySelector<HTMLElement>(".fm-preview")?.textContent,
    ).not.toContain("base64");

    instance.root
      .querySelector<HTMLButtonElement>('.fm-entry[data-name="PIC.JPG"]')
      ?.click();
    await tick();
    expect(
      instance.root
        .querySelector<HTMLImageElement>(".fm-preview img.fm-preview-image")
        ?.getAttribute("src"),
    ).toBe("blob:test-pic");

    instance.root
      .querySelector<HTMLButtonElement>('.fm-entry[data-name="BROKEN.PNG"]')
      ?.click();
    await tick();
    const preview = instance.root.querySelector<HTMLElement>(".fm-preview");
    expect(preview?.textContent).toBe("Invalid image");
    expect(preview?.querySelector("img")).toBeNull();
  });

  it("opens and closes the context menu for rows and empty space", async () => {
    const { ctx, vfs } = createContext();
    const instance = createInstance(ctx, "fm");
    await tick();

    const list = instance.root.querySelector<HTMLElement>(".fm-list");
    const menu = instance.root.querySelector<HTMLElement>(".fm-menu");
    const row = instance.root.querySelector<HTMLButtonElement>(
      '.fm-entry[data-name="AUTOEXEC.BAT"]',
    );
    if (!list || !menu || !row) {
      throw new Error("File Manager context menu elements missing");
    }
    const labels = (): string[] =>
      Array.from(menu.querySelectorAll<HTMLButtonElement>(".fm-menu-item")).map(
        (item) => item.textContent ?? "",
      );

    row.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 10,
        clientY: 10,
      }),
    );
    expect(menu.hidden).toBe(false);
    expect(labels()).toEqual(
      expect.arrayContaining([
        "Open",
        "Rename",
        "Copy",
        "Cut",
        "Paste",
        "Delete",
      ]),
    );
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(menu.hidden).toBe(true);

    list.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 2,
        clientY: 2,
      }),
    );
    expect(menu.hidden).toBe(false);
    expect(labels()).toEqual(
      expect.arrayContaining(["New File", "New Folder", "Paste", "Refresh"]),
    );
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(menu.hidden).toBe(true);

    const nameInput =
      instance.root.querySelector<HTMLInputElement>(".fm-name-input");
    if (!nameInput) {
      throw new Error("File Manager name input missing");
    }
    nameInput.value = "MENU.TXT";
    list.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 2,
        clientY: 2,
      }),
    );
    Array.from(menu.querySelectorAll<HTMLButtonElement>(".fm-menu-item"))
      .find((item) => item.textContent === "New File")
      ?.click();
    await tick();
    expect(await vfs.readFile("C:\\MENU.TXT")).toEqual({
      ok: true,
      value: "",
    });
  });

  it("moves a file onto a folder with drag and drop", async () => {
    const { ctx, vfs } = createContext();
    await vfs.mkdir("C:\\TARGET");
    await vfs.writeFile("C:\\DROP.TXT", "drop");
    const instance = createInstance(ctx, "fm");
    await tick();

    const source = instance.root.querySelector<HTMLButtonElement>(
      '.fm-entry[data-name="DROP.TXT"]',
    );
    const target = instance.root.querySelector<HTMLButtonElement>(
      '.fm-entry[data-name="TARGET"]',
    );
    if (!source || !target) {
      throw new Error("Drag and drop elements missing");
    }
    source.dispatchEvent(
      new Event("dragstart", { bubbles: true, cancelable: true }),
    );
    target.dispatchEvent(
      new Event("dragover", { bubbles: true, cancelable: true }),
    );
    expect(target.classList.contains("fm-drop-target")).toBe(true);
    target.dispatchEvent(
      new Event("drop", { bubbles: true, cancelable: true }),
    );
    await tick();
    expect(await vfs.stat("C:\\TARGET\\DROP.TXT")).toMatchObject({ ok: true });
    expect(await vfs.stat("C:\\DROP.TXT")).toMatchObject({ ok: false });
    expect(
      instance.root.querySelector('.fm-entry[data-name="DROP.TXT"]'),
    ).toBeNull();

    const nameInput =
      instance.root.querySelector<HTMLInputElement>(".fm-name-input");
    const newFileButton =
      instance.root.querySelector<HTMLButtonElement>(".fm-new-file");
    if (!nameInput || !newFileButton) {
      throw new Error("File Manager controls missing");
    }
    nameInput.value = "TREE.TXT";
    newFileButton.click();
    await tick();

    const treeSource = instance.root.querySelector<HTMLButtonElement>(
      '.fm-entry[data-name="TREE.TXT"]',
    );
    const treeTarget = instance.root.querySelector<HTMLButtonElement>(
      '.fm-tree-node[data-path="c:\\\\target"]',
    );
    if (!treeSource || !treeTarget) {
      throw new Error("Tree drag and drop elements missing");
    }
    treeSource.dispatchEvent(
      new Event("dragstart", { bubbles: true, cancelable: true }),
    );
    treeTarget.dispatchEvent(
      new Event("dragover", { bubbles: true, cancelable: true }),
    );
    expect(treeTarget.classList.contains("fm-drop-target")).toBe(true);
    treeTarget.dispatchEvent(
      new Event("drop", { bubbles: true, cancelable: true }),
    );
    await tick();
    expect(await vfs.stat("C:\\TARGET\\TREE.TXT")).toMatchObject({ ok: true });
    expect(await vfs.stat("C:\\TREE.TXT")).toMatchObject({ ok: false });
  });
});

interface PaintCanvasMock {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  context: CanvasRenderingContext2D;
}

function parsePaintColor(value: string): [number, number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(value);
  if (!match) {
    return [0, 0, 0, 255];
  }
  const hex = match[1] ?? "000000";
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
    255,
  ];
}

function installPaintCanvasMock(): PaintCanvasMock {
  const width = 320;
  const height = 200;
  const data = new Uint8ClampedArray(width * height * 4);
  let fillStyle = "#000000";
  const paintSpan = (
    x: number,
    y: number,
    w: number,
    h: number,
    value: [number, number, number, number],
  ): void => {
    const left = Math.max(0, Math.floor(x));
    const top = Math.max(0, Math.floor(y));
    const right = Math.min(width, Math.floor(x + w));
    const bottom = Math.min(height, Math.floor(y + h));
    for (let row = top; row < bottom; row += 1) {
      for (let column = left; column < right; column += 1) {
        const offset = (row * width + column) * 4;
        data[offset] = value[0];
        data[offset + 1] = value[1];
        data[offset + 2] = value[2];
        data[offset + 3] = value[3];
      }
    }
  };
  const context = {
    imageSmoothingEnabled: false,
    get fillStyle(): string {
      return fillStyle;
    },
    set fillStyle(value: string) {
      fillStyle = value;
    },
    fillRect(x: number, y: number, w: number, h: number): void {
      paintSpan(x, y, w, h, parsePaintColor(fillStyle));
    },
    clearRect(x: number, y: number, w: number, h: number): void {
      paintSpan(x, y, w, h, [0, 0, 0, 0]);
    },
    drawImage: vi.fn(),
    getImageData(_x: number, _y: number, w: number, h: number): ImageData {
      return {
        data: new Uint8ClampedArray(data),
        width: w,
        height: h,
        colorSpace: "srgb",
      } as ImageData;
    },
    putImageData(image: ImageData): void {
      data.set(image.data);
    },
  } as unknown as CanvasRenderingContext2D;
  const mock: PaintCanvasMock = { width, height, data, context };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      return this.classList.contains("paint-canvas") ? mock.context : null;
    },
  );
  return mock;
}

function paintPixel(
  mock: PaintCanvasMock,
  x: number,
  y: number,
): [number, number, number, number] {
  const offset = (y * mock.width + x) * 4;
  return [
    mock.data[offset] ?? 0,
    mock.data[offset + 1] ?? 0,
    mock.data[offset + 2] ?? 0,
    mock.data[offset + 3] ?? 0,
  ];
}

function paintPointer(
  canvas: HTMLCanvasElement,
  type: string,
  x: number,
  y: number,
): void {
  canvas.dispatchEvent(
    new MouseEvent(type, {
      clientX: x,
      clientY: y,
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      bubbles: true,
    }),
  );
}

function paintStroke(
  canvas: HTMLCanvasElement,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): void {
  paintPointer(canvas, "pointerdown", fromX, fromY);
  paintPointer(canvas, "pointermove", toX, toY);
  paintPointer(canvas, "pointerup", toX, toY);
}

const TEST_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const TEST_JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

describe("Paint app", () => {
  it("provides a 320×200 canvas and a 16-color palette", () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "paint");
    const canvas =
      instance.root.querySelector<HTMLCanvasElement>(".paint-canvas");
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

  it("saves the canvas as a binary PNG in the VFS", async () => {
    const { ctx, vfs } = createContext();
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/png;base64,AAAA",
    );
    const instance = createInstance(ctx, "paint");
    const pathInput =
      instance.root.querySelector<HTMLInputElement>(".paint-path");
    const saveButton =
      instance.root.querySelector<HTMLButtonElement>(".paint-save");
    const status = instance.root.querySelector<HTMLElement>(".paint-status");
    if (!pathInput || !saveButton) {
      throw new Error("Paint controls missing");
    }

    pathInput.value = "C:\\DESKWEB\\DOCS\\DRAWING.PNG";
    saveButton.click();
    await tick();
    const saved = await vfs.readBinary("C:\\DESKWEB\\DOCS\\DRAWING.PNG");
    expect(saved.ok).toBe(true);
    if (saved.ok) {
      expect(Array.from(new Uint8Array(saved.value))).toEqual([0, 0, 0]);
    }
    const blob = await vfs.readBlob("C:\\DESKWEB\\DOCS\\DRAWING.PNG");
    expect(blob.ok && blob.value.type).toBe("image/png");
    expect(status?.textContent).toContain("Saved");

    pathInput.value = "C:\\DESKWEB\\DOCS\\NOEXT";
    saveButton.click();
    await tick();
    const withoutExtension = await vfs.readBinary(
      "C:\\DESKWEB\\DOCS\\NOEXT.PNG",
    );
    expect(withoutExtension.ok).toBe(true);
    if (withoutExtension.ok) {
      expect(Array.from(new Uint8Array(withoutExtension.value))).toEqual([
        0, 0, 0,
      ]);
    }
    expect(pathInput.value).toBe("C:\\DESKWEB\\DOCS\\NOEXT.PNG");
  });

  it("opens a saved PNG and loads it into the canvas", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeBinary("C:\\DESKWEB\\DOCS\\DRAWING.PNG", TEST_PNG_BYTES, {
      mime: "image/png",
    });
    const context = {
      imageSmoothingEnabled: true,
      fillStyle: "#000000",
      fillRect: vi.fn(),
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray(320 * 200 * 4),
        width: 320,
        height: 200,
      })),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context,
    );
    const imageInstances: Array<{ src: string; onload: (() => void) | null }> =
      [];
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private source = "";
      constructor() {
        imageInstances.push(this);
      }
      get src(): string {
        return this.source;
      }
      set src(value: string) {
        this.source = value;
        this.onload?.();
      }
    }
    vi.stubGlobal("Image", FakeImage);
    const createObjectURL = vi.fn(() => "blob:test-png");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

    const instance = createInstance(ctx, "paint");
    instance.onArgs?.({ path: "C:\\DESKWEB\\DOCS\\DRAWING.PNG" });
    await tick();

    expect(imageInstances).toHaveLength(1);
    expect(imageInstances[0]?.src).toBe("blob:test-png");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test-png");
    expect(context.drawImage).toHaveBeenCalledTimes(1);
    expect(context.clearRect).toHaveBeenCalledWith(0, 0, 320, 200);
    expect(
      instance.root.querySelector<HTMLInputElement>(".paint-path")?.value,
    ).toBe("C:\\DESKWEB\\DOCS\\DRAWING.PNG");
    expect(
      instance.root.querySelector<HTMLElement>(".paint-status")?.textContent,
    ).toContain("Opened");
    expect(instance.root.querySelectorAll(".paint-layer")).toHaveLength(1);
  });

  it("rejects a VFS file that is not a PNG image", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile("C:\\DESKWEB\\DOCS\\BROKEN.PNG", "not an image");
    const instance = createInstance(ctx, "paint");
    const pathInput =
      instance.root.querySelector<HTMLInputElement>(".paint-path");
    const openButton =
      instance.root.querySelector<HTMLButtonElement>(".paint-open");
    const status = instance.root.querySelector<HTMLElement>(".paint-status");
    if (!pathInput || !openButton) {
      throw new Error("Paint controls missing");
    }

    pathInput.value = "C:\\DESKWEB\\DOCS\\BROKEN.PNG";
    openButton.click();
    await tick();
    instance.root.querySelector<HTMLButtonElement>(".paint-dialog-ok")?.click();
    await tick();
    expect(status?.textContent).toContain("Invalid image");
  });

  it("saves JPEG files with the selected quality and a .jpg path", async () => {
    const { ctx, vfs } = createContext();
    const toDataURL = vi
      .spyOn(HTMLCanvasElement.prototype, "toDataURL")
      .mockImplementation(
        (type?: string) => `data:${type ?? "image/png"};base64,/9j/4A==`,
      );
    const instance = createInstance(ctx, "paint");
    const pathInput =
      instance.root.querySelector<HTMLInputElement>(".paint-path");
    const format =
      instance.root.querySelector<HTMLSelectElement>(".paint-format");
    const quality =
      instance.root.querySelector<HTMLInputElement>(".paint-quality");
    const saveButton =
      instance.root.querySelector<HTMLButtonElement>(".paint-save");
    if (!pathInput || !format || !quality || !saveButton) {
      throw new Error("Paint export controls missing");
    }
    format.value = "jpeg";
    format.dispatchEvent(new Event("change", { bubbles: true }));
    expect(pathInput.value).toBe("C:\\DESKWEB\\DOCS\\PAINT.JPG");
    quality.value = "60";
    quality.dispatchEvent(new Event("input", { bubbles: true }));
    saveButton.click();
    await tick();

    const saved = await vfs.readBinary("C:\\DESKWEB\\DOCS\\PAINT.JPG");
    expect(saved.ok).toBe(true);
    if (saved.ok) {
      expect(Array.from(new Uint8Array(saved.value))).toEqual([
        0xff, 0xd8, 0xff, 0xe0,
      ]);
    }
    const blob = await vfs.readBlob("C:\\DESKWEB\\DOCS\\PAINT.JPG");
    expect(blob.ok && blob.value.type).toBe("image/jpeg");
    expect(toDataURL).toHaveBeenCalledWith("image/jpeg", 0.6);

    pathInput.value = "C:\\PIC";
    saveButton.click();
    await tick();
    const appended = await vfs.readBinary("C:\\PIC.JPG");
    expect(appended.ok).toBe(true);
    expect(pathInput.value).toBe("C:\\PIC.JPG");
  });

  it("opens a JPEG file into a single layer", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeBinary("C:\\PHOTO.JPG", TEST_JPEG_BYTES, {
      mime: "image/jpeg",
    });
    const context = {
      imageSmoothingEnabled: true,
      fillStyle: "#000000",
      fillRect: vi.fn(),
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray(320 * 200 * 4),
        width: 320,
        height: 200,
      })),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context,
    );
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        this.onload?.();
      }
    }
    vi.stubGlobal("Image", FakeImage);
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:test-jpg"),
      revokeObjectURL: vi.fn(),
    });
    const instance = createInstance(ctx, "paint");
    instance.onArgs?.({ path: "C:\\PHOTO.JPG" });
    await tick();
    expect(
      instance.root.querySelector<HTMLElement>(".paint-status")?.textContent,
    ).toContain("Opened");
    expect(instance.root.querySelectorAll(".paint-layer")).toHaveLength(1);
    expect(
      instance.root.querySelector<HTMLSelectElement>(".paint-format")?.value,
    ).toBe("jpeg");
  });

  it("undoes and redoes brush strokes with buttons and shortcuts", () => {
    const { ctx } = createContext();
    const mock = installPaintCanvasMock();
    const instance = createInstance(ctx, "paint");
    const canvas =
      instance.root.querySelector<HTMLCanvasElement>(".paint-canvas");
    const undoButton =
      instance.root.querySelector<HTMLButtonElement>(".paint-undo");
    const redoButton =
      instance.root.querySelector<HTMLButtonElement>(".paint-redo");
    if (!canvas || !undoButton || !redoButton) {
      throw new Error("Paint controls missing");
    }
    expect(undoButton.disabled).toBe(true);
    expect(redoButton.disabled).toBe(true);

    paintStroke(canvas, 10, 10, 40, 10);
    expect(paintPixel(mock, 20, 10)).toEqual([0, 0, 0, 255]);
    expect(undoButton.disabled).toBe(false);
    undoButton.click();
    expect(paintPixel(mock, 20, 10)).toEqual([0, 0, 0, 0]);
    expect(redoButton.disabled).toBe(false);
    redoButton.click();
    expect(paintPixel(mock, 20, 10)).toEqual([0, 0, 0, 255]);

    canvas.dispatchEvent(
      new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }),
    );
    expect(paintPixel(mock, 20, 10)).toEqual([0, 0, 0, 0]);
    canvas.dispatchEvent(
      new KeyboardEvent("keydown", { key: "y", ctrlKey: true, bubbles: true }),
    );
    expect(paintPixel(mock, 20, 10)).toEqual([0, 0, 0, 255]);
  });

  it("selects tools and shows the active one", () => {
    const { ctx } = createContext();
    installPaintCanvasMock();
    const instance = createInstance(ctx, "paint");
    const pencil = instance.root.querySelector<HTMLButtonElement>(
      '.paint-tool[data-tool="pencil"]',
    );
    const line = instance.root.querySelector<HTMLButtonElement>(
      '.paint-tool[data-tool="line"]',
    );
    if (!pencil || !line) {
      throw new Error("Paint tools missing");
    }
    expect(pencil.classList.contains("paint-tool-active")).toBe(true);
    expect(pencil.getAttribute("aria-pressed")).toBe("true");
    line.click();
    expect(line.classList.contains("paint-tool-active")).toBe(true);
    expect(line.getAttribute("aria-pressed")).toBe("true");
    expect(pencil.classList.contains("paint-tool-active")).toBe(false);
    expect(pencil.getAttribute("aria-pressed")).toBe("false");
  });

  it("selects palette and custom colors for drawing", () => {
    const { ctx } = createContext();
    const mock = installPaintCanvasMock();
    const instance = createInstance(ctx, "paint");
    const canvas =
      instance.root.querySelector<HTMLCanvasElement>(".paint-canvas");
    const red = instance.root.querySelector<HTMLButtonElement>(
      '.paint-swatch[data-color="#ff0000"]',
    );
    const picker = instance.root.querySelector<HTMLInputElement>(
      ".paint-color-picker",
    );
    const current = instance.root.querySelector<HTMLElement>(
      ".paint-current-color",
    );
    if (!canvas || !red || !picker || !current) {
      throw new Error("Paint color controls missing");
    }
    red.click();
    expect(current.dataset["color"]).toBe("#ff0000");
    expect(picker.value).toBe("#ff0000");
    picker.value = "#123456";
    picker.dispatchEvent(new Event("input", { bubbles: true }));
    expect(current.dataset["color"]).toBe("#123456");
    expect(current.style.backgroundColor).toBe("rgb(18, 52, 86)");
    paintStroke(canvas, 5, 5, 5, 5);
    expect(paintPixel(mock, 5, 5)).toEqual([18, 52, 86, 255]);
  });

  it("draws line, rectangle and ellipse shapes and flood fills", () => {
    const { ctx } = createContext();
    const mock = installPaintCanvasMock();
    const instance = createInstance(ctx, "paint");
    const canvas =
      instance.root.querySelector<HTMLCanvasElement>(".paint-canvas");
    const red = instance.root.querySelector<HTMLButtonElement>(
      '.paint-swatch[data-color="#ff0000"]',
    );
    const blue = instance.root.querySelector<HTMLButtonElement>(
      '.paint-swatch[data-color="#0000ff"]',
    );
    if (!canvas || !red || !blue) {
      throw new Error("Paint controls missing");
    }
    const selectTool = (tool: string): void => {
      instance.root
        .querySelector<HTMLButtonElement>(`.paint-tool[data-tool="${tool}"]`)
        ?.click();
    };
    red.click();
    selectTool("line");
    paintStroke(canvas, 10, 10, 100, 10);
    expect(paintPixel(mock, 50, 10)).toEqual([255, 0, 0, 255]);
    expect(paintPixel(mock, 50, 20)).toEqual([0, 0, 0, 0]);

    selectTool("rectangle");
    paintStroke(canvas, 10, 30, 50, 60);
    expect(paintPixel(mock, 10, 45)).toEqual([255, 0, 0, 255]);
    expect(paintPixel(mock, 30, 45)).toEqual([0, 0, 0, 0]);

    selectTool("ellipse");
    paintStroke(canvas, 80, 80, 140, 120);
    expect(paintPixel(mock, 110, 80)).toEqual([255, 0, 0, 255]);
    expect(paintPixel(mock, 110, 100)).toEqual([0, 0, 0, 0]);

    blue.click();
    selectTool("fill");
    paintPointer(canvas, "pointerdown", 300, 180);
    expect(paintPixel(mock, 300, 180)).toEqual([0, 0, 255, 255]);
    expect(paintPixel(mock, 60, 60)).toEqual([0, 0, 255, 255]);
    expect(paintPixel(mock, 30, 45)).toEqual([0, 0, 0, 0]);
    expect(paintPixel(mock, 50, 10)).toEqual([255, 0, 0, 255]);
  });

  it("erases pixels with the eraser tool", () => {
    const { ctx } = createContext();
    const mock = installPaintCanvasMock();
    const instance = createInstance(ctx, "paint");
    const canvas =
      instance.root.querySelector<HTMLCanvasElement>(".paint-canvas");
    if (!canvas) {
      throw new Error("Paint canvas missing");
    }
    paintStroke(canvas, 10, 20, 100, 20);
    expect(paintPixel(mock, 50, 20)).toEqual([0, 0, 0, 255]);
    instance.root
      .querySelector<HTMLButtonElement>('.paint-tool[data-tool="eraser"]')
      ?.click();
    paintStroke(canvas, 20, 20, 80, 20);
    expect(paintPixel(mock, 50, 20)).toEqual([255, 255, 255, 255]);
  });

  it("draws into the active layer and composites visibility and order", () => {
    const { ctx } = createContext();
    const mock = installPaintCanvasMock();
    const instance = createInstance(ctx, "paint");
    const canvas =
      instance.root.querySelector<HTMLCanvasElement>(".paint-canvas");
    if (!canvas) {
      throw new Error("Paint canvas missing");
    }
    const swatch = (color: string): HTMLButtonElement | null =>
      instance.root.querySelector<HTMLButtonElement>(
        `.paint-swatch[data-color="${color}"]`,
      );
    expect(instance.root.querySelectorAll(".paint-layer")).toHaveLength(1);
    swatch("#ff0000")?.click();
    paintStroke(canvas, 10, 10, 10, 10);
    expect(paintPixel(mock, 10, 10)).toEqual([255, 0, 0, 255]);

    instance.root.querySelector<HTMLButtonElement>(".paint-layer-add")?.click();
    expect(instance.root.querySelectorAll(".paint-layer")).toHaveLength(2);
    expect(
      instance.root.querySelector(".paint-layer.is-active .paint-layer-name")
        ?.textContent,
    ).toBe("Layer 2");
    swatch("#0000ff")?.click();
    paintStroke(canvas, 10, 10, 10, 10);
    expect(paintPixel(mock, 10, 10)).toEqual([0, 0, 255, 255]);

    // Hiding the top layer reveals the red pixel on the layer below.
    instance.root
      .querySelector<HTMLButtonElement>(
        '.paint-layer[data-layer-id="layer-2"] .paint-layer-visible',
      )
      ?.click();
    expect(paintPixel(mock, 10, 10)).toEqual([255, 0, 0, 255]);
    instance.root
      .querySelector<HTMLButtonElement>(
        '.paint-layer[data-layer-id="layer-2"] .paint-layer-visible',
      )
      ?.click();
    expect(paintPixel(mock, 10, 10)).toEqual([0, 0, 255, 255]);

    instance.root
      .querySelector<HTMLButtonElement>(".paint-layer-down")
      ?.click();
    expect(paintPixel(mock, 10, 10)).toEqual([255, 0, 0, 255]);
    instance.root.querySelector<HTMLButtonElement>(".paint-layer-up")?.click();
    expect(paintPixel(mock, 10, 10)).toEqual([0, 0, 255, 255]);
  });

  it("adds, duplicates, renames, adjusts, deletes and undo-redoes layers", async () => {
    const { ctx } = createContext();
    installPaintCanvasMock();
    const instance = createInstance(ctx, "paint");
    const names = (): string[] =>
      Array.from(
        instance.root.querySelectorAll<HTMLElement>(".paint-layer-name"),
        (element) => element.textContent ?? "",
      );
    const button = (selector: string): HTMLButtonElement | null =>
      instance.root.querySelector<HTMLButtonElement>(selector);

    expect(names()).toEqual(["Layer 1"]);
    button(".paint-layer-add")?.click();
    expect(names()).toEqual(["Layer 2", "Layer 1"]);
    button(".paint-undo")?.click();
    expect(names()).toEqual(["Layer 1"]);
    button(".paint-redo")?.click();
    expect(names()).toEqual(["Layer 2", "Layer 1"]);

    button(".paint-layer-duplicate")?.click();
    expect(names()).toEqual(["Layer 2 copy", "Layer 2", "Layer 1"]);

    button(".paint-layer-rename")?.click();
    await tick();
    const input = instance.root.querySelector<HTMLInputElement>(
      ".paint-dialog-input",
    );
    if (!input) {
      throw new Error("Paint rename dialog missing");
    }
    expect(input.value).toBe("Layer 2 copy");
    input.value = "Background";
    instance.root.querySelector<HTMLButtonElement>(".paint-dialog-ok")?.click();
    await tick();
    expect(names()).toEqual(["Background", "Layer 2", "Layer 1"]);

    const opacity = instance.root.querySelector<HTMLInputElement>(
      ".paint-layer-opacity",
    );
    if (!opacity) {
      throw new Error("Paint layer opacity missing");
    }
    opacity.value = "40";
    opacity.dispatchEvent(new Event("input", { bubbles: true }));
    opacity.dispatchEvent(new Event("change", { bubbles: true }));
    expect(
      instance.root.querySelector(".paint-layer-opacity-value")?.textContent,
    ).toBe("40%");

    button(".paint-layer-delete")?.click();
    expect(names()).toEqual(["Layer 2", "Layer 1"]);
    button(".paint-undo")?.click();
    expect(names()).toEqual(["Background", "Layer 2", "Layer 1"]);
    button(".paint-redo")?.click();
    expect(names()).toEqual(["Layer 2", "Layer 1"]);
  });

  it("switches zoom levels and toggles the grid overlay", () => {
    const { ctx } = createContext();
    installPaintCanvasMock();
    const instance = createInstance(ctx, "paint");
    const canvas =
      instance.root.querySelector<HTMLCanvasElement>(".paint-canvas");
    const grid = instance.root.querySelector<HTMLCanvasElement>(".paint-grid");
    const zoom = instance.root.querySelector<HTMLSelectElement>(".paint-zoom");
    const gridButton =
      instance.root.querySelector<HTMLButtonElement>(".paint-grid-toggle");
    if (!canvas || !grid || !zoom || !gridButton) {
      throw new Error("Paint view controls missing");
    }
    expect(canvas.style.width).toBe("320px");
    expect(canvas.style.height).toBe("200px");
    expect(grid.hidden).toBe(true);
    zoom.value = "400";
    zoom.dispatchEvent(new Event("change", { bubbles: true }));
    expect(canvas.style.width).toBe("1280px");
    expect(canvas.style.height).toBe("800px");
    gridButton.click();
    expect(grid.hidden).toBe(false);
    expect(gridButton.getAttribute("aria-pressed")).toBe("true");
    gridButton.click();
    expect(grid.hidden).toBe(true);
  });

  it("saves different images with Save As and confirms overwrites", async () => {
    const { ctx, vfs } = createContext();
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/png;base64,AAAA",
    );
    const instance = createInstance(ctx, "paint");
    const saveAs =
      instance.root.querySelector<HTMLButtonElement>(".paint-save-as");
    const pathInput =
      instance.root.querySelector<HTMLInputElement>(".paint-path");
    if (!saveAs || !pathInput) {
      throw new Error("Paint Save As controls missing");
    }
    const openSaveDialog = async (): Promise<void> => {
      saveAs.click();
      await tick();
    };
    const fillSaveDialog = (path: string): void => {
      const dialogInput = instance.root.querySelector<HTMLInputElement>(
        ".paint-dialog-input",
      );
      if (!dialogInput) {
        throw new Error("Paint Save As input missing");
      }
      dialogInput.value = path;
      instance.root
        .querySelector<HTMLButtonElement>(".paint-dialog-ok")
        ?.click();
    };

    await openSaveDialog();
    expect(
      instance.root.querySelector<HTMLElement>(".paint-dialog-overlay"),
    ).not.toBeNull();
    fillSaveDialog("C:\\DESKWEB\\DOCS\\ONE.PNG");
    await tick();
    const one = await vfs.readBinary("C:\\DESKWEB\\DOCS\\ONE.PNG");
    expect(one.ok).toBe(true);
    if (one.ok) {
      expect(Array.from(new Uint8Array(one.value))).toEqual([0, 0, 0]);
    }
    expect(pathInput.value).toBe("C:\\DESKWEB\\DOCS\\ONE.PNG");
    expect(instance.root.querySelector(".paint-dialog-overlay")).toBeNull();

    await openSaveDialog();
    fillSaveDialog("C:\\DESKWEB\\DOCS\\TWO.PNG");
    await tick();
    const two = await vfs.readBinary("C:\\DESKWEB\\DOCS\\TWO.PNG");
    expect(two.ok).toBe(true);
    if (two.ok) {
      expect(Array.from(new Uint8Array(two.value))).toEqual([0, 0, 0]);
    }
    const oneAgain = await vfs.readBinary("C:\\DESKWEB\\DOCS\\ONE.PNG");
    expect(oneAgain.ok).toBe(true);
    if (oneAgain.ok) {
      expect(Array.from(new Uint8Array(oneAgain.value))).toEqual([0, 0, 0]);
    }

    await vfs.writeBinary(
      "C:\\DESKWEB\\DOCS\\TWO.PNG",
      new Uint8Array([1, 1, 1, 1]),
      { mime: "image/png" },
    );
    await openSaveDialog();
    fillSaveDialog("C:\\DESKWEB\\DOCS\\TWO.PNG");
    await tick();
    expect(
      instance.root.querySelector<HTMLElement>(".paint-dialog-title")
        ?.textContent,
    ).toContain("Overwrite");
    instance.root.querySelector<HTMLButtonElement>(".paint-dialog-ok")?.click();
    await tick();
    const overwritten = await vfs.readBinary("C:\\DESKWEB\\DOCS\\TWO.PNG");
    expect(overwritten.ok).toBe(true);
    if (overwritten.ok) {
      expect(Array.from(new Uint8Array(overwritten.value))).toEqual([0, 0, 0]);
    }
    expect(instance.root.querySelector(".paint-dialog-overlay")).toBeNull();
  });
});

describe("About app", () => {
  it("shows version, description and README reference", () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "about");
    expect(instance.root.textContent).toContain("DeskWeb 0.13.0 «Beige»");
    expect(instance.root.textContent).toContain("README.TXT");
  });
});

describe("Live language refresh", () => {
  it("re-labels Notepad without losing the unsaved document", () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "notepad");
    const editor =
      instance.root.querySelector<HTMLTextAreaElement>(".notepad-editor");
    const pathInput =
      instance.root.querySelector<HTMLInputElement>(".notepad-path");
    const newButton =
      instance.root.querySelector<HTMLButtonElement>(".notepad-new");
    const saveButton =
      instance.root.querySelector<HTMLButtonElement>(".notepad-save");
    if (!editor || !pathInput || !newButton || !saveButton) {
      throw new Error("Notepad controls missing");
    }

    editor.value = "draft text";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    pathInput.value = "C:\\DRAFT.TXT";
    const englishNew = newButton.textContent;
    setLanguage("ru", localStorage);
    instance.onLanguageChange?.();

    expect(newButton.textContent).toBe(t("notepad.new"));
    expect(saveButton.textContent).toBe(t("notepad.save"));
    expect(newButton.textContent).not.toBe(englishNew);
    expect(editor.value).toBe("draft text");
    expect(pathInput.value).toBe("C:\\DRAFT.TXT");
    expect(
      instance.root.querySelector(".notepad-status-text")?.textContent,
    ).toBe(t("notepad.modified"));
    expect(
      instance.root.querySelector(".notepad-dirty")?.hasAttribute("hidden"),
    ).toBe(false);
    expect(
      instance.root.querySelector(".notepad-lines")?.textContent ?? "",
    ).toContain("1");
  });
});

describe("Media Viewer app", () => {
  function useObjectUrls(): void {
    let counter = 0;
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => {
        counter += 1;
        return `blob:media-${counter}`;
      }),
      revokeObjectURL: vi.fn(),
    });
  }

  function makeWav(): Uint8Array {
    const bytes = new Uint8Array(44);
    const write = (offset: number, text: string): void => {
      for (let index = 0; index < text.length; index += 1) {
        bytes[offset + index] = text.charCodeAt(index);
      }
    };
    const view = new DataView(bytes.buffer);
    write(0, "RIFF");
    view.setUint32(4, 36, true);
    write(8, "WAVE");
    write(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 8000, true);
    view.setUint32(28, 16000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, "data");
    view.setUint32(40, 0, true);
    return bytes;
  }

  it("opens an image and supports zoom, fit, rotate and folder navigation", async () => {
    const { ctx, vfs } = createContext();
    await vfs.mkdir("C:\\PICS");
    await vfs.writeBinary("C:\\PICS\\A.PNG", TEST_PNG_BYTES, {
      mime: "image/png",
    });
    await vfs.writeBinary("C:\\PICS\\B.JPG", TEST_JPEG_BYTES, {
      mime: "image/jpeg",
    });
    await vfs.writeFile("C:\\PICS\\C.TXT", "not media");
    useObjectUrls();
    const instance = createInstance(ctx, "media");
    instance.onArgs?.({ path: "C:\\PICS\\A.PNG" });
    await tick();
    const image = instance.root.querySelector<HTMLImageElement>(".media-image");
    const imageControls = instance.root.querySelector<HTMLElement>(
      ".media-image-controls",
    );
    const audioControls = instance.root.querySelector<HTMLElement>(
      ".media-audio-controls",
    );
    const zoomLevel =
      instance.root.querySelector<HTMLElement>(".media-zoom-level");
    if (!image || !imageControls || !audioControls || !zoomLevel) {
      throw new Error("Media image controls missing");
    }
    expect(image.hidden).toBe(false);
    expect(image.getAttribute("src")).toBe("blob:media-1");
    expect(instance.root.querySelector(".media-name")?.textContent).toBe(
      "A.PNG",
    );
    expect(imageControls.hidden).toBe(false);
    expect(audioControls.hidden).toBe(true);
    expect(zoomLevel.textContent).toBe("Fit");
    expect(image.style.transform).toBe("rotate(0deg) scale(1)");

    instance.root.querySelector<HTMLButtonElement>(".media-zoom-in")?.click();
    expect(image.style.transform).toContain("scale(1.25)");
    expect(zoomLevel.textContent).toBe("125%");
    instance.root.querySelector<HTMLButtonElement>(".media-rotate")?.click();
    expect(image.style.transform).toContain("rotate(90deg)");
    instance.root.querySelector<HTMLButtonElement>(".media-fit")?.click();
    expect(image.style.transform).toBe("rotate(90deg) scale(1)");
    expect(zoomLevel.textContent).toBe("Fit");

    const next = instance.root.querySelector<HTMLButtonElement>(".media-next");
    expect(next?.disabled).toBe(false);
    next?.click();
    await tick();
    expect(instance.root.querySelector(".media-name")?.textContent).toBe(
      "B.JPG",
    );
    expect(
      instance.root
        .querySelector<HTMLImageElement>(".media-image")
        ?.getAttribute("src"),
    ).toBe("blob:media-2");
    instance.root.querySelector<HTMLButtonElement>(".media-prev")?.click();
    await tick();
    expect(instance.root.querySelector(".media-name")?.textContent).toBe(
      "A.PNG",
    );
  });

  it("plays audio via a Blob URL with seek and volume controls", async () => {
    const { ctx, vfs } = createContext();
    await vfs.mkdir("C:\\SOUNDS");
    await vfs.writeBinary("C:\\SOUNDS\\TONE.WAV", makeWav(), {
      mime: "audio/wav",
    });
    const play = vi.fn(() => Promise.resolve());
    const pause = vi.fn();
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pause);
    useObjectUrls();
    const instance = createInstance(ctx, "media");
    instance.onArgs?.({ path: "C:\\SOUNDS\\TONE.WAV" });
    await tick();
    const audio = instance.root.querySelector<HTMLAudioElement>(".media-audio");
    const audioControls = instance.root.querySelector<HTMLElement>(
      ".media-audio-controls",
    );
    const imageControls = instance.root.querySelector<HTMLElement>(
      ".media-image-controls",
    );
    const playButton =
      instance.root.querySelector<HTMLButtonElement>(".media-play");
    if (!audio || !audioControls || !imageControls || !playButton) {
      throw new Error("Media audio controls missing");
    }
    expect(audio.hidden).toBe(false);
    expect(audio.getAttribute("src")).toBe("blob:media-1");
    expect(audioControls.hidden).toBe(false);
    expect(imageControls.hidden).toBe(true);

    playButton.click();
    expect(play).toHaveBeenCalledTimes(1);
    audio.dispatchEvent(new Event("play"));
    expect(playButton.textContent).toBe("Pause");
    expect(playButton.getAttribute("aria-pressed")).toBe("true");
    audio.dispatchEvent(new Event("pause"));
    expect(playButton.textContent).toBe("Play");

    Object.defineProperty(audio, "duration", {
      value: 120,
      configurable: true,
    });
    audio.dispatchEvent(new Event("loadedmetadata"));
    const seek = instance.root.querySelector<HTMLInputElement>(".media-seek");
    expect(seek?.disabled).toBe(false);
    expect(seek?.max).toBe("120");
    expect(instance.root.querySelector(".media-time")?.textContent).toBe(
      "0:00 / 2:00",
    );
    const volume =
      instance.root.querySelector<HTMLInputElement>(".media-volume");
    if (!volume) {
      throw new Error("Media volume control missing");
    }
    volume.value = "0.5";
    volume.dispatchEvent(new Event("input", { bubbles: true }));
    expect(audio.volume).toBeCloseTo(0.5);
  });

  it("shows a clear error for unsupported and mismatched files", async () => {
    const { ctx, vfs } = createContext();
    await vfs.writeFile("C:\\NOTE.TXT", "plain text");
    await vfs.writeFile("C:\\FAKE.PNG", "not an image");
    useObjectUrls();
    const instance = createInstance(ctx, "media");
    instance.onArgs?.("C:\\NOTE.TXT");
    await tick();
    const error = instance.root.querySelector<HTMLElement>(".media-error");
    expect(error?.hidden).toBe(false);
    expect(error?.textContent).toContain("Unsupported file");
    instance.onArgs?.("C:\\FAKE.PNG");
    await tick();
    expect(error?.textContent).toContain("does not match");
  });
});

describe("keyboard accessibility semantics", () => {
  it("keeps Notepad tabs free of nested controls and closes the focused tab with Delete", () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "notepad");
    instance.root.querySelector<HTMLButtonElement>(".notepad-new")?.click();
    expect(instance.root.querySelectorAll(".notepad-tab")).toHaveLength(2);
    const tabButtons = instance.root.querySelectorAll<HTMLElement>(
      ".notepad-tab-button[role='tab']",
    );
    expect(tabButtons).toHaveLength(2);
    for (const close of instance.root.querySelectorAll<HTMLButtonElement>(
      ".notepad-tab-close",
    )) {
      expect(close.getAttribute("aria-hidden")).toBe("true");
      expect(close.tabIndex).toBe(-1);
    }
    const activeTab = instance.root.querySelector<HTMLElement>(
      ".notepad-tab-button[aria-selected='true']",
    );
    activeTab?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Delete", bubbles: true }),
    );
    expect(instance.root.querySelectorAll(".notepad-tab")).toHaveLength(1);
  });

  it("keeps Paint layer options text-only and toggles visibility from the keyboard", () => {
    const { ctx } = createContext();
    const instance = createInstance(ctx, "paint");
    const option = instance.root.querySelector<HTMLElement>(
      ".paint-layer-option[role='option']",
    );
    expect(option).not.toBeNull();
    expect(option?.querySelector("button")).toBeNull();
    const visibility = instance.root.querySelector<HTMLButtonElement>(
      ".paint-layer-visible",
    );
    expect(visibility?.getAttribute("aria-hidden")).toBe("true");
    expect(visibility?.tabIndex).toBe(-1);
    option?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "v", bubbles: true }),
    );
    const hidden = instance.root.querySelector<HTMLElement>(
      ".paint-layer-option[role='option']",
    );
    expect(hidden?.getAttribute("aria-label")).toContain("hidden");
    expect(hidden?.getAttribute("aria-selected")).toBe("true");
  });
});
