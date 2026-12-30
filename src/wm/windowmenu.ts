/** Keyboard-accessible dropdown menu owned by the window manager. */

export type WindowMenuKind = "system" | "window";

export type WindowMenuAction =
  | "restore"
  | "minimize"
  | "maximize"
  | "close"
  | "next"
  | "minimize-all"
  | "restore-all"
  | "toggle-mode";

export interface WindowMenuItem {
  action: WindowMenuAction;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  separatorBefore?: boolean;
}

export interface WindowMenuRequest {
  label: string;
  items: readonly WindowMenuItem[];
  trigger: HTMLElement;
  initialFocus?: "first" | "last";
  onSelect(action: WindowMenuAction): void;
  /** Called when an action hid the trigger and focus did not move elsewhere. */
  onFocusFallback?(): void;
}

function isAction(value: string | undefined): value is WindowMenuAction {
  return (
    value === "restore" ||
    value === "minimize" ||
    value === "maximize" ||
    value === "close" ||
    value === "next" ||
    value === "minimize-all" ||
    value === "restore-all" ||
    value === "toggle-mode"
  );
}

/**
 * One popup at a time, positioned below its trigger and kept inside the
 * viewport. Arrow keys, Home/End, Enter/Space, Escape and outside clicks are
 * handled here; the WM only supplies labels and real window actions.
 */
export class WindowMenu {
  readonly element: HTMLDivElement;
  private readonly win: Window | null;
  private request: WindowMenuRequest | null = null;
  private trigger: HTMLElement | null = null;
  private visible = false;

  constructor(private readonly doc: Document) {
    this.win = doc.defaultView;
    this.element = doc.createElement("div");
    this.element.className = "wm-window-menu";
    this.element.hidden = true;
    this.element.setAttribute("role", "menu");
    this.element.addEventListener("click", this.handleClick);
  }

  isOpen(): boolean {
    return this.visible;
  }

  isOpenFor(trigger: HTMLElement): boolean {
    return this.visible && this.trigger === trigger;
  }

  open(request: WindowMenuRequest): void {
    if (this.visible) {
      this.close();
    }
    this.request = request;
    this.trigger = request.trigger;
    this.element.replaceChildren();
    this.element.setAttribute("aria-label", request.label);
    for (const item of request.items) {
      if (item.separatorBefore && this.element.childElementCount > 0) {
        const separator = this.doc.createElement("div");
        separator.className = "wm-window-menu-separator";
        separator.setAttribute("role", "separator");
        this.element.append(separator);
      }
      const button = this.doc.createElement("button");
      button.type = "button";
      button.className = "wm-window-menu-item";
      button.dataset["action"] = item.action;
      button.setAttribute("role", "menuitem");
      button.tabIndex = -1;
      button.disabled = item.disabled === true;
      const label = this.doc.createElement("span");
      label.className = "wm-window-menu-label";
      label.textContent = item.label;
      button.append(label);
      if (item.shortcut) {
        const shortcut = this.doc.createElement("span");
        shortcut.className = "wm-window-menu-shortcut";
        shortcut.textContent = item.shortcut;
        button.append(shortcut);
      }
      this.element.append(button);
    }

    this.visible = true;
    this.element.hidden = false;
    request.trigger.setAttribute("aria-expanded", "true");
    this.position(request.trigger);
    this.doc.addEventListener("pointerdown", this.handleOutside, true);
    this.doc.addEventListener("mousedown", this.handleOutside, true);
    this.doc.addEventListener("click", this.handleOutside, true);
    this.doc.addEventListener("keydown", this.handleKeyDown, true);
    this.win?.addEventListener("blur", this.handleWindowBlur);
    this.win?.addEventListener("resize", this.handleWindowResize);

    const items = this.enabledItems();
    const target =
      request.initialFocus === "last" ? items[items.length - 1] : items[0];
    target?.focus({ preventScroll: true });
  }

