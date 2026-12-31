import type { AppDefinition } from "../kernel/apps";
import { t } from "../i18n";
import { createAppIconElement, createPixelIconElement } from "../ui/app-icons";

export type ProgramGroupId = "main" | "accessories" | "games";

export interface ProgramManagerWindow {
  windowId: string;
  appId: string;
  title: string;
  icon: string;
}

export interface ProgramManagerOptions {
  getApps(): Array<Pick<AppDefinition, "id" | "title" | "icon">>;
  getMinimizedWindows(): ProgramManagerWindow[];
  onOpenApp(appId: string): void;
  onRestoreWindow(windowId: string): void;
}

interface ProgramGroupDefinition {
  id: ProgramGroupId;
  labelKey: string;
  iconId: string;
  apps: readonly string[];
}

/** Built-in groups; Calculator is the only game-like built-in app for now. */
export const PROGRAM_GROUPS: readonly ProgramGroupDefinition[] = [
  {
    id: "main",
    labelKey: "pm.group.main",
    iconId: "group-main",
    apps: [
      "fm",
      "terminal",
      "settings",
      "about",
      "search",
      "recycle",
      "taskmgr",
    ],
  },
  {
    id: "accessories",
    labelKey: "pm.group.accessories",
    iconId: "group-accessories",
    apps: ["notepad", "paint", "media", "clock"],
  },
  {
    id: "games",
    labelKey: "pm.group.games",
    iconId: "group-games",
    apps: ["calc"],
  },
];

function focusKeyOf(element: Element | null): string | null {
  return element instanceof HTMLElement
    ? (element.dataset["pmFocus"] ?? null)
    : null;
}

/**
 * Windows 3.11 Program Manager shell surface: three program groups, a group
 * window with application icons, and the minimized applications bar. It is
 * rendered below normal WM windows and above the hidden desktop icons.
 */
export class ProgramManager {
  readonly element: HTMLDivElement;
  private readonly titlebar: HTMLDivElement;
  private readonly titleText: HTMLSpanElement;
  private readonly groupsEl: HTMLDivElement;
  private readonly groupWindow: HTMLDivElement;
  private readonly groupTitlebar: HTMLDivElement;
  private readonly groupTitle: HTMLSpanElement;
  private readonly groupClose: HTMLButtonElement;
  private readonly groupAppsEl: HTMLDivElement;
  private readonly minimizedEl: HTMLDivElement;
  private openGroupId: ProgramGroupId | null = null;
  private selectedGroupId: ProgramGroupId | null = null;

  constructor(
    private readonly doc: Document,
    private readonly options: ProgramManagerOptions,
  ) {
    this.element = doc.createElement("div");
    this.element.className = "program-manager";
    this.element.hidden = true;
    this.element.setAttribute("role", "region");
    this.element.setAttribute("aria-label", t("pm.title"));

    this.titlebar = doc.createElement("div");
    this.titlebar.className = "pm-titlebar";
    const titleIcon = createPixelIconElement(
      doc,
      "group-main",
      "🗂️",
      "pm-title-icon",
      16,
    );
    this.titleText = doc.createElement("span");
    this.titleText.className = "pm-title";
    this.titlebar.append(titleIcon, this.titleText);

    this.groupsEl = doc.createElement("div");
    this.groupsEl.className = "pm-groups";
    this.groupsEl.setAttribute("role", "group");
    this.groupsEl.setAttribute("aria-label", t("pm.groups.aria"));

    this.groupWindow = doc.createElement("div");
    this.groupWindow.id = "pm-group-window";
    this.groupWindow.className = "pm-group-window";
    this.groupWindow.setAttribute("role", "group");
    this.groupWindow.hidden = true;
    this.groupWindow.setAttribute("aria-controls", "pm-group-apps");
    this.groupTitlebar = doc.createElement("div");
    this.groupTitlebar.className = "pm-group-titlebar";
    this.groupTitle = doc.createElement("span");
    this.groupTitle.className = "pm-group-title";
    this.groupClose = doc.createElement("button");
    this.groupClose.type = "button";
    this.groupClose.className = "pm-group-close";
    this.groupClose.dataset["pmFocus"] = "close-group";
    this.groupClose.textContent = "X";
    this.groupClose.addEventListener("click", () => {
      this.closeGroup();
    });
    this.groupTitlebar.append(this.groupTitle, this.groupClose);
    this.groupAppsEl = doc.createElement("div");
    this.groupAppsEl.id = "pm-group-apps";
    this.groupAppsEl.className = "pm-app-grid";
    this.groupWindow.append(this.groupTitlebar, this.groupAppsEl);
    this.groupWindow.addEventListener("keydown", this.handleGroupKeyDown);

    this.minimizedEl = doc.createElement("div");
    this.minimizedEl.className = "pm-minimized";
    this.minimizedEl.setAttribute("role", "group");
    this.minimizedEl.setAttribute("aria-label", t("pm.minimized.aria"));
    this.minimizedEl.hidden = true;

    this.element.append(
      this.titlebar,
      this.groupsEl,
      this.groupWindow,
      this.minimizedEl,
    );
    this.refreshLabels();
  }

