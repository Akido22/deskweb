import { SETTINGS_CHANGED_EVENT, loadSettings } from "../settings/store";
import { t } from "../i18n";
import { formatTaskbarClock } from "../settings/time";
import { createAppIconElement } from "../ui/app-icons";
import { createIconElement } from "./window";
import type { DesktopRecord } from "./desktops";

export interface TaskbarAppInfo {
  title: string;
  icon: string;
}

export interface TaskbarOptions {
  onStart(): void;
  onWindowClick(windowId: string): void;
  onWindowContextMenu(windowId: string, x: number, y: number): void;
  onTaskbarContextMenu(x: number, y: number): void;
  onMinimizeAll(): void;
  /** Open a pinned application through the normal WM path. */
  onOpenApp?(appId: string): void;
  /** Localised title/icon of an application from the registry. */
  getApp?(appId: string): TaskbarAppInfo | undefined;
  /** Virtual desktops shown as quick-switch buttons. */
  getDesktops?(): DesktopRecord[];
  getActiveDesktopId?(): string;
  onSwitchDesktop?(desktopId: string): void;
}

/**
 * Bottom taskbar: Start button, pinned-app quick launch buttons, one button
 * per open window, a minimize-all toggle, and the HH:MM clock.
 */
export class Taskbar {
  readonly element: HTMLDivElement;
  private readonly startButton: HTMLButtonElement;
  private readonly pinnedEl: HTMLDivElement;
  private readonly windowsEl: HTMLDivElement;
  private readonly desktopsEl: HTMLDivElement;
  private readonly minimizeAllButton: HTMLButtonElement;
  private readonly clockEl: HTMLDivElement;
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly clockTimer: ReturnType<typeof setInterval>;

  constructor(
    private readonly doc: Document,
    private readonly options: TaskbarOptions,
  ) {
    this.element = doc.createElement("div");
    this.element.className = "wm-taskbar";
    this.applyCompactMode();

    this.startButton = doc.createElement("button");
    this.startButton.type = "button";
    this.startButton.className = "taskbar-start";
    this.startButton.textContent = t("taskbar.start");
    this.startButton.title = t("taskbar.start.title");
    this.startButton.setAttribute("aria-label", t("taskbar.start.aria"));
    this.startButton.setAttribute("aria-haspopup", "menu");
    this.startButton.setAttribute("aria-controls", "start-menu");
    this.startButton.setAttribute("aria-expanded", "false");
    this.startButton.addEventListener("click", (event) => {
      event.stopPropagation();
      this.options.onStart();
    });

    this.pinnedEl = doc.createElement("div");
    this.pinnedEl.className = "taskbar-pinned";
    this.pinnedEl.setAttribute("role", "group");
    this.pinnedEl.setAttribute("aria-label", t("taskbar.pinned.aria"));
    this.pinnedEl.hidden = true;

    this.windowsEl = doc.createElement("div");
    this.windowsEl.className = "taskbar-windows";
    this.windowsEl.setAttribute("role", "group");
    this.windowsEl.setAttribute("aria-label", t("taskbar.windows.aria"));

    this.desktopsEl = doc.createElement("div");
    this.desktopsEl.className = "taskbar-desktops";
    this.desktopsEl.setAttribute("role", "group");
    this.desktopsEl.setAttribute("aria-label", t("taskbar.desktops.aria"));

    this.minimizeAllButton = doc.createElement("button");
    this.minimizeAllButton.type = "button";
    this.minimizeAllButton.className = "taskbar-minimize-all";
    this.minimizeAllButton.textContent = "▁";
    this.minimizeAllButton.setAttribute("aria-pressed", "false");
    this.minimizeAllButton.addEventListener("click", (event) => {
      event.stopPropagation();
      this.options.onMinimizeAll();
    });
    this.setMinimizeAllActive(false);

    this.clockEl = doc.createElement("div");
    this.clockEl.className = "taskbar-clock";
    this.clockEl.title = t("taskbar.clock");

    this.element.addEventListener("contextmenu", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      if (
        target.closest(
          ".taskbar-window-button, .taskbar-start, .taskbar-minimize-all, .taskbar-clock, .taskbar-pinned-button",
        )
      ) {
        return;
      }
      event.preventDefault();
      this.options.onTaskbarContextMenu(event.clientX, event.clientY);
    });

