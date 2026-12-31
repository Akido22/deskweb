import type { AppRegistry } from "../kernel/apps";
import { t } from "../i18n";
import { resolveFileApp } from "../settings/store";
import { createAppIconElement } from "../ui/app-icons";
import { beginPointerDrag } from "./drag";
import { TASKBAR_HEIGHT } from "./layout";
import { ProgramManager, type ProgramManagerWindow } from "./program-manager";
import { DesktopShortcutDialog } from "./shortcut-dialog";
import {
  loadDesktopShortcuts,
  saveDesktopShortcuts,
  shortcutFileLabel,
  uniqueShortcutLabel,
  type DesktopShortcut,
  type DesktopShortcutInput,
} from "./shortcuts";

const DESKTOP_ITEMS = [
  { id: "notepad", title: "Notepad", icon: "📝" },
  { id: "calc", title: "Calculator", icon: "🧮" },
  { id: "fm", title: "File Manager", icon: "📁" },
  { id: "paint", title: "Paint", icon: "🎨" },
  { id: "terminal", title: "Terminal", icon: "⌨️" },
  { id: "settings", title: "Settings", icon: "⚙️" },
] as const;

const GRID_ORIGIN = 8;
const GRID_COLUMN_WIDTH = 96;
const GRID_ROW_HEIGHT = 80;
const SHORTCUT_WIDTH = 96;
const SHORTCUT_HEIGHT = 80;
const DRAG_THRESHOLD = 4;

export interface DesktopOptions {
  apps: AppRegistry;
  onOpenApp(appId: string): void;
  /** Open a file shortcut through the normal file-association path. */
  onOpenFile?(path: string): void;
  onDesktopContextMenu?(x: number, y: number): void;
  onShortcutContextMenu?(shortcutId: string, x: number, y: number): void;
  getMinimizedWindows?(): ProgramManagerWindow[];
  onRestoreWindow?(windowId: string): void;
}

interface DesktopIconEntry {
  appId: string;
  fallbackTitle: string;
  icon: HTMLElement;
  label: HTMLElement;
}

interface GridCell {
  column: number;
  row: number;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function cellKey(column: number, row: number): string {
  return `${column},${row}`;
}

/** Nearest free grid cell; without `preferred` it returns the first one. */
function findFreeCell(
  occupied: ReadonlySet<string>,
  columns: number,
  rows: number,
  preferred?: GridCell,
): GridCell | null {
  let best: GridCell | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      if (occupied.has(cellKey(column, row))) {
        continue;
      }
      if (!preferred) {
        return { column, row };
      }
      const distance =
        (column - preferred.column) ** 2 + (row - preferred.row) ** 2;
      if (distance < bestDistance) {
        best = { column, row };
        bestDistance = distance;
      }
    }
  }
  return best;
}

/**
 * Desktop with the fixed legacy application icons and a per-profile grid of
 * createable shortcuts. The window layer and all windows are siblings inside
 * this element; shortcuts and the shortcut dialog live below those windows.
 */
export class Desktop {
  readonly element: HTMLDivElement;
  private readonly iconsEl: HTMLDivElement;
  private readonly shortcutsEl: HTMLDivElement;
  private readonly shortcutDialog: DesktopShortcutDialog;
  private readonly programManager: ProgramManager;
  private readonly doc: Document;
  private readonly win: Window | null;
  private readonly icons: DesktopIconEntry[] = [];
  private readonly shortcutElements = new Map<string, HTMLElement>();
  private shortcuts: DesktopShortcut[] = [];
  private selectedIcon: HTMLElement | null = null;
  private activeShortcutDragCleanup: (() => void) | null = null;
  private suppressActivationUntil = 0;

