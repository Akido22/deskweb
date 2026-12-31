export interface ContextMenuItem {
  label: string;
  action: string;
  disabled?: boolean;
}

export interface ContextMenuOptions {
  /** Localised accessible name for the role="menu" popup. */
  ariaLabel?: string;
  /** Focus target when the previous element is no longer available. */
  onFocusFallback?: () => void;
}

function isFocusable(element: HTMLElement | null): element is HTMLElement {
  return (
    element !== null &&
    element.isConnected &&
    !element.hidden &&
    element.closest("[hidden]") === null &&
    !(element instanceof HTMLButtonElement && element.disabled)
  );
}

/**
 * Retro context menu shared by Start menu items, window/taskbar buttons,
 * shortcuts and the desktop. It focuses the first enabled command, supports
 * arrows/Home/End/Enter/Space/Escape, stays inside the viewport and returns
 * focus to the previous element after keyboard dismissal or an action that
 * does not move focus itself.
 */
export class ContextMenu {
  readonly element: HTMLDivElement;
  private readonly win: Window | null;
  private visible = false;
  private onSelect: ((action: string) => void) | null = null;
  private previousFocus: HTMLElement | null = null;
  private fallbackFocus: (() => void) | null = null;

  constructor(private readonly doc: Document) {
    this.win = doc.defaultView;
    this.element = doc.createElement("div");
    this.element.className = "context-menu";
    this.element.hidden = true;
    this.element.setAttribute("role", "menu");
    this.element.addEventListener("click", this.handleItemClick);
  }

  isOpen(): boolean {
    return this.visible;
  }

  show(
    items: ContextMenuItem[],
    x: number,
    y: number,
    onSelect: (action: string) => void,
    options: ContextMenuOptions = {},
  ): void {
    this.close();
    const active = this.doc.activeElement;
    this.previousFocus = active instanceof HTMLElement ? active : null;
    this.fallbackFocus = options.onFocusFallback ?? null;
    this.onSelect = onSelect;
    if (options.ariaLabel) {
      this.element.setAttribute("aria-label", options.ariaLabel);
    } else {
      this.element.removeAttribute("aria-label");
    }
    this.element.replaceChildren();
    for (const item of items) {
      const button = this.doc.createElement("button");
      button.type = "button";
      button.className = "context-menu-item";
      button.dataset["action"] = item.action;
      button.setAttribute("role", "menuitem");
      button.tabIndex = -1;
      button.textContent = item.label;
      button.disabled = item.disabled === true;
      this.element.append(button);
    }

    this.visible = true;
    this.element.hidden = false;
    const viewportWidth = this.win?.innerWidth ?? 0;
    const viewportHeight = this.win?.innerHeight ?? 0;
    const width = this.element.offsetWidth;
    const height = this.element.offsetHeight;
    const left = Math.min(Math.max(0, x), Math.max(0, viewportWidth - width));
    const top = Math.min(Math.max(0, y), Math.max(0, viewportHeight - height));
    this.element.style.left = `${left}px`;
    this.element.style.top = `${top}px`;

    this.doc.addEventListener("mousedown", this.handleOutside, true);
    this.doc.addEventListener("click", this.handleOutside, true);
    this.doc.addEventListener("keydown", this.handleKeyDown, true);
    this.win?.addEventListener("blur", this.handleWindowBlur);
    this.enabledItems()[0]?.focus({ preventScroll: true });
  }

  close(options: { restoreFocus?: boolean } = {}): void {
    if (!this.visible) {
      return;
    }
    const previousFocus = this.previousFocus;
    const fallbackFocus = this.fallbackFocus;
    this.visible = false;
    this.element.hidden = true;
    this.element.replaceChildren();
    this.onSelect = null;
    this.previousFocus = null;
    this.fallbackFocus = null;
    this.doc.removeEventListener("mousedown", this.handleOutside, true);
    this.doc.removeEventListener("click", this.handleOutside, true);
    this.doc.removeEventListener("keydown", this.handleKeyDown, true);
    this.win?.removeEventListener("blur", this.handleWindowBlur);
    if (options.restoreFocus) {
      this.restoreFocus(previousFocus, fallbackFocus);
    }
  }

  dispose(): void {
    this.close();
    this.element.removeEventListener("click", this.handleItemClick);
    this.element.remove();
  }

  private enabledItems(): HTMLButtonElement[] {
    return Array.from(
      this.element.querySelectorAll<HTMLButtonElement>(".context-menu-item"),
    ).filter((item) => !item.disabled);
  }

  private restoreFocus(
    previousFocus: HTMLElement | null,
    fallbackFocus: (() => void) | null,
  ): void {
    if (isFocusable(previousFocus)) {
      previousFocus.focus({ preventScroll: true });
    } else {
      fallbackFocus?.();
    }
  }

  private focusAfterAction(
    previousFocus: HTMLElement | null,
    fallbackFocus: (() => void) | null,
  ): void {
    const active = this.doc.activeElement;
    const focusLost =
      active === null ||
      active === this.doc.body ||
      this.element.contains(active) ||
      !active.isConnected ||
      (active instanceof HTMLElement && active.closest("[hidden]") !== null);
    if (focusLost) {
      this.restoreFocus(previousFocus, fallbackFocus);
    }
  }

  private readonly handleItemClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const item = target.closest<HTMLButtonElement>(".context-menu-item");
    if (!item || !this.element.contains(item) || item.disabled) {
      return;
    }
    const action = item.dataset["action"];
    const callback = this.onSelect;
    const previousFocus = this.previousFocus;
    const fallbackFocus = this.fallbackFocus;
    this.close();
    if (action && callback) {
      callback(action);
    }
    this.focusAfterAction(previousFocus, fallbackFocus);
  };

  private readonly handleOutside = (event: MouseEvent): void => {
    const target = event.target;
    if (target instanceof Node && this.element.contains(target)) {
      return;
    }
    this.close();
  };

  private readonly handleWindowBlur = (): void => {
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
