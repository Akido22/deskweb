export const OFFLINE_BANNER_TTL_MS = 6000;

export interface UpdateBannerOptions {
  onReload(): void;
  onLater?(): void;
}

function createBanner(doc: Document, className: string): HTMLDivElement {
  const banner = doc.createElement("div");
  banner.className = `pwa-banner ${className}`;
  banner.hidden = true;
  banner.setAttribute("role", "status");
  banner.setAttribute("aria-live", "polite");
  banner.setAttribute("aria-atomic", "true");
  return banner;
}

function createAction(
  doc: Document,
  className: string,
  label: string,
): HTMLButtonElement {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = `pwa-banner-action ${className}`;
  button.textContent = label;
  return button;
}

/** Prompts for a waiting service worker and offers Reload/Later. */
export class PwaUpdateBanner {
  readonly element: HTMLDivElement;
  private readonly reloadButton: HTMLButtonElement;
  private readonly laterButton: HTMLButtonElement;

  constructor(
    doc: Document,
    private readonly options: UpdateBannerOptions,
  ) {
    this.element = createBanner(doc, "pwa-update-banner");
    const text = doc.createElement("span");
    text.className = "pwa-banner-text";
    text.textContent =
      "A new version of DeskWeb is available. Reload to update.";

    this.reloadButton = createAction(doc, "pwa-update-reload", "Reload");
    this.reloadButton.addEventListener("click", () => {
      this.reloadButton.disabled = true;
      this.reloadButton.textContent = "Reloading...";
      this.options.onReload();
    });

    this.laterButton = createAction(doc, "pwa-update-later", "Later");
    this.laterButton.addEventListener("click", () => {
      this.hide();
      this.options.onLater?.();
    });

    this.element.append(text, this.reloadButton, this.laterButton);
  }

  show(): void {
    this.element.hidden = false;
  }

  hide(): void {
    this.element.hidden = true;
  }

  dispose(): void {
    this.element.remove();
  }
}

/** First-run confirmation that the application now works offline. */
export class PwaOfflineBanner {
  readonly element: HTMLDivElement;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(doc: Document) {
    this.element = createBanner(doc, "pwa-offline-banner");
    const text = doc.createElement("span");
    text.className = "pwa-banner-text";
    text.textContent = "DeskWeb is ready to work offline.";
    const dismiss = createAction(doc, "pwa-offline-dismiss", "Dismiss");
    dismiss.setAttribute("aria-label", "Dismiss offline notification");
    dismiss.addEventListener("click", () => {
      this.hide();
    });
    this.element.append(text, dismiss);
  }

  show(): void {
    this.element.hidden = false;
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.hide();
    }, OFFLINE_BANNER_TTL_MS);
  }

  hide(): void {
    this.element.hidden = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  dispose(): void {
    this.hide();
    this.element.remove();
  }
}