  constructor(
    doc: Document,
    private readonly options: DesktopOptions,
  ) {
    this.doc = doc;
    this.win = doc.defaultView;
    this.element = doc.createElement("div");
    this.element.className = "wm-desktop";

    this.iconsEl = doc.createElement("div");
    this.iconsEl.className = "desktop-icons";
    this.iconsEl.setAttribute("role", "group");
    this.iconsEl.setAttribute("aria-label", t("desktop.icons.aria"));

    for (const item of DESKTOP_ITEMS) {
      const definition = options.apps.get(item.id);
      const icon = doc.createElement("div");
      icon.className = "desktop-icon";
      icon.dataset["appId"] = item.id;
      icon.tabIndex = 0;
      icon.setAttribute("role", "button");
      icon.setAttribute(
        "aria-label",
        t("desktop.open", { name: definition?.title ?? item.title }),
      );

      const glyph = createAppIconElement(
        doc,
        item.id,
        definition?.icon ?? item.icon,
        "desktop-icon-glyph",
        32,
      );
      const label = doc.createElement("div");
      label.className = "desktop-icon-label";
      label.textContent = definition?.title ?? item.title;

      icon.append(glyph, label);
      this.iconsEl.append(icon);
      this.icons.push({
        appId: item.id,
        fallbackTitle: item.title,
        icon,
        label,
      });
    }

    this.shortcutsEl = doc.createElement("div");
    this.shortcutsEl.className = "desktop-shortcuts";
    this.shortcutsEl.setAttribute("role", "group");
    this.shortcutsEl.setAttribute("aria-label", t("desktop.shortcuts.aria"));

    this.shortcutDialog = new DesktopShortcutDialog(doc, {
      getApps: () =>
        this.options.apps.list().map((definition) => ({
          id: definition.id,
          title: definition.title,
        })),
      onSubmit: (input) => this.createShortcut(input) !== null,
    });

    this.programManager = new ProgramManager(doc, {
      getApps: () => this.options.apps.list(),
      getMinimizedWindows: () => this.options.getMinimizedWindows?.() ?? [],
      onOpenApp: (appId) => {
        this.options.onOpenApp(appId);
      },
      onRestoreWindow: (windowId) => {
        this.options.onRestoreWindow?.(windowId);
      },
    });

    this.element.append(
      this.iconsEl,
      this.shortcutsEl,
      this.programManager.element,
      this.shortcutDialog.element,
    );
    this.element.addEventListener("click", this.handleClick);
    this.element.addEventListener("dblclick", this.handleDoubleClick);
    this.element.addEventListener("keydown", this.handleKeyDown);
    this.element.addEventListener("contextmenu", this.handleContextMenu);
    this.win?.addEventListener("resize", this.handleResize);

    this.shortcuts = loadDesktopShortcuts();
    const changed = this.ensureValidPositions();
    this.renderShortcuts();
    if (changed) {
      this.persistShortcuts();
    }
  }

  /** Re-label every icon and shortcut after an interface language change. */
  refreshLabels(): void {
    this.iconsEl.setAttribute("aria-label", t("desktop.icons.aria"));
    for (const entry of this.icons) {
      const title =
        this.options.apps.get(entry.appId)?.title ?? entry.fallbackTitle;
      entry.label.textContent = title;
      entry.icon.setAttribute("aria-label", t("desktop.open", { name: title }));
    }
    this.shortcutsEl.setAttribute("aria-label", t("desktop.shortcuts.aria"));
    for (const shortcut of this.shortcuts) {
      this.shortcutElements
        .get(shortcut.id)
        ?.setAttribute(
          "aria-label",
          t("desktop.open", { name: shortcut.label }),
        );
    }
    this.shortcutDialog.refreshLabels();
    if (this.programManager.isEnabled()) {
      this.programManager.refreshLabels();
    }
  }

  /** Toggle the shell surface; the WM class hides icons/taskbar separately. */
  setProgramManagerEnabled(enabled: boolean): void {
    this.programManager.setEnabled(enabled);
  }

  /** Refresh groups and minimized icons from the current WM state. */
  refreshProgramManager(): void {
    if (this.programManager.isEnabled()) {
      this.programManager.refreshLabels();
    }
  }

