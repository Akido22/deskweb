import "./styles/palette.css";
import "./styles/base.css";
import "./apps/apps.css";
import "./wm/styles.css";
import "./styles/pwa.css";
import "./styles/a11y.css";
import { registerSW } from "virtual:pwa-register";
import { registerApps } from "./apps";
import { runBoot } from "./boot/boot";
import {
  APP_OPEN_EVENT,
  FILE_OPEN_EVENT,
  POWER_OFF_EVENT,
  kernelBus,
  type AppOpenEvent,
  type FileOpenEvent,
} from "./kernel/bus";
import { initPersistence } from "./persistence/desktop";
import { installPrompt } from "./pwa/install";
import { PwaOfflineBanner, PwaUpdateBanner } from "./pwa/notices";
import {
  RELOAD_REQUEST_EVENT,
  WM_RESET_LAYOUT_EVENT,
  applyStoredSettings,
  shouldStartInGui,
} from "./settings/store";
import { createWindowManager } from "./wm/wm";

function isAppOpenEvent(payload: unknown): payload is AppOpenEvent {
  return (
    typeof payload === "object" &&
    payload !== null &&
    typeof (payload as { appId?: unknown }).appId === "string" &&
    Array.isArray((payload as { args?: unknown }).args) &&
    (payload as { args: unknown[] }).args.every(
      (arg) => typeof arg === "string",
    )
  );
}

function isFileOpenEvent(payload: unknown): payload is FileOpenEvent {
  return (
    typeof payload === "object" &&
    payload !== null &&
    typeof (payload as { path?: unknown }).path === "string"
  );
}

function isPngPath(path: string): boolean {
  return /\.png$/i.test(path.trim());
}

// Apply the persisted theme, wallpaper and accent before the desktop mounts.
applyStoredSettings(document);

// PWA: capture installability early and show a reload prompt for a waiting
// service worker instead of silently updating behind the user's back.
installPrompt.attach();
const updateBanner = new PwaUpdateBanner(document, {
  onReload: () => {
    void updateServiceWorker?.(true);
  },
});
const offlineBanner = new PwaOfflineBanner(document);
document.body.append(updateBanner.element, offlineBanner.element);
let updateServiceWorker: ((reloadPage?: boolean) => Promise<void>) | null =
  null;
updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh: () => {
    updateBanner.show();
  },
  onOfflineReady: () => {
    offlineBanner.show();
  },
  onRegisterError: (error) => {
    console.warn(
      `DeskWeb: service worker registration failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  },
});

const root = document.querySelector<HTMLElement>("#app");

if (root) {
  void runBoot({
    root,
    onReady: (context) => {
      registerApps(context.apps);
      const wm = createWindowManager({
        vfs: context.vfs,
        shell: context.shell,
        apps: context.apps,
      });
      wm.mount(root);
      initPersistence({ vfs: context.vfs, wm, window });

      const shellHost = root.querySelector<HTMLElement>("#shell-host");
      const wmRoot = root.querySelector<HTMLElement>("#wm");
      if (wmRoot) {
        wmRoot.hidden = true;
      }
      shellHost?.querySelector<HTMLInputElement>(".terminal-input")?.focus();

      const showShell = (): void => {
        if (wmRoot) {
          wmRoot.hidden = true;
        }
        if (shellHost) {
          shellHost.hidden = false;
          shellHost.querySelector<HTMLInputElement>(".terminal-input")?.focus();
        }
        context.shell.context.io.writeLine("Type 'exit' to power off DeskWeb.");
      };

      const showWindowManager = (): void => {
        if (shellHost) {
          shellHost.hidden = true;
        }
        if (wmRoot) {
          wmRoot.hidden = false;
        }
      };

      const showPowerOff = (): void => {
        if (document.getElementById("halt")) {
          return;
        }
        if (shellHost) {
          shellHost.hidden = true;
        }
        if (wmRoot) {
          wmRoot.hidden = true;
        }

        const halt = document.createElement("div");
        halt.id = "halt";
        halt.className = "halt-screen";

        const screen = document.createElement("pre");
        screen.className = "halt-screen-text";
        screen.textContent =
          "DeskWeb 0.8.0 «Beige»\n\nSystem halted.\nIt is now safe to close this tab.";

        const powerOnButton = document.createElement("button");
        powerOnButton.type = "button";
        powerOnButton.className = "halt-screen-button";
        powerOnButton.textContent = "Power on";
        powerOnButton.addEventListener("click", () => {
          window.location.reload();
        });

        halt.append(screen, powerOnButton);
        root.append(halt);
      };

      context.shell.context.requestWinMode = showWindowManager;
      context.shell.context.requestExit = showShell;

      // Settings data actions ask the host page to reload or reset the layout.
      window.addEventListener(RELOAD_REQUEST_EVENT, () => {
        window.location.reload();
      });
      window.addEventListener(WM_RESET_LAYOUT_EVENT, () => {
        wm.resetLayout();
        window.location.reload();
      });

      // System → Start mode: open the GUI automatically after boot when chosen.
      if (shouldStartInGui()) {
        showWindowManager();
      }

      kernelBus.on(APP_OPEN_EVENT, (payload) => {
        if (!isAppOpenEvent(payload)) {
          return;
        }
        showWindowManager();
        try {
          wm.open(payload.appId, payload.args);
        } catch (error) {
          console.error(
            `DeskWeb: could not open ${payload.appId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      });

      kernelBus.on(POWER_OFF_EVENT, () => {
        showPowerOff();
      });

      kernelBus.on(FILE_OPEN_EVENT, (payload) => {
        if (!isFileOpenEvent(payload)) {
          return;
        }
        showWindowManager();
        const appId = isPngPath(payload.path) ? "paint" : "notepad";
        try {
          wm.open(appId, { path: payload.path });
        } catch (error) {
          console.error(
            `DeskWeb: could not open ${payload.path}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      });

      console.info(`DeskWeb ready (VFS backend: ${context.vfsBackend})`);
    },
    onError: (error) => {
      console.error(
        `DeskWeb boot halted: ${error.code} — ${error.message}`,
        error.cause,
      );
    },
  });
}
