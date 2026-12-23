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

export interface ConfirmDialogOptions {
  title?: string;
  message: string;
  okLabel?: string;
  cancelLabel?: string;
}

export interface AlertDialogOptions {
  title?: string;
  message: string;
  okLabel?: string;
}

export interface PromptDialogOptions {
  title?: string;
  message: string;
  defaultValue?: string;
  okLabel?: string;
  cancelLabel?: string;
}

/** Promise-based modal dialogs owned by the host. */
export interface AppDialogs {
  confirm(options: ConfirmDialogOptions): Promise<boolean>;
  alert(options: AlertDialogOptions): Promise<void>;
  prompt(options: PromptDialogOptions): Promise<string | null>;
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

function createDialogs(doc: Document): AppDialogs {
  const open = <T>(
    kind: "confirm" | "alert" | "prompt",
    options: ConfirmDialogOptions,
    defaultValue: string,
    resolve: (value: T) => void,
  ): void => {
    const previousFocus =
      doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
    const sequence = ++dialogSequence;
    const titleId = `deskweb-dialog-title-${sequence}`;
    const messageId = `deskweb-dialog-message-${sequence}`;

    const overlay = doc.createElement("div");
    overlay.className = "deskweb-dialog-overlay";
    const dialog = doc.createElement("div");
    dialog.className = "deskweb-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", options.title ? titleId : messageId);

    if (options.title) {
      const title = doc.createElement("div");
      title.className = "deskweb-dialog-title";
      title.id = titleId;
      title.textContent = options.title;
      dialog.append(title);
    }

    const message = doc.createElement("div");
    message.className = "deskweb-dialog-message";
    message.id = messageId;
    message.textContent = options.message;
    dialog.append(message);

    let input: HTMLInputElement | null = null;
    if (kind === "prompt") {
      input = doc.createElement("input");
      input.type = "text";
      input.className = "deskweb-dialog-input";
      input.value = defaultValue;
      input.setAttribute("aria-label", options.message);
      dialog.append(input);
    }

    const actions = doc.createElement("div");
    actions.className = "deskweb-dialog-actions";

    let cancelButton: HTMLButtonElement | null = null;
    if (kind !== "alert") {
      cancelButton = doc.createElement("button");
      cancelButton.type = "button";
      cancelButton.className = "app-button deskweb-dialog-cancel";
      cancelButton.textContent = options.cancelLabel ?? t("common.cancel");
      actions.append(cancelButton);
    }

    const okButton = doc.createElement("button");
    okButton.type = "button";
    okButton.className = "app-button deskweb-dialog-ok";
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

    doc.body.append(overlay);
    (input ?? okButton).focus();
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
    dialogs: createDialogs(doc),
    bus: options.bus ?? kernelBus,
  };
}
