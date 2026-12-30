import type { AppDefinition } from "../kernel/apps";
import { t } from "../i18n";
import type { WindowState } from "./wm";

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
  onDragStart(event: PointerEvent): void;
  onResizeStart(event: PointerEvent): void;
}

export interface WindowViewStateOptions {
  active: boolean;
  tiled: boolean;
  resizable: boolean;
}

function isControlTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(".wm-btn") !== null;
}

/**
 * DOM view for one managed window: titlebar, controls, content area, and
 * resize handle. Window state and app lifecycle stay in WindowManager.
 */
export class WindowView {
  readonly element: HTMLDivElement;
  readonly contentEl: HTMLDivElement;
  private readonly titleElement: HTMLSpanElement;
  private readonly minButton: HTMLButtonElement;
  private readonly maxButton: HTMLButtonElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly resizeHandle: HTMLDivElement;
  private openingTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    doc: Document,
    state: WindowState,
    def: AppDefinition,
    callbacks: WindowViewCallbacks,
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

    const icon = createIconElement(doc, def.icon, "wm-title-icon");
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
    titlebar.append(icon, this.titleElement, controls);

    this.contentEl = doc.createElement("div");
    this.contentEl.className = "wm-content";

    this.resizeHandle = doc.createElement("div");
    this.resizeHandle.className = "wm-resize-handle";
    this.resizeHandle.title = t("wm.resize");

    this.element.append(titlebar, this.contentEl, this.resizeHandle);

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
}
