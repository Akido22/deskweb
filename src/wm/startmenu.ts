import { t } from "../i18n";
import type { AppDefinition } from "../kernel/apps";
import {
  SETTINGS_CHANGED_EVENT,
  changeSettings,
  isKnownAppId,
  loadSettings,
} from "../settings/store";
import { createAppIconElement } from "../ui/app-icons";
import { ContextMenu } from "./contextmenu";
import type { DesktopRecord } from "./desktops";

export interface StartMenuOptions {
  onOpenApp(appId: string): void;
  onCreateShortcut?(appId: string): void;
  onToggleMode(): void;
  onShutdown(): void;
  getModeLabel(): string;
  onOpenChange?(open: boolean): void;
  onRequestStartFocus?(): void;
  /** Shared menu owned by the WM; a private fallback is used when absent. */
  contextMenu?: ContextMenu;
  /** Runtime application list; built-ins keep their historical order. */
  getApps?(): Array<Pick<AppDefinition, "id" | "title"> & { icon?: string }>;
  /** Virtual desktops listed above the mode switch. */
  getDesktops?(): DesktopRecord[];
  getActiveDesktopId?(): string;
  onSwitchDesktop?(desktopId: string): void;
}

const START_APPS = [
  { appId: "notepad", labelKey: "app.notepad.title" },
  { appId: "calc", labelKey: "app.calc.title" },
  { appId: "fm", labelKey: "app.fm.title" },
  { appId: "paint", labelKey: "app.paint.title" },
  { appId: "terminal", labelKey: "app.terminal.title" },
  { appId: "settings", labelKey: "app.settings.title" },
  { appId: "search", labelKey: "app.search.title" },
  { appId: "taskmgr", labelKey: "app.taskmgr.title" },
  { appId: "clock", labelKey: "app.clock.title" },
  { appId: "recycle", labelKey: "app.recycle.title" },
];

interface StartMenuEntry {
  button: HTMLButtonElement;
  labelEl: HTMLSpanElement;
  label(): string;
}

/**
 * Start menu with maybe-filtered app launches, window mode toggle and
 * Shutdown. Apps can be pinned/unpinned through their context menu; the
 * change goes through the settings API so the taskbar updates live.
 */
export class StartMenu {
  readonly element: HTMLDivElement;
  private readonly menuEl: HTMLDivElement;
  private readonly win: Window | null;
  private readonly searchInput: HTMLInputElement;
  private readonly emptyState: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private readonly modeButton: HTMLButtonElement;
  private readonly desktopsEl: HTMLDivElement;
  private readonly contextMenu: ContextMenu;
  private readonly ownsContextMenu: boolean;
  private readonly entries: StartMenuEntry[] = [];
  private readonly appEntries: StartMenuEntry[] = [];
  private pinnedAppsKey = "";
  private visible = false;

