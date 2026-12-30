import type { AppDefinition } from "../kernel/apps";
import { t } from "../i18n";
import { createAppIconElement } from "../ui/app-icons";
import type { WindowState } from "./wm";
import type { WindowMenuKind } from "./windowmenu";

/** Render an emoji/text icon or a data-URL image. */
export function createIconElement(
  doc: Document,
  icon: string,
  className: string,
): HTMLElement {
  const element = doc.createElement("span");
  element.className = className;
  if (icon.startsWith("data:")) {
    const image = doc.createElement("img");
    image.src = icon;
    image.alt = "";
    image.draggable = false;
    element.append(image);
  } else {
    element.textContent = icon;
  }
  return element;
}

export interface WindowViewCallbacks {
  onFocus(): void;
  onMinimize(): void;
  onMaximizeToggle(): void;
  onClose(): void;
  onMenuToggle(
    menu: WindowMenuKind,
    trigger: HTMLElement,
    initialFocus: "first" | "last",
  ): void;
  onDragStart(event: PointerEvent): void;
  onResizeStart(event: PointerEvent): void;
}

export interface WindowViewStateOptions {
  active: boolean;
  tiled: boolean;
  resizable: boolean;
}

function isControlTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(".wm-btn, .wm-system-button, .wm-menubar") !== null
  );
}

/**
 * DOM view for one managed window: titlebar, controls, content area, and
 * resize handle. Window state and app lifecycle stay in WindowManager.
 */
