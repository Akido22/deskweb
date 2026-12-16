import { createIconElement } from "./window";

export interface TaskbarOptions {
  onStart(): void;
  onWindowClick(windowId: string): void;
}

/**
 * Bottom taskbar: Start button, one button per open window, and the HH:MM clock.
 */
export class Taskbar {
  readonly element: HTMLDivElement;
  private readonly windowsEl: HTMLDivElement;
  private readonly clockEl: HTMLDivElement;
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly clockTimer: ReturnType<typeof setInterval>;

  constructor(
    private readonly doc: Document,
    private readonly options: TaskbarOptions,
  ) {
    this.element = doc.createElement("div");
    this.element.className = "wm-taskbar";

    const startButton = doc.createElement("button");
    startButton.type = "button";
    startButton.className = "taskbar-start";
    startButton.textContent = "Start";
    startButton.title = "Start menu";
    startButton.addEventListener("click", (event) => {
      event.stopPropagation();
      this.options.onStart();
    });

    this.windowsEl = doc.createElement("div");
    this.windowsEl.className = "taskbar-windows";

    this.clockEl = doc.createElement("div");
    this.clockEl.className = "taskbar-clock";
    this.clockEl.title = "Clock";

    this.element.append(startButton, this.windowsEl, this.clockEl);
    this.updateClock();
    this.clockTimer = setInterval(() => {
      this.updateClock();
    }, 30_000);
  }

  addWindow(windowId: string, title: string, icon: string): void {
    if (this.buttons.has(windowId)) {
      return;
    }
    const button = this.doc.createElement("button");
    button.type = "button";
    button.className = "taskbar-window-button";
    button.dataset["windowId"] = windowId;
    button.title = title;

    const iconEl = createIconElement(this.doc, icon, "taskbar-window-icon");
    const titleEl = this.doc.createElement("span");
    titleEl.className = "taskbar-window-title";
    titleEl.textContent = title;
    button.append(iconEl, titleEl);

    button.addEventListener("click", () => {
      this.options.onWindowClick(windowId);
    });
    this.buttons.set(windowId, button);
    this.windowsEl.append(button);
  }

  removeWindow(windowId: string): void {
    const button = this.buttons.get(windowId);
    if (!button) {
      return;
    }
    button.remove();
    this.buttons.delete(windowId);
  }

  updateWindowTitle(windowId: string, title: string): void {
    const button = this.buttons.get(windowId);
    if (!button) {
      return;
    }
    button.title = title;
    const titleElement = button.querySelector<HTMLElement>(
      ".taskbar-window-title",
    );
    if (titleElement) {
      titleElement.textContent = title;
    }
  }

  setActive(windowId: string | null): void {
    for (const [id, button] of this.buttons) {
      const active = id === windowId;
      button.classList.toggle("taskbar-window-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
  }

  updateClock(): void {
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    this.clockEl.textContent = `${hours}:${minutes}`;
  }

  dispose(): void {
    clearInterval(this.clockTimer);
    this.buttons.clear();
    this.element.remove();
  }
}