  /** Create an app or file shortcut, persisting it in the active profile. */
  createShortcut(input: DesktopShortcutInput): DesktopShortcut | null {
    const target = input.target.trim();
    if (!target) {
      return null;
    }
    let defaultLabel: string;
    if (input.kind === "app") {
      const definition = this.options.apps.get(target);
      if (!definition) {
        return null;
      }
      defaultLabel = definition.title;
    } else {
      defaultLabel = shortcutFileLabel(target);
    }
    const dimensions = this.gridDimensions();
    const cell = findFreeCell(
      this.occupiedCells(),
      dimensions.columns,
      dimensions.rows,
    );
    if (!cell) {
      return null;
    }
    const record: DesktopShortcut = {
      id: this.nextShortcutId(),
      kind: input.kind,
      target,
      label: uniqueShortcutLabel(
        this.shortcuts,
        input.label?.trim() || defaultLabel,
      ),
      column: cell.column,
      row: cell.row,
    };
    this.shortcuts.push(record);
    this.persistShortcuts();
    this.renderShortcuts();
    return record;
  }

  /** Open the modal form for creating a shortcut from the desktop menu. */
  openNewShortcutDialog(): void {
    this.shortcutDialog.open();
  }

  /** Move all shortcuts into the first free grid cells. */
  arrangeShortcuts(): void {
    const dimensions = this.gridDimensions();
    const occupied = new Set<string>();
    for (let row = 0; row < this.icons.length; row += 1) {
      occupied.add(cellKey(0, row));
    }
    for (const shortcut of this.shortcuts) {
      const cell = findFreeCell(occupied, dimensions.columns, dimensions.rows);
      if (!cell) {
        break;
      }
      shortcut.column = cell.column;
      shortcut.row = cell.row;
      occupied.add(cellKey(cell.column, cell.row));
    }
    this.persistShortcuts();
    this.renderShortcuts();
  }

  openShortcut(shortcutId: string): void {
    const shortcut = this.shortcuts.find((entry) => entry.id === shortcutId);
    if (!shortcut) {
      return;
    }
    if (shortcut.kind === "app") {
      this.options.onOpenApp(shortcut.target);
    } else {
      this.options.onOpenFile?.(shortcut.target);
    }
  }

  renameShortcut(shortcutId: string): void {
    this.beginRename(shortcutId);
  }

  deleteShortcut(shortcutId: string): void {
    const index = this.shortcuts.findIndex((entry) => entry.id === shortcutId);
    if (index < 0) {
      return;
    }
    this.shortcuts.splice(index, 1);
    this.persistShortcuts();
    this.renderShortcuts();
    const next = this.shortcuts[Math.min(index, this.shortcuts.length - 1)];
    if (next) {
      this.shortcutElements.get(next.id)?.focus({ preventScroll: true });
    }
  }

  dispose(): void {
    this.element.removeEventListener("click", this.handleClick);
    this.element.removeEventListener("dblclick", this.handleDoubleClick);
    this.element.removeEventListener("keydown", this.handleKeyDown);
    this.element.removeEventListener("contextmenu", this.handleContextMenu);
    this.win?.removeEventListener("resize", this.handleResize);
    this.activeShortcutDragCleanup?.();
    this.activeShortcutDragCleanup = null;
    this.shortcutDialog.dispose();
    this.selectedIcon = null;
    this.shortcutElements.clear();
    this.element.remove();
  }

  private desktopSize(): { width: number; height: number } {
    const rect = this.element.getBoundingClientRect();
    const width =
      rect.width || this.element.clientWidth || this.win?.innerWidth || 0;
    const height =
      rect.height ||
      this.element.clientHeight ||
      Math.max(0, (this.win?.innerHeight ?? 0) - TASKBAR_HEIGHT);
    return { width, height };
  }

  private gridDimensions(): { columns: number; rows: number } {
    const { width, height } = this.desktopSize();
    return {
      columns: Math.max(
        1,
        Math.floor((width - GRID_ORIGIN * 2) / GRID_COLUMN_WIDTH),
      ),
      rows: Math.max(
        1,
        Math.floor((height - GRID_ORIGIN * 2) / GRID_ROW_HEIGHT),
      ),
    };
  }

  private occupiedCells(excludeId?: string): Set<string> {
    const occupied = new Set<string>();
    for (let row = 0; row < this.icons.length; row += 1) {
      occupied.add(cellKey(0, row));
    }
    for (const shortcut of this.shortcuts) {
      if (shortcut.id !== excludeId) {
        occupied.add(cellKey(shortcut.column, shortcut.row));
      }
    }
    return occupied;
  }

