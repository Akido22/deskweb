import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  InstallPromptController,
  isStandaloneMode,
  type InstallSnapshot,
} from "../src/pwa/install";
import {
  OFFLINE_BANNER_TTL_MS,
  PwaOfflineBanner,
  PwaUpdateBanner,
} from "../src/pwa/notices";

interface InstallEventFixture {
  event: Event;
  promptCalls: () => number;
}

function createInstallEvent(
  outcome: "accepted" | "dismissed" = "accepted",
): InstallEventFixture {
  let promptCalls = 0;
  const event = new Event("beforeinstallprompt", { cancelable: true });
  Object.defineProperties(event, {
    prompt: {
      value: () => {
        promptCalls += 1;
        return Promise.resolve();
      },
    },
    userChoice: {
      value: Promise.resolve({ outcome, platform: "web" }),
    },
    platforms: { value: ["web"] },
  });
  return { event, promptCalls: () => promptCalls };
}

describe("PWA install prompt", () => {
  let controller: InstallPromptController | null = null;

  afterEach(() => {
    controller?.detach();
    controller = null;
  });

  it("captures beforeinstallprompt and consumes the deferred prompt", async () => {
    controller = new InstallPromptController(window);
    controller.attach();
    const snapshots: InstallSnapshot[] = [];
    const unsubscribe = controller.subscribe((snapshot) => {
      snapshots.push(snapshot);
    });

    expect(controller.snapshot()).toEqual({
      availability: "unavailable",
      canPrompt: false,
    });

    const { event, promptCalls } = createInstallEvent("accepted");
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(controller.snapshot()).toEqual({
      availability: "installable",
      canPrompt: true,
    });
    await expect(controller.promptInstall()).resolves.toBe("accepted");
    expect(promptCalls()).toBe(1);
    expect(controller.snapshot()).toEqual({
      availability: "unavailable",
      canPrompt: false,
    });
    await expect(controller.promptInstall()).resolves.toBe("unavailable");
    expect(promptCalls()).toBe(1);
    expect(snapshots.at(-1)).toEqual({
      availability: "unavailable",
      canPrompt: false,
    });
    unsubscribe();
  });

  it("reports a dismissed prompt and then becomes unavailable", async () => {
    controller = new InstallPromptController(window);
    controller.attach();
    const { event, promptCalls } = createInstallEvent("dismissed");
    window.dispatchEvent(event);

    await expect(controller.promptInstall()).resolves.toBe("dismissed");
    expect(promptCalls()).toBe(1);
    expect(controller.snapshot().availability).toBe("unavailable");
  });

  it("marks the app as installed on appinstalled", () => {
    controller = new InstallPromptController(window);
    controller.attach();
    const { event } = createInstallEvent();
    window.dispatchEvent(event);
    window.dispatchEvent(new Event("appinstalled"));

    expect(controller.snapshot()).toEqual({
      availability: "installed",
      canPrompt: false,
    });
    expect(event.defaultPrevented).toBe(true);
  });

  it("ignores events that are not install prompts", () => {
    controller = new InstallPromptController(window);
    controller.attach();
    const event = new Event("beforeinstallprompt", { cancelable: true });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    expect(controller.snapshot().availability).toBe("unavailable");
  });

  it("detects standalone display mode and iOS standalone", () => {
    expect(
      isStandaloneMode({
        matchMedia: () => ({ matches: true }),
        navigator: {},
      }),
    ).toBe(true);
    expect(
      isStandaloneMode({
        matchMedia: () => ({ matches: false }),
        navigator: { standalone: true },
      }),
    ).toBe(true);
    expect(
      isStandaloneMode({
        matchMedia: () => ({ matches: false }),
        navigator: {},
      }),
    ).toBe(false);
  });
});

describe("PWA notices", () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it("shows an update banner with accessible Reload and Later actions", () => {
    const onReload = vi.fn();
    const onLater = vi.fn();
    const banner = new PwaUpdateBanner(document, { onReload, onLater });
    document.body.append(banner.element);

    expect(banner.element.hidden).toBe(true);
    expect(banner.element.getAttribute("role")).toBe("status");
    expect(banner.element.getAttribute("aria-live")).toBe("polite");

    banner.show();
    expect(banner.element.hidden).toBe(false);
    const reload =
      banner.element.querySelector<HTMLButtonElement>(".pwa-update-reload");
    const later =
      banner.element.querySelector<HTMLButtonElement>(".pwa-update-later");
    expect(reload?.textContent).toBe("Reload");
    expect(later?.textContent).toBe("Later");

    reload?.click();
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(reload?.disabled).toBe(true);
    later?.click();
    expect(onLater).toHaveBeenCalledTimes(1);
    expect(banner.element.hidden).toBe(true);
    banner.dispose();
  });

  it("announces offline readiness and hides automatically", () => {
    vi.useFakeTimers();
    try {
      const banner = new PwaOfflineBanner(document);
      document.body.append(banner.element);
      expect(banner.element.hidden).toBe(true);

      banner.show();
      expect(banner.element.hidden).toBe(false);
      vi.advanceTimersByTime(OFFLINE_BANNER_TTL_MS);
      expect(banner.element.hidden).toBe(true);
      banner.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets the user dismiss the offline banner", () => {
    const banner = new PwaOfflineBanner(document);
    document.body.append(banner.element);
    banner.show();
    banner.element
      .querySelector<HTMLButtonElement>(".pwa-offline-dismiss")
      ?.click();
    expect(banner.element.hidden).toBe(true);
    banner.dispose();
  });
});
