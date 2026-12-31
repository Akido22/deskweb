import type { AppDefinition } from "../kernel/apps";
import { t } from "../i18n";
import { isCommandPermissionGranted } from "../shell/permissions";
import { Shell } from "../shell/shell";
import { WindowTerminalIO } from "../shell/terminalio";

function commandFromArgs(args: unknown): string | null {
  if (typeof args === "string") {
    return args;
  }
  if (Array.isArray(args)) {
    const first = (args as unknown[]).find(
      (value): value is string => typeof value === "string",
    );
    return first ?? null;
  }
  if (typeof args === "object" && args !== null) {
    const command = (args as { command?: unknown }).command;
    return typeof command === "string" ? command : null;
  }
  return null;
}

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
      system: ctx.system,
      permissionCheck: isCommandPermissionGranted,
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
      onArgs: (args) => {
        const command = commandFromArgs(args);
        if (command !== null) {
          io.setInputLine(command);
          io.focus();
        }
      },
    };
  },
};