  private ensureValidPositions(): boolean {
    const dimensions = this.gridDimensions();
    const occupied = new Set<string>();
    for (let row = 0; row < this.icons.length; row += 1) {
      occupied.add(cellKey(0, row));
    }
    let changed = false;
    for (const shortcut of this.shortcuts) {
      let column = clampNumber(shortcut.column, 0, dimensions.columns - 1);
      let row = clampNumber(shortcut.row, 0, dimensions.rows - 1);
      if (occupied.has(cellKey(column, row))) {
        const free = findFreeCell(
          occupied,
          dimensions.columns,
          dimensions.rows,
          { column, row },
        );
        if (free) {
          column = free.column;
          row = free.row;
        }
      }
      occupied.add(cellKey(column, row));
      if (column !== shortcut.column || row !== shortcut.row) {
        shortcut.column = column;
        shortcut.row = row;
        changed = true;
      }
    }
    return changed;
  }

  private nextShortcutId(): string {
    let next = 1;
    for (const shortcut of this.shortcuts) {
      const match = /^shortcut-(\d+)$/.exec(shortcut.id);
      if (match) {
        next = Math.max(next, Number.parseInt(match[1] ?? "0", 10) + 1);
      }
    }
    return `shortcut-${next}`;
  }

  private persistShortcuts(): void {
    this.shortcuts = saveDesktopShortcuts(this.shortcuts);
  }

  private renderShortcuts(): void {
    this.shortcutsEl.replaceChildren();
    this.shortcutElements.clear();
    for (const shortcut of this.shortcuts) {
      const element = this.doc.createElement("div");
      element.className = "desktop-shortcut";
      element.dataset["shortcutId"] = shortcut.id;
      element.dataset["kind"] = shortcut.kind;
      element.dataset["target"] = shortcut.target;
      element.tabIndex = 0;
      element.setAttribute("role", "button");
      element.setAttribute(
        "aria-label",
        t("desktop.open", { name: shortcut.label }),
      );
      element.style.left = `${
        GRID_ORIGIN + shortcut.column * GRID_COLUMN_WIDTH
      }px`;
      element.style.top = `${GRID_ORIGIN + shortcut.row * GRID_ROW_HEIGHT}px`;

      let glyph: HTMLElement;
      if (shortcut.kind === "app") {
        const definition = this.options.apps.get(shortcut.target);
        glyph = createAppIconElement(
          this.doc,
          shortcut.target,
          definition?.icon ?? "📄",
          "desktop-icon-glyph",
          32,
        );
      } else {
        glyph = createAppIconElement(
          this.doc,
          resolveFileApp(shortcut.target),
          "📄",
          "desktop-icon-glyph",
          32,
        );
      }
      const label = this.doc.createElement("span");
      label.className = "desktop-icon-label desktop-shortcut-label";
      label.textContent = shortcut.label;
      element.append(glyph, label);
      element.addEventListener("pointerdown", this.handleShortcutPointerDown);
      this.shortcutsEl.append(element);
      this.shortcutElements.set(shortcut.id, element);
    }
  }

