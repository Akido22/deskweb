import type { AppDefinition } from "../kernel/apps";
import { Shell } from "../shell/shell";
import { WindowTerminalIO } from "../shell/terminalio";

/** Terminal: the DOS shell hosted inside a GUI window. */
export const terminalApp: AppDefinition = {
  id: "terminal",
  title: "Terminal",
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
    io.writeLine("DeskWeb 0.8.0 «Beige» — Terminal");
    io.writeLine("Type 'help' for commands.");
    io.focus();

    return {
      root,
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
