export const TOAST_TTL_MS = 3000;
const MAX_TOASTS = 3;

/**
 * Non-interactive notification stack. Toasts auto-dismiss and never capture
 * pointer events, so they cannot block window or taskbar clicks.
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

  show(message: string): void {
    const toast = this.doc.createElement("div");
    toast.className = "wm-toast";
    toast.setAttribute("role", "status");
    toast.textContent = message;
    this.element.append(toast);

    while (this.element.childElementCount > MAX_TOASTS) {
      this.element.firstElementChild?.remove();
    }

    const timer = setTimeout(() => {
      this.timers.delete(timer);
      toast.remove();
    }, TOAST_TTL_MS);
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
