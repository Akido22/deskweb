import type { AppRegistry } from "../kernel/apps";
import { t } from "../i18n";
import { createAppIconElement } from "../ui/app-icons";

const DESKTOP_ITEMS = [
  { id: "notepad", title: "Notepad", icon: "📝" },
  { id: "calc", title: "Calculator", icon: "🧮" },
  { id: "fm", title: "File Manager", icon: "📁" },
  { id: "paint", title: "Paint", icon: "🎨" },
  { id: "terminal", title: "Terminal", icon: "⌨️" },
  { id: "settings", title: "Settings", icon: "⚙️" },
] as const;

export interface DesktopOptions {
  apps: AppRegistry;
  onOpenApp(appId: string): void;
}

interface DesktopIconEntry {
  appId: string;
  fallbackTitle: string;
  icon: HTMLElement;
  label: HTMLElement;
}

/**
 * Beige desktop with a fixed left column of application icons.
 * The window layer and all windows live as children of this element.
 */
export class Desktop {
  readonly element: HTMLDivElement;
  private readonly iconsEl: HTMLDivElement;
  private readonly icons: DesktopIconEntry[] = [];
  private selectedIcon: HTMLElement | null = null;

  constructor(
    doc: Document,
    private readonly options: DesktopOptions,
  ) {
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

    this.element.append(this.iconsEl);
    this.element.addEventListener("click", this.handleClick);
    this.element.addEventListener("dblclick", this.handleDoubleClick);
    this.element.addEventListener("keydown", this.handleKeyDown);
  }

  /** Re-label every icon after an interface language change. */
  refreshLabels(): void {
    this.iconsEl.setAttribute("aria-label", t("desktop.icons.aria"));
    for (const entry of this.icons) {
      const title =
        this.options.apps.get(entry.appId)?.title ?? entry.fallbackTitle;
      entry.label.textContent = title;
      entry.icon.setAttribute("aria-label", t("desktop.open", { name: title }));
    }
  }

  dispose(): void {
    this.element.removeEventListener("click", this.handleClick);
    this.element.removeEventListener("dblclick", this.handleDoubleClick);
    this.element.removeEventListener("keydown", this.handleKeyDown);
    this.selectedIcon = null;
    this.element.remove();
  }

  private readonly handleClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      this.clearSelection();
      return;
    }
    const icon = target.closest<HTMLElement>(".desktop-icon");
    if (icon && this.element.contains(icon)) {
      this.selectIcon(icon);
      return;
    }
    if (target.closest(".wm-window")) {
      return;
    }
    this.clearSelection();
  };

  private readonly handleDoubleClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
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
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) {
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

  private selectIcon(icon: HTMLElement): void {
    if (this.selectedIcon === icon) {
      return;
    }
    this.selectedIcon?.classList.remove("desktop-icon-selected");
    this.selectedIcon = icon;
    icon.classList.add("desktop-icon-selected");
  }

  private clearSelection(): void {
    if (!this.selectedIcon) {
      return;
    }
    this.selectedIcon.classList.remove("desktop-icon-selected");
    this.selectedIcon = null;
  }
}