    this.element.append(
      this.startButton,
      this.pinnedEl,
      this.windowsEl,
      this.desktopsEl,
      this.minimizeAllButton,
      this.clockEl,
    );
    this.renderPinned();
    this.renderDesktops();
    this.updateClock();
    this.clockTimer = setInterval(() => {
      this.updateClock();
    }, 30_000);
    this.doc.defaultView?.addEventListener(
      SETTINGS_CHANGED_EVENT,
      this.handleSettingsChanged,
    );
  }

  private readonly handleSettingsChanged = (): void => {
    this.refreshLabels();
    this.updateClock();
  };

  /** Recompose every label and the pinned list from current language/settings. */
  refreshLabels(): void {
    this.applyCompactMode();
    this.startButton.textContent = t("taskbar.start");
    this.startButton.title = t("taskbar.start.title");
    this.startButton.setAttribute("aria-label", t("taskbar.start.aria"));
    this.windowsEl.setAttribute("aria-label", t("taskbar.windows.aria"));
    this.pinnedEl.setAttribute("aria-label", t("taskbar.pinned.aria"));
    this.clockEl.title = t("taskbar.clock");
    this.setMinimizeAllActive(
      this.minimizeAllButton.classList.contains("taskbar-minimize-all-active"),
    );
    this.renderPinned();
    this.renderDesktops();
  }

  /** Redraw the desktop quick-switch buttons. */
  refreshDesktops(): void {
    this.renderDesktops();
  }

  private applyCompactMode(): void {
    this.element.classList.toggle(
      "wm-taskbar-compact",
      loadSettings().compactTaskbar,
    );
  }

  private renderDesktops(): void {
    const desktops = this.options.getDesktops?.() ?? [];
    const activeId = this.options.getActiveDesktopId?.();
    this.desktopsEl.replaceChildren();
    this.desktopsEl.hidden = desktops.length <= 1;
    for (const desktop of desktops) {
      const button = this.doc.createElement("button");
      button.type = "button";
      button.className = "taskbar-desktop-button";
      button.dataset["desktopId"] = desktop.id;
      button.textContent = desktop.name;
      button.title = t("taskbar.desktop.title", { name: desktop.name });
      button.setAttribute(
        "aria-label",
        t("taskbar.desktop.switch", { name: desktop.name }),
      );
      const active = desktop.id === activeId;
      button.classList.toggle("taskbar-desktop-active", active);
      button.setAttribute("aria-pressed", String(active));
      button.addEventListener("click", () => {
        this.options.onSwitchDesktop?.(desktop.id);
      });
      this.desktopsEl.append(button);
    }
  }

  private renderPinned(): void {
    this.pinnedEl.replaceChildren();
    const pinned = loadSettings().pinnedApps;
    let rendered = 0;
    for (const appId of pinned) {
      const app = this.options.getApp?.(appId);
      if (!app) {
        continue;
      }
      const button = this.doc.createElement("button");
      button.type = "button";
      button.className = "taskbar-pinned-button";
      button.dataset["appId"] = appId;
      button.title = app.title;
      button.setAttribute(
        "aria-label",
        t("taskbar.pinned.open", { name: app.title }),
      );
      const iconEl = createAppIconElement(
        this.doc,
        appId,
        app.icon,
        "taskbar-pinned-icon",
        16,
      );
      const titleEl = this.doc.createElement("span");
      titleEl.className = "taskbar-pinned-label";
      titleEl.textContent = app.title;
      button.append(iconEl, titleEl);
      button.addEventListener("click", () => {
        this.options.onOpenApp?.(appId);
      });
      this.pinnedEl.append(button);
      rendered += 1;
    }
    this.pinnedEl.hidden = rendered === 0;
  }

  addWindow(
    windowId: string,
    title: string,
    icon: string,
    appId?: string,
  ): void {
    if (this.buttons.has(windowId)) {
      return;
    }
    const button = this.doc.createElement("button");
    button.type = "button";
    button.className = "taskbar-window-button";
    button.dataset["windowId"] = windowId;
    button.title = title;
    button.setAttribute("aria-label", title);

    const iconEl = appId
      ? createAppIconElement(this.doc, appId, icon, "taskbar-window-icon", 16)
      : createIconElement(this.doc, icon, "taskbar-window-icon");
    const titleEl = this.doc.createElement("span");
    titleEl.className = "taskbar-window-title";
    titleEl.textContent = title;
    button.append(iconEl, titleEl);

    button.addEventListener("click", () => {
      this.options.onWindowClick(windowId);
    });
    button.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.options.onWindowContextMenu(windowId, event.clientX, event.clientY);
    });
    this.buttons.set(windowId, button);
    this.windowsEl.append(button);
  }

  removeWindow(windowId: string): void {
    const button = this.buttons.get(windowId);
    if (!button) {
      return;
    }
    button.remove();
    this.buttons.delete(windowId);
  }

  updateWindowTitle(windowId: string, title: string): void {
    const button = this.buttons.get(windowId);
    if (!button) {
      return;
    }
    button.title = title;
    button.setAttribute("aria-label", title);
    const titleElement = button.querySelector<HTMLElement>(
      ".taskbar-window-title",
    );
    if (titleElement) {
      titleElement.textContent = title;
    }
  }

  setActive(windowId: string | null): void {
    for (const [id, button] of this.buttons) {
      const active = id === windowId;
      button.classList.toggle("taskbar-window-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
  }

  setMinimizeAllActive(active: boolean): void {
    const label = active ? t("taskbar.restoreAll") : t("taskbar.minimizeAll");
    this.minimizeAllButton.title = label;
    this.minimizeAllButton.setAttribute("aria-label", label);
    this.minimizeAllButton.setAttribute("aria-pressed", String(active));
    this.minimizeAllButton.classList.toggle(
      "taskbar-minimize-all-active",
      active,
    );
  }

  setStartExpanded(expanded: boolean): void {
    this.startButton.setAttribute("aria-expanded", String(expanded));
  }

  focusStart(): void {
    this.startButton.focus();
  }

  updateClock(): void {
    this.clockEl.textContent = formatTaskbarClock(
      new Date(),
      loadSettings().clock24,
    );
  }

  dispose(): void {
    clearInterval(this.clockTimer);
    this.doc.defaultView?.removeEventListener(
      SETTINGS_CHANGED_EVENT,
      this.handleSettingsChanged,
    );
    this.buttons.clear();
    this.element.remove();
  }
}
