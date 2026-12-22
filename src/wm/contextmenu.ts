export interface ContextMenuItem {
  label: string;
  action: string;
  disabled?: boolean;
}

/**
 * Small retro context menu shared by taskbar window buttons and the taskbar
 * background. It closes on outside clicks and Escape and stays inside the
 * viewport.
 */
export class ContextMenu {
  readonly element: HTMLDivElement;
  private readonly win: Window | null;
  private visible = false;
  private onSelect: ((action: string) => void) | null = null;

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
  ): void {
    this.close();
    this.onSelect = onSelect;
    this.element.replaceChildren();
    for (const item of items) {
      const button = this.doc.createElement("button");
      button.type = "button";
      button.className = "context-menu-item";
      button.dataset["action"] = item.action;
      button.setAttribute("role", "menuitem");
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
  }

  close(): void {
    if (!this.visible) {
      return;
    }
    this.visible = false;
    this.element.hidden = true;
    this.onSelect = null;
    this.doc.removeEventListener("mousedown", this.handleOutside, true);
    this.doc.removeEventListener("click", this.handleOutside, true);
    this.doc.removeEventListener("keydown", this.handleKeyDown, true);
  }

  dispose(): void {
    this.close();
    this.element.removeEventListener("click", this.handleItemClick);
    this.element.remove();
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
    this.close();
    if (action && callback) {
      callback(action);
    }
  };

  private readonly handleOutside = (event: MouseEvent): void => {
    const target = event.target;
    if (target instanceof Node && this.element.contains(target)) {
      return;
    }
    this.close();
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.close();
  };
}
