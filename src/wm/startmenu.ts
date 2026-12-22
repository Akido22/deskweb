export interface StartMenuOptions {
  onOpenApp(appId: string): void;
  onToggleMode(): void;
  onShutdown(): void;
  getModeLabel(): string;
}

const START_APPS = [
  { appId: "notepad", label: "Notepad" },
  { appId: "calc", label: "Calculator" },
  { appId: "fm", label: "File Manager" },
  { appId: "paint", label: "Paint" },
  { appId: "terminal", label: "Terminal" },
  { appId: "settings", label: "Settings" },
  { appId: "taskmgr", label: "Task Manager" },
  { appId: "clock", label: "Clock" },
  { appId: "recycle", label: "Recycle Bin" },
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
    this.element.hidden = true;

    for (const item of START_APPS) {
      const button = this.createItem(item.label);
      button.dataset["appId"] = item.appId;
      button.addEventListener("click", () => {
        this.options.onOpenApp(item.appId);
        this.close();
      });
      this.element.append(button);
    }

    this.element.append(this.createSeparator());

    this.modeButton = this.createItem("Window mode: Floating");
    this.modeButton.dataset["action"] = "mode";
    this.modeButton.addEventListener("click", () => {
      this.options.onToggleMode();
      this.updateModeLabel();
      this.close();
    });
    this.element.append(this.modeButton);

    const aboutButton = this.createItem("About");
    aboutButton.dataset["appId"] = "about";
    aboutButton.addEventListener("click", () => {
      this.options.onOpenApp("about");
      this.close();
    });
    this.element.append(aboutButton);

    this.element.append(this.createSeparator());

    const shutdownButton = this.createItem("Shutdown");
    shutdownButton.dataset["action"] = "shutdown";
    shutdownButton.addEventListener("click", () => {
      this.options.onShutdown();
      this.close();
    });
    this.element.append(shutdownButton);

    const hint = doc.createElement("div");
    hint.className = "start-menu-hint";
    hint.textContent = "F1 Start · Alt+Q Switch · Alt+W Close";
    hint.title =
      "Alt+Tab / Shift+Alt+Tab switch windows; Alt+F4 closes; Meta opens Start. " +
      "Browser-safe: Alt+Q / Shift+Alt+Q, Alt+W, F1. Escape closes menus.";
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
  }

  close(): void {
    if (!this.visible) {
      return;
    }
    this.visible = false;
    this.element.hidden = true;
    this.doc.removeEventListener("click", this.handleDocumentClick);
    this.doc.removeEventListener("keydown", this.handleKeyDown);
  }

  updateModeLabel(): void {
    this.modeButton.textContent = `Window mode: ${this.options.getModeLabel()}`;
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
    }
  };

  private createItem(label: string): HTMLButtonElement {
    const button = this.doc.createElement("button");
    button.type = "button";
    button.className = "start-menu-item";
    button.textContent = label;
    return button;
  }

  private createSeparator(): HTMLDivElement {
    const separator = this.doc.createElement("div");
    separator.className = "start-menu-separator";
    return separator;
  }
}
