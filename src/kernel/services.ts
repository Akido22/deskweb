/**
 * Host services exposed to every application through `AppContext`.
 *
 * Applications must not reach for `localStorage`, settings internals or
 * global dialogs directly: the host owns the storage namespace, applies
 * settings atomically and provides accessible modal dialogs. The factory is
 * deliberately small so that the same services can power the public App SDK.
 */
import { t } from "../i18n";
import {
  RELOAD_REQUEST_EVENT,
  SETTINGS_CHANGED_EVENT,
  WM_RESET_LAYOUT_EVENT,
  changeSettings,
  loadSettings,
  setFileAssociation as storeSetFileAssociation,
  type DeskwebSettings,
} from "../settings/store";
import { resetWindowLayout as resetStoredWindowLayout } from "../settings/resets";
import { kernelBus, type EventBus } from "./bus";
import { getActiveProfileId, profileKey } from "../profiles/store";
import type { Vfs } from "../vfs";
import { normalizePathResult } from "../vfs/types";

/** JSON storage scoped to one application. */
export interface AppStorage {
  get<T>(key: string, fallback: T): T;
  set<T>(key: string, value: T): void;
  remove(key: string): void;
  /** Remove every key in this application's namespace. */
  clear(): void;
}

/** Reactive view of the shared DeskWeb settings. */
export interface AppSettingsService {
  get(): DeskwebSettings;
  update(patch: Partial<DeskwebSettings>): DeskwebSettings;
  setFileAssociation(extension: string, appId: string): DeskwebSettings;
  subscribe(listener: (settings: DeskwebSettings) => void): () => void;
  /** Ask the host to reload the page (e.g. after a VFS reset). */
  requestReload(): void;
  /** Forget the saved window layout and ask the host to reload it. */
  resetWindowLayout(): void;
}

/** Optional presentation overrides used by the built-in applications. */
export interface DialogPresentation {
  /** Mount inside this element instead of `document.body`. */
  anchor?: HTMLElement;
  /** Class prefix; defaults to `deskweb` (`deskweb-dialog-overlay`, ...). */
  classPrefix?: string;
}

export interface ConfirmDialogOptions extends DialogPresentation {
  title?: string;
  message: string;
  okLabel?: string;
  cancelLabel?: string;
}

export interface AlertDialogOptions extends DialogPresentation {
  title?: string;
  message: string;
  okLabel?: string;
}

export interface PromptDialogOptions extends DialogPresentation {
  title?: string;
  message: string;
  defaultValue?: string;
  okLabel?: string;
  cancelLabel?: string;
}

export interface FileDialogOptions extends DialogPresentation {
  title?: string;
  message?: string;
  /** Initial file or directory path. */
  startPath?: string;
  /** Accessible label for the path input. */
  pathAria?: string;
}

/** Promise-based modal dialogs owned by the host. */
export interface AppDialogs {
  confirm(options: ConfirmDialogOptions): Promise<boolean>;
  alert(options: AlertDialogOptions): Promise<void>;
  prompt(options: PromptDialogOptions): Promise<string | null>;
  /** Pick an existing VFS file (returns its normalized absolute path). */
  openFile(options?: FileDialogOptions): Promise<string | null>;
  /** Pick a VFS path to save to (returns its normalized absolute path). */
  saveFile(options?: FileDialogOptions): Promise<string | null>;
}

export interface AppServices {
  storage: AppStorage;
  settings: AppSettingsService;
  dialogs: AppDialogs;
  bus: EventBus;
}

export interface AppServicesOptions {
  /** Override for tests; `null` forces the in-memory fallback. */
  storage?: Storage | null;
  /** Complete key prefix; defaults to `deskweb.app.<appId>.`. */
  storageNamespace?: string;
  document?: Document;
  bus?: EventBus;
  /** Virtual filesystem for host file dialogs (browsing). */
  vfs?: Vfs;
}

function defaultStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function createStorage(prefix: string, store: Storage | null): AppStorage {
  const memory = new Map<string, string>();

  const read = (key: string): string | null => {
    const fullKey = `${prefix}${key}`;
    const cached = memory.get(fullKey);
    if (cached !== undefined) {
      return cached;
    }
    if (!store) {
      return null;
    }
    try {
      return store.getItem(fullKey);
    } catch {
      return null;
    }
  };

  const remove = (key: string): void => {
    const fullKey = `${prefix}${key}`;
    memory.delete(fullKey);
    try {
      store?.removeItem(fullKey);
    } catch {
      // Storage unavailable: the in-memory entry is already gone.
    }
  };

  return {
    get<T>(key: string, fallback: T): T {
      const raw = read(key);
      if (raw === null) {
        return fallback;
      }
      try {
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    },
    set<T>(key: string, value: T): void {
      if (value === undefined) {
        remove(key);
        return;
      }
      const serialized = JSON.stringify(value);
      try {
        if (!store) {
          throw new Error("No persistent storage");
        }
        store.setItem(`${prefix}${key}`, serialized);
        memory.delete(`${prefix}${key}`);
      } catch {
        // Quota or unavailable storage: keep the value for this session.
        memory.set(`${prefix}${key}`, serialized);
      }
    },
    remove,
    clear(): void {
      memory.clear();
      if (!store) {
        return;
      }
      try {
        const keys: string[] = [];
        for (let index = 0; index < store.length; index += 1) {
          const key = store.key(index);
          if (key !== null && key.startsWith(prefix)) {
            keys.push(key);
          }
        }
        for (const key of keys) {
          store.removeItem(key);
        }
      } catch {
        // Nothing else to clear when storage is unavailable.
      }
    },
  };
}

function createSettings(
  doc: Document,
  store: Storage | undefined,
): AppSettingsService {
  const win = doc.defaultView;
  return {
    get: () => loadSettings(store),
    update: (patch) => changeSettings(patch, doc, store),
    setFileAssociation: (extension, appId) =>
      storeSetFileAssociation(extension, appId, doc, store),
    subscribe: (listener) => {
      if (!win) {
        return () => undefined;
      }
      const handler = (event: Event): void => {
        const detail = (event as CustomEvent<DeskwebSettings>).detail;
        listener(detail ?? loadSettings(store));
      };
      win.addEventListener(SETTINGS_CHANGED_EVENT, handler);
      return () => {
        win.removeEventListener(SETTINGS_CHANGED_EVENT, handler);
      };
    },
    requestReload: () => {
      win?.dispatchEvent(new Event(RELOAD_REQUEST_EVENT));
    },
    resetWindowLayout: () => {
      resetStoredWindowLayout(store);
      win?.dispatchEvent(new Event(WM_RESET_LAYOUT_EVENT));
    },
  };
}

let dialogSequence = 0;

interface DialogClassNames {
  overlay: string;
  dialog: string;
  title: string;
  message: string;
  input: string;
  error: string;
  actions: string;
  ok: string;
  cancel: string;
}

function dialogClassNames(prefix?: string): DialogClassNames {
  const base =
    typeof prefix === "string" && prefix.trim() !== ""
      ? prefix.trim()
      : "deskweb";
  const name = (suffix: string): string =>
    suffix === "" ? `${base}-dialog` : `${base}-dialog-${suffix}`;
  return {
    overlay: name("overlay"),
    dialog: name(""),
    title: name("title"),
    message: name("message"),
    input: name("input"),
    error: name("error"),
    actions: name("actions"),
    ok: name("ok"),
    cancel: name("cancel"),
  };
}

function focusableElements(dialog: HTMLElement): HTMLElement[] {
  return Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.hidden);
}

function trapDialogFocus(dialog: HTMLElement, event: KeyboardEvent): void {
  if (event.key !== "Tab") {
    return;
  }
  const items = focusableElements(dialog);
  if (items.length === 0) {
    event.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = dialog.ownerDocument.activeElement;
  if (event.shiftKey && (active === first || !dialog.contains(active))) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
    event.preventDefault();
    first?.focus();
  }
}