export class WindowView {
  readonly element: HTMLDivElement;
  readonly contentEl: HTMLDivElement;
  private readonly titleElement: HTMLSpanElement;
  private readonly systemButton: HTMLButtonElement;
  private readonly menubar: HTMLDivElement;
  private readonly systemMenuButton: HTMLButtonElement;
  private readonly windowMenuButton: HTMLButtonElement;
  private readonly minButton: HTMLButtonElement;
  private readonly maxButton: HTMLButtonElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly resizeHandle: HTMLDivElement;
  private openingTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    doc: Document,
    state: WindowState,
    def: AppDefinition,
    private readonly callbacks: WindowViewCallbacks,
  ) {
    this.element = doc.createElement("div");
    // The opening animation is pure CSS and is disabled by reduced motion
    // (OS preference or the persisted reducedMotion setting).
    this.element.className = "wm-window wm-window-opening";
    // Keep the opening cue to the first mount: leaving the class on the
    // window would replay the animation every time it is restored from
    // `display: none` (minimize → taskbar).
    this.element.addEventListener("animationend", this.clearOpeningAnimation);
    this.openingTimer = setTimeout(this.clearOpeningAnimation, 200);
    this.element.dataset["windowId"] = state.id;
    this.element.setAttribute("role", "dialog");
    this.element.setAttribute("aria-modal", "false");
    this.element.setAttribute("aria-label", state.title);
    // Programmatic focus target: the window manager moves keyboard focus here
    // when a window is activated and no app control has claimed it yet.
    this.element.tabIndex = -1;

    const titlebar = doc.createElement("div");
    titlebar.className = "wm-titlebar";

    this.systemButton = doc.createElement("button");
    this.systemButton.type = "button";
    this.systemButton.className = "wm-system-button";
    this.systemButton.dataset["windowMenuTrigger"] = "system";
    this.systemButton.title = t("wm.menu.system.aria");
    this.systemButton.setAttribute("aria-label", t("wm.menu.system.aria"));
    this.systemButton.setAttribute("aria-haspopup", "menu");
    this.systemButton.setAttribute("aria-expanded", "false");
    this.systemButton.setAttribute("aria-keyshortcuts", "Alt+Space");
    this.systemButton.addEventListener("click", () => {
      this.callbacks.onMenuToggle("system", this.systemButton, "first");
    });
    this.systemButton.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }
      event.preventDefault();
      this.callbacks.onMenuToggle(
        "system",
        this.systemButton,
        event.key === "ArrowUp" ? "last" : "first",
      );
    });
    const icon = createAppIconElement(
      doc,
      def.id,
      def.icon,
      "wm-title-icon",
      16,
    );
    this.systemButton.append(icon);
    this.titleElement = doc.createElement("span");
    this.titleElement.className = "wm-title";
    this.titleElement.textContent = state.title;

    const controls = doc.createElement("div");
    controls.className = "wm-controls";

    this.minButton = this.createButton(
      doc,
      "minimize",
      "_",
      t("wm.menu.minimize"),
    );
    this.maxButton = this.createButton(
      doc,
      "maximize",
      "□",
      t("wm.menu.maximize"),
    );
    this.closeButton = this.createButton(doc, "close", "X", t("wm.menu.close"));
    controls.append(this.minButton, this.maxButton, this.closeButton);
    titlebar.append(this.systemButton, this.titleElement, controls);

    // Windows 3.11 shows a real menu bar below the title bar. It is hidden by
    // default and revealed by the win311 skin; its commands always drive WM.
    this.menubar = doc.createElement("div");
    this.menubar.className = "wm-menubar";
    this.menubar.setAttribute("role", "menubar");
    this.menubar.setAttribute("aria-label", t("wm.menubar.aria"));
    this.systemMenuButton = this.createMenuButton(
      doc,
      "system",
      "wm.menu.system",
      "wm.menu.system.aria",
      0,
    );
    this.windowMenuButton = this.createMenuButton(
      doc,
      "window",
      "wm.menu.window",
      "wm.menu.window.aria",
      -1,
    );
    this.menubar.append(this.systemMenuButton, this.windowMenuButton);

    this.contentEl = doc.createElement("div");
    this.contentEl.className = "wm-content";

    this.resizeHandle = doc.createElement("div");
    this.resizeHandle.className = "wm-resize-handle wm-sizebox";
    this.resizeHandle.title = t("wm.resize");
    const sizeboxGrip = doc.createElement("span");
    sizeboxGrip.className = "wm-sizebox-grip";
    sizeboxGrip.setAttribute("aria-hidden", "true");
    this.resizeHandle.append(sizeboxGrip);

    this.element.append(
      titlebar,
      this.menubar,
      this.contentEl,
      this.resizeHandle,
    );

    this.element.addEventListener("pointerdown", () => {
      callbacks.onFocus();
    });
    this.element.addEventListener("mousedown", () => {
      callbacks.onFocus();
    });
    this.element.addEventListener("click", (event) => {
      if (isControlTarget(event.target) || this.element.hidden) {
        return;
      }
      callbacks.onFocus();
    });
    titlebar.addEventListener("pointerdown", (event) => {
      if (isControlTarget(event.target)) {
        return;
      }
      callbacks.onDragStart(event);
    });
    titlebar.addEventListener("dblclick", (event) => {
      if (isControlTarget(event.target)) {
        return;
      }
      callbacks.onMaximizeToggle();
    });
    this.minButton.addEventListener("click", () => {
      callbacks.onMinimize();
    });
    this.maxButton.addEventListener("click", () => {
      callbacks.onMaximizeToggle();
    });
    this.closeButton.addEventListener("click", () => {
      callbacks.onClose();
    });
    this.resizeHandle.addEventListener("pointerdown", (event) => {
      callbacks.onResizeStart(event);
    });
  }

  setTitle(title: string): void {
    this.titleElement.textContent = title;
    this.element.setAttribute("aria-label", title);
  }

  /** Re-label window chrome after an interface language change. */
  refreshLabels(): void {
    const systemMenu = t("wm.menu.system.aria");
    this.systemButton.title = systemMenu;
    this.systemButton.setAttribute("aria-label", systemMenu);
    this.menubar.setAttribute("aria-label", t("wm.menubar.aria"));
    this.systemMenuButton.textContent = t("wm.menu.system");
    this.systemMenuButton.title = systemMenu;
    this.systemMenuButton.setAttribute("aria-label", systemMenu);
    this.windowMenuButton.textContent = t("wm.menu.window");
    this.windowMenuButton.title = t("wm.menu.window.aria");
    this.windowMenuButton.setAttribute("aria-label", t("wm.menu.window.aria"));
    const minimize = t("wm.menu.minimize");
    this.minButton.title = minimize;
    this.minButton.setAttribute("aria-label", minimize);
    const maximize = this.element.classList.contains("wm-window-maximized")
      ? t("wm.menu.restore")
      : t("wm.menu.maximize");
    this.maxButton.title = maximize;
    this.maxButton.setAttribute("aria-label", maximize);
    const close = t("wm.menu.close");
    this.closeButton.title = close;
    this.closeButton.setAttribute("aria-label", close);
    this.resizeHandle.title = t("wm.resize");
  }

  /** Anchor used by WM shortcuts (Alt+Space) and menu positioning. */
  getMenuTrigger(menu: WindowMenuKind): HTMLElement {
    return menu === "system" ? this.systemButton : this.windowMenuButton;
  }

  applyState(state: WindowState, options: WindowViewStateOptions): void {
    this.element.hidden = state.minimized;
    this.element.style.left = `${state.x}px`;
    this.element.style.top = `${state.y}px`;
    this.element.style.width = `${state.w}px`;
    this.element.style.height = `${state.h}px`;
    this.element.style.zIndex = String(1000 + state.z);

    this.element.classList.toggle("wm-window-active", options.active);
    this.element.classList.toggle("wm-window-tiled", options.tiled);
    this.element.classList.toggle("wm-window-maximized", state.maximized);

    this.maxButton.hidden = options.tiled;
    const maxLabel = state.maximized
      ? t("wm.menu.restore")
      : t("wm.menu.maximize");
    this.maxButton.title = maxLabel;
    this.maxButton.setAttribute("aria-label", maxLabel);
    this.resizeHandle.hidden =
      options.tiled || !options.resizable || state.maximized;
  }

  dispose(): void {
    this.clearOpeningAnimation();
    this.element.removeEventListener(
      "animationend",
      this.clearOpeningAnimation,
    );
    this.element.remove();
  }

  private readonly clearOpeningAnimation = (): void => {
    this.element.classList.remove("wm-window-opening");
    if (this.openingTimer !== null) {
      clearTimeout(this.openingTimer);
      this.openingTimer = null;
    }
  };

  private createButton(
    doc: Document,
    action: string,
    label: string,
    title: string,
  ): HTMLButtonElement {
    const button = doc.createElement("button");
    button.type = "button";
    const shortAction =
      action === "minimize" ? "min" : action === "maximize" ? "max" : "close";
    button.className = `wm-btn wm-btn-${shortAction}`;
    button.dataset["windowAction"] = action;
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
    return button;
  }

  private createMenuButton(
    doc: Document,
    menu: WindowMenuKind,
    labelKey: string,
    ariaKey: string,
    tabIndex: number,
  ): HTMLButtonElement {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "wm-menubar-button";
    button.dataset["windowMenuTrigger"] = menu;
    button.textContent = t(labelKey);
    button.title = t(ariaKey);
    button.tabIndex = tabIndex;
    button.setAttribute("role", "menuitem");
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-label", t(ariaKey));
    button.addEventListener("click", () => {
      this.callbacks.onMenuToggle(menu, button, "first");
    });
    button.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        this.callbacks.onMenuToggle(
          menu,
          button,
          event.key === "ArrowUp" ? "last" : "first",
        );
      } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        this.moveMenubarFocus(menu, event.key === "ArrowRight" ? 1 : -1);
      }
    });
    button.addEventListener("focus", () => {
      this.setMenubarTabStop(menu);
    });
    return button;
  }

  private setMenubarTabStop(active: WindowMenuKind): void {
    this.systemMenuButton.tabIndex = active === "system" ? 0 : -1;
    this.windowMenuButton.tabIndex = active === "window" ? 0 : -1;
  }

  private moveMenubarFocus(current: WindowMenuKind, direction: 1 | -1): void {
    const buttons: Array<[WindowMenuKind, HTMLButtonElement]> = [
      ["system", this.systemMenuButton],
      ["window", this.windowMenuButton],
    ];
    const index = buttons.findIndex(([kind]) => kind === current);
    const next = (index + direction + buttons.length) % buttons.length;
    const target = buttons[next];
    if (target) {
      this.setMenubarTabStop(target[0]);
      target[1].focus();
    }
  }
}
