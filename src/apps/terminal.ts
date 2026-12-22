import type { AppDefinition } from "../kernel/apps";
import { t } from "../i18n";
import { Shell } from "../shell/shell";
import { WindowTerminalIO } from "../shell/terminalio";

/** Terminal: the DOS shell hosted inside a GUI window. */
export const terminalApp: AppDefinition = {
  id: "terminal",
  get title() {
    return t("app.terminal.title");
  },
  icon: "⌨️",
  defaultSize: { w: 600, h: 380 },
  minSize: { w: 360, h: 220 },
  resizable: true,
  singleton: true,
  create(ctx) {
    const root = document.createElement("div");
    root.className = "app-root app-terminal";

    let shell: Shell | undefined;
    const io = new WindowTerminalIO(root, {
      prompt: () => shell?.getPrompt() ?? "C:\\> ",
    });
    const createdShell = new Shell({
      vfs: ctx.vfs,
      io,
      apps: ctx.apps,
      mode: "windowed",
      requestExit: () => {
        ctx.window.close();
      },
    });
    shell = createdShell;
    io.refreshPrompt();
    createdShell.start({ mode: "windowed" });
    io.writeLine(t("terminal.banner"));
    io.writeLine(t("terminal.hint"));
    io.focus();

    return {
      root,
      onLanguageChange: () => {
        root
          .querySelector<HTMLInputElement>(".terminal-input")
          ?.setAttribute("aria-label", t("shell.inputAria"));
      },
      dispose: () => {
        createdShell.dispose();
        io.dispose();
      },
      onFocus: () => {
        io.focus();
      },
    };
  },
};