  /** Close the popup; Escape/toggle closes restore focus to the trigger. */
  close(options: { restoreFocus?: boolean } = {}): void {
    if (!this.visible) {
      return;
    }
    const trigger = this.trigger;
    this.visible = false;
    this.element.hidden = true;
    this.element.replaceChildren();
    this.request = null;
    this.trigger = null;
    trigger?.setAttribute("aria-expanded", "false");
    this.doc.removeEventListener("pointerdown", this.handleOutside, true);
    this.doc.removeEventListener("mousedown", this.handleOutside, true);
    this.doc.removeEventListener("click", this.handleOutside, true);
    this.doc.removeEventListener("keydown", this.handleKeyDown, true);
    this.win?.removeEventListener("blur", this.handleWindowBlur);
    this.win?.removeEventListener("resize", this.handleWindowResize);
    if (options.restoreFocus && trigger && this.isTriggerFocusable(trigger)) {
      trigger.focus({ preventScroll: true });
    }
  }

  dispose(): void {
    this.close();
    this.element.removeEventListener("click", this.handleClick);
    this.element.remove();
  }

  private enabledItems(): HTMLButtonElement[] {
    return Array.from(
      this.element.querySelectorAll<HTMLButtonElement>(".wm-window-menu-item"),
    ).filter((item) => !item.disabled);
  }

  private position(anchor: HTMLElement): void {
    const rect = anchor.getBoundingClientRect();
    const viewportWidth =
      this.win?.innerWidth ?? this.doc.documentElement.clientWidth ?? 0;
    const viewportHeight =
      this.win?.innerHeight ?? this.doc.documentElement.clientHeight ?? 0;
    const width = this.element.offsetWidth || 200;
    const height =
      this.element.offsetHeight ||
      Math.max(24, this.element.childElementCount * 24);
    const margin = 4;
    const left = Math.min(
      Math.max(margin, rect.left),
      Math.max(margin, viewportWidth - width - margin),
    );
    let top = rect.bottom + 1;
    if (top + height > viewportHeight - margin) {
      top = Math.max(margin, rect.top - height - 1);
    }
    this.element.style.left = `${left}px`;
    this.element.style.top = `${top}px`;
  }

  private isTriggerFocusable(trigger: HTMLElement): boolean {
    return (
      trigger.isConnected &&
      !trigger.hidden &&
      trigger.closest("[hidden]") === null
    );
  }

  private focusAfterAction(
    trigger: HTMLElement | null,
    request: WindowMenuRequest,
  ): void {
    const active = this.doc.activeElement;
    const focusLost =
      active === null ||
      active === this.doc.body ||
      this.element.contains(active);
    if (!focusLost) {
      return;
    }
    if (trigger && this.isTriggerFocusable(trigger)) {
      trigger.focus({ preventScroll: true });
      return;
    }
    request.onFocusFallback?.();
  }

  private readonly handleClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const item = target.closest<HTMLButtonElement>(".wm-window-menu-item");
    if (!item || !this.element.contains(item) || item.disabled) {
      return;
    }
    const action = item.dataset["action"];
    const request = this.request;
    const trigger = this.trigger;
    if (!isAction(action) || !request) {
      return;
    }
    this.close();
    request.onSelect(action);
    this.focusAfterAction(trigger, request);
  };

  private readonly handleOutside = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Node)) {
      return;
    }
    if (this.element.contains(target)) {
      return;
    }
    if (this.trigger?.contains(target)) {
      return;
    }
    this.close();
  };

  private readonly handleWindowBlur = (): void => {
    this.close();
  };

  private readonly handleWindowResize = (): void => {
    this.close();
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.visible) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.close({ restoreFocus: true });
      return;
    }
    const target = event.target;
    if (!(target instanceof Node) || !this.element.contains(target)) {
      return;
    }
    if (event.key === "Tab") {
      // Let the browser continue the tab sequence from the restored trigger.
      this.close({ restoreFocus: true });
      return;
    }
    const items = this.enabledItems();
    if (items.length === 0) {
      return;
    }
    const active = this.doc.activeElement;
    const current =
      active instanceof HTMLButtonElement ? items.indexOf(active) : -1;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[current < 0 ? 0 : (current + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const index =
        current < 0 ? 0 : (current - 1 + items.length) % items.length;
      items[index]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const currentItem = current >= 0 ? items[current] : undefined;
      currentItem?.click();
    }
  };
}