  constructor(
    private readonly doc: Document,
    private readonly options: StartMenuOptions,
  ) {
    this.win = doc.defaultView;
    this.element = doc.createElement("div");
    this.element.className = "start-menu";
    this.element.id = "start-menu";
    this.element.hidden = true;
    // The popup is a labelled dialog: it contains a search field and a
    // footer besides the application commands, which a role="menu" container
    // cannot legally own. Only the command list below uses the menu role.
    this.element.setAttribute("role", "dialog");
    this.element.setAttribute("aria-label", t("start.aria"));

    this.menuEl = doc.createElement("div");
    this.menuEl.className = "start-menu-list";
    this.menuEl.setAttribute("role", "menu");
    this.menuEl.setAttribute("aria-label", t("start.items.aria"));

    this.searchInput = doc.createElement("input");
    this.searchInput.type = "search";
    this.searchInput.className = "start-menu-search";
    this.searchInput.autocomplete = "off";
    this.searchInput.spellcheck = false;
    this.searchInput.setAttribute("aria-label", t("start.search.aria"));
    this.searchInput.placeholder = t("start.search.placeholder");
    this.searchInput.addEventListener("input", () => {
      this.applyFilter();
    });
    this.element.append(this.searchInput, this.menuEl);

    this.desktopsEl = doc.createElement("div");
    this.desktopsEl.className = "start-menu-desktops";
    this.desktopsEl.setAttribute("role", "group");
    this.desktopsEl.hidden = true;
    this.menuEl.append(this.desktopsEl);
    this.renderAppItems();

    this.menuEl.append(this.createSeparator());

    this.modeButton = this.createItem(() =>
      t("start.mode", { mode: this.options.getModeLabel() }),
    );
    this.modeButton.dataset["action"] = "mode";
    this.modeButton.addEventListener("click", () => {
      this.options.onToggleMode();
      this.updateModeLabel();
      this.close();
    });
    this.menuEl.append(this.modeButton);

    const aboutButton = this.createItem(() => t("start.about"));
    aboutButton.dataset["appId"] = "about";
    aboutButton.addEventListener("click", () => {
      this.options.onOpenApp("about");
      this.close();
    });
    this.menuEl.append(aboutButton);

    this.menuEl.append(this.createSeparator());

    const shutdownButton = this.createItem(() => t("start.shutdown"));
    shutdownButton.dataset["action"] = "shutdown";
    shutdownButton.addEventListener("click", () => {
      this.options.onShutdown();
      this.close();
    });
    this.menuEl.append(shutdownButton);

    this.emptyState = doc.createElement("div");
    this.emptyState.className = "start-menu-empty";
    this.emptyState.textContent = t("start.noMatches");
    this.emptyState.setAttribute("role", "status");
    this.emptyState.hidden = true;
    this.element.append(this.emptyState);

    this.hint = doc.createElement("div");
    this.hint.className = "start-menu-hint";
    this.hint.textContent = t("start.hint");
    this.hint.title = t("start.hint.title");
    this.element.append(this.hint);

    this.ownsContextMenu = !options.contextMenu;
    this.contextMenu = options.contextMenu ?? new ContextMenu(doc);
    if (this.ownsContextMenu) {
      this.element.append(this.contextMenu.element);
    }
    this.element.addEventListener("contextmenu", this.handleContextMenu);
    this.win?.addEventListener(
      SETTINGS_CHANGED_EVENT,
      this.handleSettingsChanged,
    );

    this.pinnedAppsKey = loadSettings().pinnedApps.join("|");
    this.refreshLabels();
  }

  isOpen(): boolean {
    return this.visible;
  }

  toggle(): void {
    if (this.visible) {
      this.close();
    } else {
      this.open();
    }
  }

  open(): void {
    if (this.visible) {
      return;
    }
    this.visible = true;
    this.element.hidden = false;
    this.searchInput.value = "";
    this.updateModeLabel();
    this.doc.addEventListener("click", this.handleDocumentClick);
    this.doc.addEventListener("keydown", this.handleKeyDown);
    this.options.onOpenChange?.(true);
    this.focusItemAt(0);
  }

  close(): void {
    if (!this.visible) {
      return;
    }
    const focusWasInside = this.element.contains(this.doc.activeElement);
    this.visible = false;
    this.element.hidden = true;
    this.contextMenu.close();
    this.searchInput.value = "";
    this.applyFilter();
    this.doc.removeEventListener("click", this.handleDocumentClick);
    this.doc.removeEventListener("keydown", this.handleKeyDown);
    this.options.onOpenChange?.(false);
    if (focusWasInside) {
      this.options.onRequestStartFocus?.();
    }
  }

  updateModeLabel(): void {
    this.refreshLabels();
  }

  /** Recompose every label from the current language and settings. */
  refreshLabels(): void {
    this.element.setAttribute("aria-label", t("start.aria"));
    this.searchInput.setAttribute("aria-label", t("start.search.aria"));
    this.searchInput.placeholder = t("start.search.placeholder");
    this.emptyState.textContent = t("start.noMatches");
    this.hint.textContent = t("start.hint");
    this.hint.title = t("start.hint.title");
    for (const entry of this.entries) {
      entry.labelEl.textContent = entry.label();
    }
    this.refreshDesktops();
    this.applyFilter();
  }

  /** Redraw the desktop list (called by the WM when desktops change). */
  refreshDesktops(): void {
    const desktops = this.options.getDesktops?.() ?? [];
    const activeId = this.options.getActiveDesktopId?.();
    this.desktopsEl.replaceChildren();
    if (desktops.length <= 1) {
      this.desktopsEl.hidden = true;
      return;
    }
    const label = this.doc.createElement("div");
    label.className = "start-menu-desktops-label";
    label.textContent = t("start.desktops");
    this.desktopsEl.append(label);
    for (const desktop of desktops) {
      const button = this.createItem(() => desktop.name);
      button.classList.add("start-menu-desktop");
      button.dataset["desktopId"] = desktop.id;
      const active = desktop.id === activeId;
      button.classList.toggle("start-menu-desktop-active", active);
      button.setAttribute("aria-current", active ? "true" : "false");
      button.textContent = `${active ? "● " : "○ "}${desktop.name}`;
      button.addEventListener("click", () => {
        this.options.onSwitchDesktop?.(desktop.id);
        this.close();
      });
      this.desktopsEl.append(button);
    }
    this.desktopsEl.hidden = this.searchInput.value.trim() !== "";
  }