  private beginRename(shortcutId: string): void {
    const shortcut = this.shortcuts.find((entry) => entry.id === shortcutId);
    const element = this.shortcutElements.get(shortcutId);
    if (!shortcut || !element) {
      return;
    }
    const existing = element.querySelector<HTMLInputElement>(
      ".desktop-shortcut-rename",
    );
    if (existing) {
      existing.focus({ preventScroll: true });
      existing.select();
      return;
    }
    const labelEl = element.querySelector<HTMLElement>(
      ".desktop-shortcut-label",
    );
    if (!labelEl) {
      return;
    }
    const input = this.doc.createElement("input");
    input.type = "text";
    input.className = "desktop-shortcut-rename";
    input.value = shortcut.label;
    input.maxLength = 64;
    input.spellcheck = false;
    input.setAttribute("aria-label", t("desktop.shortcut.renameAria"));
    labelEl.hidden = true;
    element.append(input);
    this.selectIcon(element);
    input.focus({ preventScroll: true });
    input.select();

    let finished = false;
    const finish = (commit: boolean, restoreFocus: boolean): void => {
      if (finished) {
        return;
      }
      finished = true;
      if (commit) {
        const value = input.value.replace(/\s+/g, " ").trim();
        if (value) {
          shortcut.label = uniqueShortcutLabel(
            this.shortcuts.filter((entry) => entry.id !== shortcutId),
            value,
          );
          this.persistShortcuts();
        }
      }
      this.renderShortcuts();
      if (restoreFocus) {
        this.shortcutElements.get(shortcutId)?.focus({ preventScroll: true });
      }
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        finish(true, true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(false, true);
      }
    });
    input.addEventListener("blur", () => {
      finish(true, false);
    });
    input.addEventListener("click", (event) => {
      event.stopPropagation();
    });
    input.addEventListener("dblclick", (event) => {
      event.stopPropagation();
    });
    input.addEventListener("contextmenu", (event) => {
      event.stopPropagation();
    });
  }

  private readonly handleShortcutPointerDown = (event: PointerEvent): void => {
    const element = event.currentTarget;
    if (!(element instanceof HTMLElement)) {
      return;
    }
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest(".desktop-shortcut-rename") !== null
    ) {
      return;
    }
    if (event.button !== 0 || event.isPrimary === false) {
      return;
    }
    const shortcutId = element.dataset["shortcutId"];
    const shortcut = this.shortcuts.find((entry) => entry.id === shortcutId);
    if (!shortcutId || !shortcut) {
      return;
    }
    this.selectIcon(element);
    const startLeft = GRID_ORIGIN + shortcut.column * GRID_COLUMN_WIDTH;
    const startTop = GRID_ORIGIN + shortcut.row * GRID_ROW_HEIGHT;
    let lastDx = 0;
    let lastDy = 0;
    let moved = false;
    this.activeShortcutDragCleanup?.();
    this.activeShortcutDragCleanup = beginPointerDrag(
      event,
      (dx, dy) => {
        lastDx = dx;
        lastDy = dy;
        if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) {
          return;
        }
        moved = true;
        element.classList.add("desktop-shortcut-dragging");
        const size = this.desktopSize();
        const left = clampNumber(
          startLeft + dx,
          0,
          Math.max(0, size.width - SHORTCUT_WIDTH),
        );
        const top = clampNumber(
          startTop + dy,
          0,
          Math.max(0, size.height - SHORTCUT_HEIGHT),
        );
        element.style.left = `${left}px`;
        element.style.top = `${top}px`;
      },
      () => {
        this.activeShortcutDragCleanup = null;
        element.classList.remove("desktop-shortcut-dragging");
        if (!moved) {
          return;
        }
        this.suppressActivationUntil = Date.now() + 400;
        const dimensions = this.gridDimensions();
        const preferred: GridCell = {
          column: clampNumber(
            Math.round((startLeft + lastDx - GRID_ORIGIN) / GRID_COLUMN_WIDTH),
            0,
            dimensions.columns - 1,
          ),
          row: clampNumber(
            Math.round((startTop + lastDy - GRID_ORIGIN) / GRID_ROW_HEIGHT),
            0,
            dimensions.rows - 1,
          ),
        };
        const cell = findFreeCell(
          this.occupiedCells(shortcutId),
          dimensions.columns,
          dimensions.rows,
          preferred,
        );
        if (
          cell &&
          (cell.column !== shortcut.column || cell.row !== shortcut.row)
        ) {
          shortcut.column = cell.column;
          shortcut.row = cell.row;
          this.persistShortcuts();
        }
        this.renderShortcuts();
      },
    );
  };

  private readonly handleClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      this.clearSelection();
      return;
    }
    if (target.closest(".desktop-shortcut-rename")) {
      return;
    }
    const shortcut = target.closest<HTMLElement>(".desktop-shortcut");
    if (shortcut && this.element.contains(shortcut)) {
      this.selectIcon(shortcut);
      return;
    }
    const icon = target.closest<HTMLElement>(".desktop-icon");
    if (icon && this.element.contains(icon)) {
      this.selectIcon(icon);
      return;
    }
    if (
      target.closest(".wm-window") ||
      target.closest(".desktop-shortcut-dialog-overlay") ||
      target.closest(".program-manager")
    ) {
      return;
    }
    this.clearSelection();
  };

  private readonly handleDoubleClick = (event: MouseEvent): void => {
    if (Date.now() < this.suppressActivationUntil) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    if (target.closest(".desktop-shortcut-rename")) {
      return;
    }
    const shortcut = target.closest<HTMLElement>(".desktop-shortcut");
    if (shortcut && this.element.contains(shortcut)) {
      const shortcutId = shortcut.dataset["shortcutId"];
      if (shortcutId) {
        this.openShortcut(shortcutId);
      }
      return;
    }
    const icon = target.closest<HTMLElement>(".desktop-icon");
    if (!icon || !this.element.contains(icon)) {
      return;
    }
    const appId = icon.dataset["appId"];
    if (appId) {
      this.options.onOpenApp(appId);
    }
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    if (target.closest(".desktop-shortcut-rename")) {
      return;
    }
    const shortcut = target.closest<HTMLElement>(".desktop-shortcut");
    if (shortcut && this.element.contains(shortcut)) {
      const shortcutId = shortcut.dataset["shortcutId"];
      if (!shortcutId) {
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        this.selectIcon(shortcut);
        if (Date.now() >= this.suppressActivationUntil) {
          this.openShortcut(shortcutId);
        }
      } else if (event.key === "F2") {
        event.preventDefault();
        this.beginRename(shortcutId);
      } else if (event.key === "Delete") {
        event.preventDefault();
        this.deleteShortcut(shortcutId);
      } else if (
        event.key === "ContextMenu" ||
        (event.shiftKey && event.key === "F10")
      ) {
        event.preventDefault();
        this.selectIcon(shortcut);
        const rect = shortcut.getBoundingClientRect();
        this.options.onShortcutContextMenu?.(
          shortcutId,
          rect.left + 16,
          rect.bottom,
        );
      } else if (event.key === "Escape") {
        this.clearSelection();
      }
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }
    const icon = target.closest<HTMLElement>(".desktop-icon");
    if (!icon || !this.element.contains(icon)) {
      return;
    }
    event.preventDefault();
    this.selectIcon(icon);
    const appId = icon.dataset["appId"];
    if (appId) {
      this.options.onOpenApp(appId);
    }
  };

  private readonly handleContextMenu = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    if (target.closest(".desktop-shortcut-rename")) {
      return;
    }
    const shortcut = target.closest<HTMLElement>(".desktop-shortcut");
    if (shortcut && this.element.contains(shortcut)) {
      const shortcutId = shortcut.dataset["shortcutId"];
      if (!shortcutId) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.selectIcon(shortcut);
      this.options.onShortcutContextMenu?.(
        shortcutId,
        event.clientX,
        event.clientY,
      );
      return;
    }
    if (
      target.closest(".wm-window") ||
      target.closest(".desktop-shortcut-dialog-overlay")
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.options.onDesktopContextMenu?.(event.clientX, event.clientY);
  };

  private readonly handleResize = (): void => {
    this.activeShortcutDragCleanup?.();
    this.activeShortcutDragCleanup = null;
    if (this.ensureValidPositions()) {
      this.persistShortcuts();
      this.renderShortcuts();
    }
  };

  private selectIcon(icon: HTMLElement): void {
    if (this.selectedIcon === icon) {
      return;
    }
    this.clearSelection();
    this.selectedIcon = icon;
    if (icon.classList.contains("desktop-shortcut")) {
      icon.classList.add("desktop-shortcut-selected");
    } else {
      icon.classList.add("desktop-icon-selected");
    }
  }

  private clearSelection(): void {
    if (!this.selectedIcon) {
      return;
    }
    this.selectedIcon.classList.remove(
      "desktop-icon-selected",
      "desktop-shortcut-selected",
    );
    this.selectedIcon = null;
  }
}
