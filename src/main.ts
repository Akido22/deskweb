import "./styles/palette.css";
import "./styles/base.css";
import "./apps/apps.css";
import "./wm/styles.css";
import { registerApps } from "./apps";
import { runBoot } from "./boot/boot";
import { APP_OPEN_EVENT, kernelBus, type AppOpenEvent } from "./kernel/bus";
import { initPersistence } from "./persistence/desktop";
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
      };

      const showWindowManager = (): void => {
        if (shellHost) {
          shellHost.hidden = true;
        }
        if (wmRoot) {
          wmRoot.hidden = false;
        }
      };

      context.shell.context.requestWinMode = showWindowManager;
      context.shell.context.requestExit = showShell;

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
