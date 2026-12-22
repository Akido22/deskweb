/** Minimal shape of the browser `beforeinstallprompt` event. */
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: readonly string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export type InstallAvailability = "installable" | "installed" | "unavailable";

export interface InstallSnapshot {
  availability: InstallAvailability;
  canPrompt: boolean;
}

export type InstallOutcome = "accepted" | "dismissed" | "unavailable";

type InstallListener = (snapshot: InstallSnapshot) => void;

function isBeforeInstallPromptEvent(
  event: Event,
): event is BeforeInstallPromptEvent {
  const candidate = event as Partial<BeforeInstallPromptEvent>;
  return (
    typeof candidate.prompt === "function" &&
    typeof (candidate.userChoice as PromiseLike<unknown> | undefined)?.then ===
      "function"
  );
}

/** Minimal window surface needed to detect standalone display mode. */
export interface StandaloneEnvironment {
  matchMedia?: (query: string) => { matches: boolean };
  navigator: { standalone?: boolean; userAgent?: string };
}

/** True when the page is already running as an installed standalone app. */
export function isStandaloneMode(win: StandaloneEnvironment): boolean {
  const matches = (query: string): boolean =>
    typeof win.matchMedia === "function" && win.matchMedia(query).matches;
  if (
    matches("(display-mode: standalone)") ||
    matches("(display-mode: minimal-ui)")
  ) {
    return true;
  }
  return win.navigator.standalone === true;
}

/**
 * Tracks installability. The `beforeinstallprompt` event must be captured
 * early (before the browser decides to show its own install UI) and can only
 * be used once, so the deferred event is consumed by `promptInstall()`.
 */
export class InstallPromptController {
  private deferred: BeforeInstallPromptEvent | null = null;
  private installed: boolean;
  private attached = false;
  private prompting = false;
  private readonly listeners = new Set<InstallListener>();

  constructor(private readonly target: Window) {
    this.installed = isStandaloneMode(target);
  }

  attach(): void {
    if (this.attached) {
      return;
    }
    this.attached = true;
    this.target.addEventListener(
      "beforeinstallprompt",
      this.handleBeforeInstallPrompt,
    );
    this.target.addEventListener("appinstalled", this.handleAppInstalled);
  }

  detach(): void {
    if (!this.attached) {
      return;
    }
    this.attached = false;
    this.target.removeEventListener(
      "beforeinstallprompt",
      this.handleBeforeInstallPrompt,
    );
    this.target.removeEventListener("appinstalled", this.handleAppInstalled);
  }

  snapshot(): InstallSnapshot {
    if (this.installed) {
      return { availability: "installed", canPrompt: false };
    }
    if (this.deferred) {
      return { availability: "installable", canPrompt: true };
    }
    return { availability: "unavailable", canPrompt: false };
  }

  subscribe(listener: InstallListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  async promptInstall(): Promise<InstallOutcome> {
    const event = this.deferred;
    if (!event || this.installed || this.prompting) {
      return "unavailable";
    }
    this.prompting = true;
    try {
      await event.prompt();
      const choice = await event.userChoice;
      this.deferred = null;
      return choice.outcome === "accepted" ? "accepted" : "dismissed";
    } catch {
      return "unavailable";
    } finally {
      this.prompting = false;
      this.notify();
    }
  }

  private readonly handleBeforeInstallPrompt = (event: Event): void => {
    if (!isBeforeInstallPromptEvent(event)) {
      return;
    }
    event.preventDefault();
    this.deferred = event;
    this.notify();
  };

  private readonly handleAppInstalled = (): void => {
    this.deferred = null;
    this.installed = true;
    this.notify();
  };

  private notify(): void {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

/** Shared controller wired to the app window by `main.ts`. */
export const installPrompt = new InstallPromptController(window);
