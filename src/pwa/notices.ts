import { t } from "../i18n";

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
  private readonly text: HTMLSpanElement;
  private readonly reloadButton: HTMLButtonElement;
  private readonly laterButton: HTMLButtonElement;

  constructor(
    doc: Document,
    private readonly options: UpdateBannerOptions,
  ) {
    this.element = createBanner(doc, "pwa-update-banner");
    const text = doc.createElement("span");
    text.className = "pwa-banner-text";
    text.textContent = t("pwa.updateAvailable");
    this.text = text;

    this.reloadButton = createAction(doc, "pwa-update-reload", t("pwa.reload"));
    this.reloadButton.addEventListener("click", () => {
      this.reloadButton.disabled = true;
      this.reloadButton.textContent = t("pwa.reloading");
      this.options.onReload();
    });

    this.laterButton = createAction(doc, "pwa-update-later", t("pwa.later"));
    this.laterButton.addEventListener("click", () => {
      this.hide();
      this.options.onLater?.();
    });

    this.element.append(text, this.reloadButton, this.laterButton);
  }

  show(): void {
    this.element.hidden = false;
  }

  /** Re-label the banner after an interface language change. */
  refreshLabels(): void {
    this.text.textContent = t("pwa.updateAvailable");
    this.reloadButton.textContent = this.reloadButton.disabled
      ? t("pwa.reloading")
      : t("pwa.reload");
    this.laterButton.textContent = t("pwa.later");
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
  private readonly text: HTMLSpanElement;
  private readonly dismiss: HTMLButtonElement;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(doc: Document) {
    this.element = createBanner(doc, "pwa-offline-banner");
    const text = doc.createElement("span");
    text.className = "pwa-banner-text";
    text.textContent = t("pwa.offlineReady");
    const dismiss = createAction(doc, "pwa-offline-dismiss", t("pwa.dismiss"));
    dismiss.setAttribute("aria-label", t("pwa.dismissOffline"));
    this.text = text;
    this.dismiss = dismiss;
    dismiss.addEventListener("click", () => {
      this.hide();
    });
    this.element.append(text, dismiss);
  }

  /** Re-label the banner after an interface language change. */
  refreshLabels(): void {
    this.text.textContent = t("pwa.offlineReady");
    this.dismiss.textContent = t("pwa.dismiss");
    this.dismiss.setAttribute("aria-label", t("pwa.dismissOffline"));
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

/**
 * Persistent, dismissible notice for storage and offline-mode problems.
 * Unlike the PWA banners it never hides on a timer: the user must acknowledge
 * that changes may not be saved.
 */
export class SystemNoticeBanner {
  readonly element: HTMLDivElement;
  private readonly text: HTMLSpanElement;
  private readonly dismiss: HTMLButtonElement;
  private key: string | null = null;

  constructor(doc: Document) {
    this.element = createBanner(doc, "system-notice-banner");
    this.element.setAttribute("role", "alert");
    this.element.setAttribute("aria-live", "assertive");
    this.element.setAttribute("aria-atomic", "true");
    const text = doc.createElement("span");
    text.className = "pwa-banner-text";
    this.text = text;
    this.dismiss = createAction(doc, "system-notice-dismiss", t("pwa.dismiss"));
    this.dismiss.setAttribute("aria-label", t("pwa.dismiss"));
    this.dismiss.addEventListener("click", () => {
      this.hide();
    });
    this.element.append(text, this.dismiss);
  }

  /** Show (or replace) a notice using an i18n key. */
  showKey(key: string): void {
    this.key = key;
    this.text.textContent = t(key);
    this.element.hidden = false;
  }

  /** Re-label the notice after a live language change. */
  refreshLabels(): void {
    if (this.key !== null) {
      this.text.textContent = t(this.key);
    }
    this.dismiss.textContent = t("pwa.dismiss");
    this.dismiss.setAttribute("aria-label", t("pwa.dismiss"));
  }

  hide(): void {
    this.element.hidden = true;
  }

  dispose(): void {
    this.hide();
    this.element.remove();
  }
}
