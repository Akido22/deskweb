export const TOAST_TTL_MS = 3000;
const MAX_TOASTS = 3;

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  action?: ToastAction;
  durationMs?: number;
}

/**
 * Non-interactive notification stack by default. Toasts auto-dismiss and never
 * capture pointer events; an actionable toast (e.g. a calendar reminder with
 * "Snooze") opts into pointer events for its button only.
 */
export class ToastStack {
  readonly element: HTMLDivElement;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(private readonly doc: Document) {
    this.element = this.doc.createElement("div");
    this.element.className = "wm-toasts";
    this.element.setAttribute("aria-live", "polite");
    this.element.setAttribute("aria-atomic", "false");
  }

  show(message: string, options: ToastOptions = {}): void {
    const toast = this.doc.createElement("div");
    toast.className = "wm-toast";
    toast.setAttribute("role", "status");

    let timer: ReturnType<typeof setTimeout> | null = null;
    const remove = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
        this.timers.delete(timer);
        timer = null;
      }
      toast.remove();
    };

    if (options.action) {
      toast.classList.add("wm-toast-actionable");
      const text = this.doc.createElement("span");
      text.className = "wm-toast-text";
      text.textContent = message;
      const button = this.doc.createElement("button");
      button.type = "button";
      button.className = "wm-toast-action";
      button.textContent = options.action.label;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        try {
          options.action?.onClick();
        } catch (error) {
          console.error(
            `[toast] Action failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        remove();
      });
      toast.append(text, button);
    } else {
      toast.textContent = message;
    }

    this.element.append(toast);

    while (this.element.childElementCount > MAX_TOASTS) {
      this.element.firstElementChild?.remove();
    }

    timer = setTimeout(
      remove,
      options.durationMs !== undefined && options.durationMs > 0
        ? options.durationMs
        : TOAST_TTL_MS,
    );
    this.timers.add(timer);
  }

  dispose(): void {
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.element.remove();
  }
}
