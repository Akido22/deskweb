import { t } from "../i18n";

export interface StartMenuOptions {
  onOpenApp(appId: string): void;
  onToggleMode(): void;
  onShutdown(): void;
  getModeLabel(): string;
  onOpenChange?(open: boolean): void;
  onRequestStartFocus?(): void;
}

const START_APPS = [
  { appId: "notepad", labelKey: "app.notepad.title" },
  { appId: "calc", labelKey: "app.calc.title" },
  { appId: "fm", labelKey: "app.fm.title" },
  { appId: "paint", labelKey: "app.paint.title" },
  { appId: "terminal", labelKey: "app.terminal.title" },
  { appId: "settings", labelKey: "app.settings.title" },
  { appId: "taskmgr", labelKey: "app.taskmgr.title" },
  { appId: "clock", labelKey: "app.clock.title" },
  { appId: "recycle", labelKey: "app.recycle.title" },
];

/** Start menu with app launches, window mode toggle and Shutdown. */
export class StartMenu {
  readonly element: HTMLDivElement;
  private readonly modeButton: HTMLButtonElement;
  private visible = false;

  constructor(
    private readonly doc: Document,
    private readonly options: StartMenuOptions,
  ) {
    this.element = doc.createElement("div");
    this.element.className = "start-menu";
    this.element.id = "start-menu";
    this.element.hidden = true;
    this.element.setAttribute("role", "menu");
    this.element.setAttribute("aria-label", t("start.aria"));

    for (const item of START_APPS) {
      const button = this.createItem(t(item.labelKey));
      button.dataset["appId"] = item.appId;
      button.addEventListener("click", () => {
        this.options.onOpenApp(item.appId);
        this.close();
      });
      this.element.append(button);
    }

    this.element.append(this.createSeparator());

    this.modeButton = this.createItem(
      t("start.mode", { mode: this.options.getModeLabel() }),
    );
    this.modeButton.dataset["action"] = "mode";
    this.modeButton.addEventListener("click", () => {
      this.options.onToggleMode();
      this.updateModeLabel();
      this.close();
    });
    this.element.append(this.modeButton);

    const aboutButton = this.createItem(t("start.about"));
    aboutButton.dataset["appId"] = "about";
    aboutButton.addEventListener("click", () => {
      this.options.onOpenApp("about");
      this.close();
    });
    this.element.append(aboutButton);

    this.element.append(this.createSeparator());

    const shutdownButton = this.createItem(t("start.shutdown"));
    shutdownButton.dataset["action"] = "shutdown";
    shutdownButton.addEventListener("click", () => {
      this.options.onShutdown();
      this.close();
    });
    this.element.append(shutdownButton);

    const hint = doc.createElement("div");
    hint.className = "start-menu-hint";
    hint.textContent = t("start.hint");
    hint.title = t("start.hint.title");
    this.element.append(hint);

    this.updateModeLabel();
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
    this.doc.removeEventListener("click", this.handleDocumentClick);
    this.doc.removeEventListener("keydown", this.handleKeyDown);
    this.options.onOpenChange?.(false);
    if (focusWasInside) {
      this.options.onRequestStartFocus?.();
    }
  }

  updateModeLabel(): void {
    this.modeButton.textContent = t("start.mode", {
      mode: this.options.getModeLabel(),
    });
  }

  dispose(): void {
    this.close();
    this.element.remove();
  }

  private readonly handleDocumentClick = (event: MouseEvent): void => {
    const target = event.target;
    if (target instanceof Node && this.element.contains(target)) {
      return;
    }
    this.close();
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      this.close();
      return;
    }

    const target = event.target;
    if (!(target instanceof Node) || !this.element.contains(target)) {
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

  private menuItems(): HTMLButtonElement[] {
    return Array.from(
      this.element.querySelectorAll<HTMLButtonElement>(".start-menu-item"),
    ).filter((item) => !item.disabled);
  }

  private focusItemAt(index: number): void {
    this.menuItems()[index]?.focus();
  }

  private createItem(label: string): HTMLButtonElement {
    const button = this.doc.createElement("button");
    button.type = "button";
    button.className = "start-menu-item";
    button.textContent = label;
    button.tabIndex = -1;
    button.setAttribute("role", "menuitem");
    return button;
  }

  private createSeparator(): HTMLDivElement {
    const separator = this.doc.createElement("div");
    separator.className = "start-menu-separator";
    separator.setAttribute("role", "separator");
    return separator;
  }
}