  isEnabled(): boolean {
    return !this.element.hidden;
  }

  setEnabled(enabled: boolean): void {
    if (this.element.hidden === !enabled) {
      return;
    }
    this.element.hidden = !enabled;
    if (!enabled) {
      this.openGroupId = null;
      this.selectedGroupId = null;
      this.groupWindow.hidden = true;
      this.groupAppsEl.replaceChildren();
    } else {
      this.refreshLabels();
    }
  }

  refreshLabels(): void {
    const active = this.doc.activeElement;
    const focusKey = this.element.contains(active) ? focusKeyOf(active) : null;
    this.element.setAttribute("aria-label", t("pm.title"));
    this.titleText.textContent = t("pm.title");
    this.groupsEl.setAttribute("aria-label", t("pm.groups.aria"));
    this.minimizedEl.setAttribute("aria-label", t("pm.minimized.aria"));
    this.renderGroups();
    this.renderOpenGroup();
    this.renderMinimized();
    if (focusKey) {
      const target = Array.from(
        this.element.querySelectorAll<HTMLElement>("[data-pm-focus]"),
      ).find((element) => element.dataset["pmFocus"] === focusKey);
      target?.focus({ preventScroll: true });
    }
  }

  private renderGroups(): void {
    this.groupsEl.replaceChildren();
    for (const group of PROGRAM_GROUPS) {
      const button = this.doc.createElement("button");
      button.type = "button";
      button.className = "pm-group";
      button.dataset["groupId"] = group.id;
      button.dataset["pmFocus"] = `group-${group.id}`;
      button.setAttribute("aria-controls", "pm-group-window");
      button.setAttribute(
        "aria-expanded",
        String(this.openGroupId === group.id),
      );
      const name = t(group.labelKey);
      button.setAttribute("aria-label", t("pm.openGroup", { name }));
      const icon = createPixelIconElement(
        this.doc,
        group.iconId,
        "🗂️",
        "pm-group-icon",
        32,
      );
      const label = this.doc.createElement("span");
      label.className = "pm-group-label";
      label.textContent = name;
      button.append(icon, label);
      if (this.selectedGroupId === group.id) {
        button.classList.add("pm-group-selected");
      }
      button.addEventListener("click", () => {
        this.selectedGroupId = group.id;
        this.updateGroupSelection();
      });
      button.addEventListener("dblclick", () => {
        this.openGroup(group.id);
      });
      button.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          this.openGroup(group.id);
        } else if (
          event.key === "ArrowRight" ||
          event.key === "ArrowDown" ||
          event.key === "ArrowLeft" ||
          event.key === "ArrowUp"
        ) {
          event.preventDefault();
          this.moveGroupFocus(
            group.id,
            event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1,
          );
        }
      });
      this.groupsEl.append(button);
    }
  }

  private moveGroupFocus(current: ProgramGroupId, direction: 1 | -1): void {
    const buttons = Array.from(
      this.groupsEl.querySelectorAll<HTMLButtonElement>(".pm-group"),
    );
    const index = buttons.findIndex(
      (button) => button.dataset["groupId"] === current,
    );
    const next = (index + direction + buttons.length) % buttons.length;
    const target = buttons[next];
    if (target) {
      this.selectedGroupId = target.dataset["groupId"] as ProgramGroupId;
      this.updateGroupSelection();
      target.focus({ preventScroll: true });
    }
  }

  private updateGroupSelection(): void {
    for (const button of Array.from(
      this.groupsEl.querySelectorAll<HTMLButtonElement>(".pm-group"),
    )) {
      const groupId = button.dataset["groupId"];
      button.classList.toggle(
        "pm-group-selected",
        groupId === this.selectedGroupId,
      );
      button.setAttribute(
        "aria-expanded",
        String(groupId === this.openGroupId),
      );
    }
  }

  private openGroup(groupId: ProgramGroupId): void {
    this.openGroupId = groupId;
    this.selectedGroupId = groupId;
    this.updateGroupSelection();
    this.renderOpenGroup();
    this.groupAppsEl
      .querySelector<HTMLButtonElement>(".pm-app")
      ?.focus({ preventScroll: true });
  }

  private closeGroup(): void {
    const previous = this.openGroupId;
    this.openGroupId = null;
    this.groupWindow.hidden = true;
    this.groupAppsEl.replaceChildren();
    this.updateGroupSelection();
    if (previous) {
      this.groupsEl
        .querySelector<HTMLButtonElement>(`[data-group-id="${previous}"]`)
        ?.focus({ preventScroll: true });
    }
  }

  private readonly handleGroupKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.closeGroup();
    }
  };

  private renderOpenGroup(): void {
    const group = PROGRAM_GROUPS.find((entry) => entry.id === this.openGroupId);
    if (!group) {
      this.groupWindow.hidden = true;
      this.groupAppsEl.replaceChildren();
      return;
    }
    const name = t(group.labelKey);
    this.groupWindow.hidden = false;
    this.groupWindow.dataset["groupId"] = group.id;
    this.groupWindow.setAttribute("aria-label", name);
    this.groupTitle.textContent = name;
    this.groupClose.setAttribute("aria-label", t("pm.closeGroup", { name }));
    this.groupClose.title = t("pm.closeGroup", { name });

    const previousFocus = focusKeyOf(this.doc.activeElement);
    this.groupAppsEl.replaceChildren();
    const definitions = this.options.getApps();
    for (const appId of group.apps) {
      const definition = definitions.find((entry) => entry.id === appId);
      if (!definition) {
        continue;
      }
      const button = this.doc.createElement("button");
      button.type = "button";
      button.className = "pm-app";
      button.dataset["appId"] = definition.id;
      button.dataset["pmFocus"] = `app-${definition.id}`;
      button.setAttribute(
        "aria-label",
        t("desktop.open", { name: definition.title }),
      );
      const icon = createAppIconElement(
        this.doc,
        definition.id,
        definition.icon,
        "pm-app-icon",
        32,
      );
      const label = this.doc.createElement("span");
      label.className = "pm-app-label";
      label.textContent = definition.title;
      button.append(icon, label);
      button.addEventListener("click", () => {
        this.markSelectedApp(button);
      });
      button.addEventListener("dblclick", () => {
        this.options.onOpenApp(definition.id);
      });
      button.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          this.options.onOpenApp(definition.id);
        }
      });
      this.groupAppsEl.append(button);
    }
    if (previousFocus?.startsWith("app-")) {
      const target = Array.from(
        this.groupAppsEl.querySelectorAll<HTMLElement>("[data-pm-focus]"),
      ).find((element) => element.dataset["pmFocus"] === previousFocus);
      target?.focus({ preventScroll: true });
    }
  }

  private markSelectedApp(button: HTMLButtonElement): void {
    for (const item of Array.from(
      this.groupAppsEl.querySelectorAll<HTMLButtonElement>(".pm-app"),
    )) {
      item.classList.toggle("pm-app-selected", item === button);
    }
  }

  private renderMinimized(): void {
    const previousFocus = focusKeyOf(this.doc.activeElement);
    const windows = this.options.getMinimizedWindows();
    this.minimizedEl.replaceChildren();
    this.minimizedEl.hidden = windows.length === 0;
    for (const windowInfo of windows) {
      const button = this.doc.createElement("button");
      button.type = "button";
      button.className = "pm-minimized-app";
      button.dataset["windowId"] = windowInfo.windowId;
      button.dataset["appId"] = windowInfo.appId;
      button.dataset["pmFocus"] = `window-${windowInfo.windowId}`;
      button.setAttribute(
        "aria-label",
        t("pm.restore", { name: windowInfo.title }),
      );
      button.title = t("pm.restore", { name: windowInfo.title });
      const icon = createAppIconElement(
        this.doc,
        windowInfo.appId,
        windowInfo.icon,
        "pm-minimized-icon",
        32,
      );
      const label = this.doc.createElement("span");
      label.className = "pm-minimized-label";
      label.textContent = windowInfo.title;
      button.append(icon, label);
      button.addEventListener("click", () => {
        this.options.onRestoreWindow(windowInfo.windowId);
      });
      this.minimizedEl.append(button);
    }
    if (previousFocus?.startsWith("window-")) {
      const target = Array.from(
        this.minimizedEl.querySelectorAll<HTMLElement>("[data-pm-focus]"),
      ).find((element) => element.dataset["pmFocus"] === previousFocus);
      target?.focus({ preventScroll: true });
    }
  }
}