function parentPath(path: string): string {
  if (path === "c:\\") {
    return path;
  }
  const index = path.lastIndexOf("\\");
  return index <= 2 ? "c:\\" : path.slice(0, index);
}

function childPath(parent: string, name: string): string {
  return parent.endsWith("\\") ? `${parent}${name}` : `${parent}\\${name}`;
}

function createDialogs(doc: Document, vfs?: Vfs): AppDialogs {
  const open = <T>(
    kind: "confirm" | "alert" | "prompt",
    options: ConfirmDialogOptions,
    defaultValue: string,
    resolve: (value: T) => void,
  ): void => {
    const classes = dialogClassNames(options.classPrefix);
    const previousFocus =
      doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
    const sequence = ++dialogSequence;
    const titleId = `${classes.dialog}-title-${sequence}`;
    const messageId = `${classes.dialog}-message-${sequence}`;

    const overlay = doc.createElement("div");
    overlay.className = classes.overlay;
    const dialog = doc.createElement("div");
    dialog.className = classes.dialog;
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", options.title ? titleId : messageId);

    if (options.title) {
      const title = doc.createElement("div");
      title.className = classes.title;
      title.id = titleId;
      title.textContent = options.title;
      dialog.append(title);
    }

    const message = doc.createElement("div");
    message.className = classes.message;
    message.id = messageId;
    message.textContent = options.message;
    dialog.append(message);

    let input: HTMLInputElement | null = null;
    if (kind === "prompt") {
      input = doc.createElement("input");
      input.type = "text";
      input.className = classes.input;
      input.value = defaultValue;
      input.setAttribute("aria-label", options.title ?? options.message);
      dialog.append(input);
    }

    const actions = doc.createElement("div");
    actions.className = classes.actions;

    let cancelButton: HTMLButtonElement | null = null;
    if (kind !== "alert") {
      cancelButton = doc.createElement("button");
      cancelButton.type = "button";
      cancelButton.className = `app-button ${classes.cancel}`;
      cancelButton.textContent = options.cancelLabel ?? t("common.cancel");
      actions.append(cancelButton);
    }

    const okButton = doc.createElement("button");
    okButton.type = "button";
    okButton.className = `app-button ${classes.ok}`;
    okButton.textContent = options.okLabel ?? t("common.ok");
    actions.append(okButton);
    dialog.append(actions);
    overlay.append(dialog);

    let settled = false;
    const finish = (value: T): void => {
      if (settled) {
        return;
      }
      settled = true;
      overlay.remove();
      if (previousFocus?.isConnected) {
        previousFocus.focus();
      }
      resolve(value);
    };

    const cancelValue: T = (
      kind === "confirm" ? false : kind === "prompt" ? null : undefined
    ) as T;
    const acceptValue = (): T => {
      if (kind === "prompt") {
        return (input?.value ?? "") as T;
      }
      return (kind === "confirm" ? true : undefined) as T;
    };

    cancelButton?.addEventListener("click", () => {
      finish(cancelValue);
    });
    okButton.addEventListener("click", () => {
      finish(acceptValue());
    });
    overlay.addEventListener("mousedown", (event) => {
      if (event.target === overlay) {
        finish(cancelValue);
      }
    });
    dialog.addEventListener("keydown", (event) => {
      trapDialogFocus(dialog, event);
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(cancelValue);
        return;
      }
      if (event.key === "Enter" && event.target === input) {
        event.preventDefault();
        event.stopPropagation();
        finish(acceptValue());
      }
    });

    (options.anchor ?? doc.body).append(overlay);
    (input ?? okButton).focus();
  };

  const openFileDialog = (
    mode: "open" | "save",
    options: FileDialogOptions,
    resolve: (value: string | null) => void,
  ): void => {
    const classes = dialogClassNames(options.classPrefix);
    const previousFocus =
      doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
    const sequence = ++dialogSequence;
    const titleId = `${classes.dialog}-title-${sequence}`;
    const messageId = `${classes.dialog}-message-${sequence}`;

    const overlay = doc.createElement("div");
    overlay.className = classes.overlay;
    const dialog = doc.createElement("div");
    dialog.className = classes.dialog;
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", titleId);

    const title = doc.createElement("div");
    title.className = classes.title;
    title.id = titleId;
    title.textContent =
      options.title ??
      (mode === "open"
        ? t("dialogs.file.openTitle")
        : t("dialogs.file.saveTitle"));
    const message = doc.createElement("div");
    message.className = classes.message;
    message.id = messageId;
    message.textContent = options.message ?? t("dialogs.file.message");
    dialog.append(title, message);

    const input = doc.createElement("input");
    input.type = "text";
    input.className = classes.input;
    input.spellcheck = false;
    input.setAttribute(
      "aria-label",
      options.pathAria ?? t("dialogs.file.pathAria"),
    );
    const browser = doc.createElement("div");
    browser.className = "deskweb-file-dialog-browser";
    const browserToolbar = doc.createElement("div");
    browserToolbar.className = "deskweb-file-dialog-browser-toolbar";
    const upButton = doc.createElement("button");
    upButton.type = "button";
    upButton.className = "app-button deskweb-file-dialog-up";
    upButton.textContent = t("dialogs.file.up");
    browserToolbar.append(upButton);
    const list = doc.createElement("div");
    list.className = "deskweb-file-dialog-list";
    browser.append(browserToolbar, list);
    const error = doc.createElement("div");
    error.className = classes.error;
    error.setAttribute("role", "alert");
    const actions = doc.createElement("div");
    actions.className = classes.actions;
    const cancelButton = doc.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = `app-button ${classes.cancel}`;
    cancelButton.textContent = t("common.cancel");
    const okButton = doc.createElement("button");
    okButton.type = "button";
    okButton.className = `app-button ${classes.ok}`;
    okButton.textContent =
      mode === "open" ? t("dialogs.file.open") : t("dialogs.file.save");
    actions.append(cancelButton, okButton);
    dialog.append(input, browser, error, actions);
    overlay.append(dialog);

    let currentDir = "c:\\";
    let settled = false;
    let busy = false;

    const finish = (value: string | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      overlay.remove();
      if (previousFocus?.isConnected) {
        previousFocus.focus();
      }
      resolve(value);
    };

    const renderDirectory = async (): Promise<void> => {
      list.replaceChildren();
      if (!vfs) {
        return;
      }
      const listed = await vfs.ls(currentDir);
      if (!listed.ok) {
        error.textContent = listed.error.message;
        return;
      }
      const entries = [...listed.value].sort((left, right) => {
        if (left.type !== right.type) {
          return left.type === "dir" ? -1 : 1;
        }
        return left.name.localeCompare(right.name);
      });
      if (entries.length === 0) {
        const empty = doc.createElement("div");
        empty.className = "deskweb-file-dialog-empty";
        empty.textContent = t("dialogs.file.empty");
        list.append(empty);
        return;
      }
      for (const entry of entries) {
        const entryPath = childPath(currentDir, entry.name);
        const button = doc.createElement("button");
        button.type = "button";
        button.className = "deskweb-file-dialog-entry";
        button.dataset["name"] = entry.name;
        button.dataset["type"] = entry.type;
        button.textContent = `${entry.type === "dir" ? "📁" : "📄"} ${entry.name}`;
        button.addEventListener("click", () => {
          if (entry.type === "dir") {
            currentDir = entryPath;
            input.value = currentDir;
            void renderDirectory();
          } else {
            input.value = entryPath;
          }
        });
        button.addEventListener("dblclick", () => {
          if (entry.type === "file") {
            input.value = entryPath;
            void accept();
          }
        });
        list.append(button);
      }
    };

    const accept = async (): Promise<void> => {
      if (busy || settled) {
        return;
      }
      const raw = input.value.trim();
      if (raw === "") {
        error.textContent = t("dialogs.file.pathEmpty");
        input.focus();
        return;
      }
      const normalized = normalizePathResult(raw, "c:\\");
      if (!normalized.ok) {
        error.textContent = normalized.error.message;
        input.focus();
        return;
      }
      const target = normalized.value;
      busy = true;
      try {
        if (vfs) {
          const stat = await vfs.stat(target);
          if (mode === "open") {
            if (!stat.ok) {
              error.textContent = t("dialogs.file.notFound");
              input.focus();
              return;
            }
            if (stat.value.type === "dir") {
              currentDir = target;
              input.value = currentDir;
              await renderDirectory();
              return;
            }
          } else if (stat.ok && stat.value.type === "dir") {
            error.textContent = t("dialogs.file.isDirectory");
            input.focus();
            return;
          }
        }
        // Return the typed path as-is (case preserved); applications
        // normalize it again for VFS operations.
        finish(raw);
      } finally {
        busy = false;
      }
    };

    cancelButton.addEventListener("click", () => {
      finish(null);
    });
    okButton.addEventListener("click", () => {
      void accept();
    });
    overlay.addEventListener("mousedown", (event) => {
      if (event.target === overlay) {
        finish(null);
      }
    });
    dialog.addEventListener("keydown", (event) => {
      trapDialogFocus(dialog, event);
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(null);
      } else if (event.key === "Enter" && event.target === input) {
        event.preventDefault();
        event.stopPropagation();
        void accept();
      }
    });
    upButton.addEventListener("click", () => {
      currentDir = parentPath(currentDir);
      input.value = currentDir;
      error.textContent = "";
      void renderDirectory();
    });

    const initialRaw = (options.startPath ?? "c:\\").trim() || "c:\\";
    const initial = normalizePathResult(initialRaw, "c:\\");
    const initialTarget = initial.ok ? initial.value : "c:\\";
    input.value = initialTarget;

    void (async () => {
      if (vfs) {
        const stat = await vfs.stat(initialTarget);
        if (stat.ok && stat.value.type === "dir") {
          currentDir = initialTarget;
        } else {
          currentDir = parentPath(initialTarget);
        }
      } else {
        currentDir = initialTarget.endsWith("\\")
          ? initialTarget
          : parentPath(initialTarget);
      }
      await renderDirectory();
    })();

    (options.anchor ?? doc.body).append(overlay);
    input.focus();
    input.select();
  };

  return {
    confirm: (options) =>
      new Promise<boolean>((resolve) => {
        open<boolean>("confirm", options, "", resolve);
      }),
    alert: (options) =>
      new Promise<void>((resolve) => {
        open<void>("alert", options, "", resolve);
      }),
    prompt: (options) =>
      new Promise<string | null>((resolve) => {
        open<string | null>(
          "prompt",
          options,
          options.defaultValue ?? "",
          resolve,
        );
      }),
    openFile: (options = {}) =>
      new Promise<string | null>((resolve) => {
        openFileDialog("open", options, resolve);
      }),
    saveFile: (options = {}) =>
      new Promise<string | null>((resolve) => {
        openFileDialog("save", options, resolve);
      }),
  };
}

/**
 * Build the service bundle for one application instance. The window manager
 * calls this for every created app; tests can pass an explicit Storage.
 */
export function createAppServices(
  appId: string,
  options: AppServicesOptions = {},
): AppServices {
  const doc = options.document ?? document;
  const store =
    options.storage === undefined ? defaultStorage() : options.storage;
  const prefix = profileKey(
    options.storageNamespace ?? `deskweb.app.${appId}.`,
    getActiveProfileId(store ?? undefined),
  );
  return {
    storage: createStorage(prefix, store),
    settings: createSettings(doc, store ?? undefined),
    dialogs: createDialogs(doc, options.vfs),
    bus: options.bus ?? kernelBus,
  };
}