  /** Rebuild the application list after runtime install/update/enable changes. */
  refreshApps(): void {
    this.renderAppItems();
    this.applyFilter();
  }

  dispose(): void {
    this.close();
    this.win?.removeEventListener(
      SETTINGS_CHANGED_EVENT,
      this.handleSettingsChanged,
    );
    this.element.removeEventListener("contextmenu", this.handleContextMenu);
    if (this.ownsContextMenu) {
      this.contextMenu.dispose();
    }
    this.element.remove();
  }

  private readonly handleSettingsChanged = (): void => {
    this.refreshLabels();
    const pinnedAppsKey = loadSettings().pinnedApps.join("|");
    if (pinnedAppsKey !== this.pinnedAppsKey && this.contextMenu.isOpen()) {
      this.contextMenu.close();
    }
    this.pinnedAppsKey = pinnedAppsKey;
  };

  private renderAppItems(): void {
    for (const entry of this.appEntries) {
      const index = this.entries.indexOf(entry);
      if (index >= 0) {
        this.entries.splice(index, 1);
      }
      entry.button.remove();
    }
    this.appEntries.length = 0;

    const definitions = this.options.getApps?.();
    const appItems: Array<{
      appId: string;
      fallbackIcon: string;
      label: () => string;
    }> = [];
    for (const item of START_APPS) {
      const definition = definitions?.find(
        (candidate) => candidate.id === item.appId,
      );
      if (definitions && !definition) {
        continue;
      }
      appItems.push({
        appId: item.appId,
        fallbackIcon: definition?.icon ?? "",
        label: () => t(item.labelKey),
      });
    }
    if (definitions) {
      for (const definition of definitions) {
        const isBuiltin =
          definition.id === "about" ||
          START_APPS.some((item) => item.appId === definition.id);
        if (isBuiltin) {
          continue;
        }
        appItems.push({
          appId: definition.id,
          fallbackIcon: definition.icon ?? "",
          label: () => definition.title,
        });
      }
    }
    for (const item of appItems) {
      const before = this.entries.length;
      const button = this.createItem(item.label, {
        appId: item.appId,
        fallbackIcon: item.fallbackIcon,
      });
      button.dataset["appId"] = item.appId;
      button.addEventListener("click", () => {
        this.options.onOpenApp(item.appId);
        this.close();
      });
      this.menuEl.insertBefore(button, this.desktopsEl);
      const entry = this.entries[before];
      if (entry) {
        this.appEntries.push(entry);
      }
    }
  }

  private readonly handleDocumentClick = (event: MouseEvent): void => {
    const target = event.target;
    if (target instanceof Node && this.element.contains(target)) {
      return;
    }
    this.close();
  };

  private readonly handleContextMenu = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const item = target.closest<HTMLButtonElement>(".start-menu-item");
    if (!item || !this.element.contains(item)) {
      return;
    }
    const appId = item.dataset["appId"];
    if (!appId || !isKnownAppId(appId)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const pinned = loadSettings().pinnedApps.includes(appId);
    const itemName =
      item.querySelector<HTMLElement>(".start-menu-label")?.textContent ??
      appId;
    this.contextMenu.show(
      [
        {
          label: pinned ? t("start.unpin") : t("start.pin"),
          action: "toggle-pin",
        },
        {
          label: t("start.createShortcut"),
          action: "create-shortcut",
        },
      ],
      event.clientX,
      event.clientY,
      (action) => {
        if (action === "toggle-pin") {
          this.togglePin(appId);
        } else if (action === "create-shortcut") {
          this.options.onCreateShortcut?.(appId);
          this.close();
        }
      },
      {
        ariaLabel: t("start.itemMenu.aria", { name: itemName }),
        onFocusFallback: () => this.options.onRequestStartFocus?.(),
      },
    );
  };

