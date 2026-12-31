import "./styles/palette.css";
import "./styles/base.css";
import "./styles/dialogs.css";
import "./apps/apps.css";
import "./wm/styles.css";
import "./styles/pwa.css";
import "./styles/a11y.css";
import "./styles/motion.css";
import "./styles/win311.css";
import { registerSW } from "virtual:pwa-register";
import { runBoot } from "./boot/boot";
import {
  APP_OPEN_EVENT,
  FILE_OPEN_EVENT,
  POWER_OFF_EVENT,
  kernelBus,
  type AppOpenEvent,
  type FileOpenEvent,
} from "./kernel/bus";
import { disposePersistence, initPersistence } from "./persistence/desktop";
import { installPrompt } from "./pwa/install";
import { getLanguage, t } from "./i18n";
import {
  PwaOfflineBanner,
  PwaUpdateBanner,
  SystemNoticeBanner,
} from "./pwa/notices";
import {
  RELOAD_REQUEST_EVENT,
  SETTINGS_CHANGED_EVENT,
  WM_RESET_LAYOUT_EVENT,
  applyStoredSettings,
  registerKnownAppIds,
  resolveFileApp,
  shouldStartInGui,
} from "./settings/store";
import { createWindowManager } from "./wm/wm";
import {
  ensureDeskWebGlobal,
  installExternalApps,
  installExternalDappPackages,
} from "./sdk";
import { PROFILE_SWITCH_EVENT, setActiveProfileId } from "./profiles/store";
import {
  DappRuntime,
  clearActiveDappRuntime,
  setActiveDappRuntime,
  setDappRuntimeUnavailable,
} from "./dapps";

// Keep the built-in applications in their own chunk. The entry stays inside
// the performance budget while the chunk is still fetched before boot, so app
// registration remains synchronous and startup behaviour is unchanged.
const { registerBuiltinApps } = await import("./apps");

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
  if (typeof payload !== "object" || payload === null) {
    return false;
  }
  const candidate = payload as { path?: unknown; appId?: unknown };
  return (
    typeof candidate.path === "string" &&
    (candidate.appId === undefined || typeof candidate.appId === "string")
  );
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
const systemNotice = new SystemNoticeBanner(document);
document.body.append(
  updateBanner.element,
  offlineBanner.element,
  systemNotice.element,
);
let currentLanguage = getLanguage();
// PWA banners are outside the window manager, so refresh them here.
window.addEventListener(SETTINGS_CHANGED_EVENT, () => {
  const language = getLanguage();
  if (language === currentLanguage) {
    return;
  }
  currentLanguage = language;
  updateBanner.refreshLabels();
  offlineBanner.refreshLabels();
  systemNotice.refreshLabels();
});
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
    systemNotice.showKey("pwa.registerFailed");
  },
});

const root = document.querySelector<HTMLElement>("#app");

// Publish the external-app registration hook before the async boot completes.
ensureDeskWebGlobal(window);

if (root) {
  void runBoot({
    root,
    onReady: (context) => {
      registerBuiltinApps(context.apps);
      installExternalApps(context.apps);
      registerKnownAppIds(
        context.apps.list().map((definition) => definition.id),
      );
      const wm = createWindowManager({
        vfs: context.vfs,
        shell: context.shell,
        apps: context.apps,
      });
      wm.mount(root);
      // System commands (tasklist, taskkill, start) use the same SystemApi as apps.
      context.shell.context.system = wm.getSystemApi();
      initPersistence({ vfs: context.vfs, wm, window });
      let dappRuntime: DappRuntime | null = null;
      void DappRuntime.open({
        apps: context.apps,
        vfs: context.vfs,
        document,
        window,
        notify: (message) => wm.notify(message),
        onAppsChanged: () => {
          wm.refreshApps();
        },
      })
        .then(async (opened) => {
          dappRuntime = opened;
          setActiveDappRuntime(opened);
          await installExternalDappPackages();
          registerKnownAppIds(
            context.apps.list().map((definition) => definition.id),
          );
          wm.refreshApps();
        })
        .catch((error: unknown) => {
          setDappRuntimeUnavailable();
          console.warn(
            `DeskWeb: .dapp runtime is unavailable: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        });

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
        context.shell.context.io.writeLine(t("main.shellHint"));
      };

      const showWindowManager = (): void => {
        if (shellHost) {
          shellHost.hidden = true;
        }
        if (wmRoot) {
          wmRoot.hidden = false;
        }
        // The fullscreen shell input keeps focus while hidden; move focus into
        // the GUI so F1/Alt shortcuts and Tab navigation keep working.
        const active = document.activeElement;
        if (active instanceof HTMLElement && shellHost?.contains(active)) {
          active.blur();
        }
        const target =
          wmRoot?.querySelector<HTMLElement>(".wm-window-active") ??
          root.querySelector<HTMLElement>(".wm-taskbar .taskbar-start");
        target?.focus({ preventScroll: true });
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
        screen.textContent = t("main.powerOffText");

        const powerOnButton = document.createElement("button");
        powerOnButton.type = "button";
        powerOnButton.className = "halt-screen-button";
        powerOnButton.textContent = t("main.powerOn");
        powerOnButton.addEventListener("click", () => {
          window.location.reload();
        });

        halt.append(screen, powerOnButton);
        root.append(halt);
      };

      context.shell.context.requestWinMode = showWindowManager;
      context.shell.context.requestExit = showShell;

      // Settings data actions ask the host page to reset the layout.
      window.addEventListener(RELOAD_REQUEST_EVENT, () => {
        window.location.reload();
      });
      window.addEventListener(PROFILE_SWITCH_EVENT, (event) => {
        const id = (event as CustomEvent<{ id?: unknown }>).detail?.id;
        if (typeof id !== "string") {
          return;
        }
        void (async () => {
          await wm.saveLayout();
          const flushable = context.vfs as typeof context.vfs & {
            flush?: () => Promise<void>;
          };
          if (typeof flushable.flush === "function") {
            await flushable.flush().catch(() => undefined);
          }
          // The unload flush would otherwise write the current profile's
          // layout under the newly activated profile id.
          disposePersistence();
          const runtimeToDispose = dappRuntime;
          clearActiveDappRuntime(runtimeToDispose ?? undefined);
          runtimeToDispose?.dispose();
          dappRuntime = null;
          if (setActiveProfileId(id)) {
            window.location.reload();
          }
        })();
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
        const appId = payload.appId ?? resolveFileApp(payload.path);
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
    onNotice: (notice) => {
      const key =
        notice === "vfs-memory"
          ? "storage.indexedDbUnavailable"
          : notice === "vfs-corrupted"
            ? "storage.corruptedData"
            : "storage.persistFailed";
      systemNotice.showKey(key);
    },
  });
}
