/**
 * Minimal DeskWeb SDK application template.
 *
 * Import this module before the desktop mounts (or copy the definition into a
 * host-page script and register it through `window.DeskWeb.registerApp`).
 * See `docs/APP_SDK.md` for both integration paths.
 */
import { defineApp, registerExternalApp } from "../src/sdk";

export const helloSdkApp = defineApp({
  id: "hello-sdk",
  title: "Hello SDK",
  icon: "★",
  defaultSize: { w: 320, h: 200 },
  minSize: { w: 240, h: 160 },
  resizable: true,
  singleton: true,
  storageNamespace: "deskweb.hello-sdk.",
  create(ctx) {
    const root = document.createElement("div");
    root.className = "app-root app-hello-sdk";

    const message = document.createElement("p");
    message.className = "sdk-hello-message";
    message.textContent = "Hello from a DeskWeb SDK application.";

    const counter = document.createElement("p");
    counter.className = "sdk-hello-counter";

    const renderCounter = (): void => {
      counter.textContent = `Launches: ${ctx.storage.get("count", 0)}`;
    };

    const button = document.createElement("button");
    button.type = "button";
    button.className = "app-button sdk-hello-button";
    button.textContent = "Hello!";
    button.addEventListener("click", () => {
      const next = ctx.storage.get("count", 0) + 1;
      ctx.storage.set("count", next);
      renderCounter();
      void ctx.dialogs.alert({
        title: "Hello SDK",
        message: `Hello #${next} from an external application.`,
      });
    });

    renderCounter();
    root.append(message, counter, button);
    return {
      root,
      dispose: () => {
        // Remove any listeners or timers created by the application here.
      },
    };
  },
});

// A bundled external module registers itself when imported before boot.
registerExternalApp(helloSdkApp);