  private togglePin(appId: string): void {
    if (!isKnownAppId(appId)) {
      return;
    }
    const current = loadSettings().pinnedApps;
    const next = current.includes(appId)
      ? current.filter((id) => id !== appId)
      : [...current, appId];
    changeSettings({ pinnedApps: next }, this.doc);
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      this.close();
      return;
    }

    const target = event.target;
    if (!(target instanceof Node) || !this.element.contains(target)) {
      return;
    }

    if (target !== this.searchInput) {
      const printable =
        event.key.length === 1 &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey;
      if (printable) {
        // Start typing while navigating: move the character into the search
        // field so the filtered list follows the user's input.
        event.preventDefault();
        this.searchInput.focus();
        this.searchInput.value += event.key;
        this.applyFilter();
        return;
      }
    } else if (event.key === "Enter") {
      const first = this.menuItems()[0];
      if (first) {
        event.preventDefault();
        first.click();
      }
      return;
    } else if (event.key === "Home" || event.key === "End") {
      // Keep caret navigation inside the search field.
      return;
    }

    const items = this.menuItems();
    if (items.length === 0) {
      return;
    }
    const active = this.doc.activeElement;
    const current =
      active instanceof HTMLButtonElement ? items.indexOf(active) : -1;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      this.focusItemAt(current < 0 ? 0 : (current + 1) % items.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      this.focusItemAt(
        current < 0
          ? items.length - 1
          : (current - 1 + items.length) % items.length,
      );
    } else if (event.key === "Home") {
      event.preventDefault();
      this.focusItemAt(0);
    } else if (event.key === "End") {
      event.preventDefault();
      this.focusItemAt(items.length - 1);
    }
  };

  private applyFilter(): void {
    const query = this.searchInput.value.trim().toLocaleLowerCase();
    let anyVisible = false;
    for (const entry of this.entries) {
      const label = (entry.button.textContent ?? "").toLocaleLowerCase();
      const matches = query === "" || label.includes(query);
      entry.button.hidden = !matches;
      if (matches) {
        anyVisible = true;
      }
    }
    this.desktopsEl.hidden =
      query !== "" || (this.options.getDesktops?.().length ?? 0) <= 1;
    this.emptyState.hidden = anyVisible;
    this.updateSeparators();
  }

  private updateSeparators(): void {
    const children = Array.from(this.menuEl.children);
    for (let index = 0; index < children.length; index += 1) {
      const child = children[index];
      if (
        !(child instanceof HTMLElement) ||
        !child.classList.contains("start-menu-separator")
      ) {
        continue;
      }
      let before = false;
      let after = false;
      for (let i = index - 1; i >= 0; i -= 1) {
        const candidate = children[i];
        if (
          candidate instanceof HTMLElement &&
          candidate.classList.contains("start-menu-item") &&
          !candidate.hidden
        ) {
          before = true;
          break;
        }
      }
      for (let i = index + 1; i < children.length; i += 1) {
        const candidate = children[i];
        if (
          candidate instanceof HTMLElement &&
          candidate.classList.contains("start-menu-item") &&
          !candidate.hidden
        ) {
          after = true;
          break;
        }
      }
      child.hidden = !(before && after);
    }
  }

  private menuItems(): HTMLButtonElement[] {
    return Array.from(
      this.element.querySelectorAll<HTMLButtonElement>(".start-menu-item"),
    ).filter((item) => !item.disabled && !item.hidden);
  }

  private focusItemAt(index: number): void {
    this.menuItems()[index]?.focus();
  }

  private createItem(
    label: () => string,
    icon?: { appId: string; fallbackIcon: string },
  ): HTMLButtonElement {
    const button = this.doc.createElement("button");
    button.type = "button";
    button.className = "start-menu-item";
    button.tabIndex = -1;
    button.setAttribute("role", "menuitem");
    const labelEl = this.doc.createElement("span");
    labelEl.className = "start-menu-label";
    labelEl.textContent = label();
    if (icon) {
      const iconEl = createAppIconElement(
        this.doc,
        icon.appId,
        icon.fallbackIcon,
        "start-menu-item-icon",
        16,
      );
      button.append(iconEl, labelEl);
    } else {
      button.append(labelEl);
    }
    this.entries.push({ button, labelEl, label });
    return button;
  }

  private createSeparator(): HTMLDivElement {
    const separator = this.doc.createElement("div");
    separator.className = "start-menu-separator";
    separator.setAttribute("role", "separator");
    return separator;
  }
}
